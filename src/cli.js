#!/usr/bin/env node
// CLI: demo / plan / run / report / twin / trust / fit / sources.
// Examples:
//   node src/cli.js demo
//   node src/cli.js plan --sessions 10000 --seed 42 --site commerce --region global --mixture defense-stress --gzip --out out/plan.json.gz
//   node src/cli.js twin --port 4173
//   node src/cli.js run --mode http --sessions 60 --seed 42 --out out/run.json
//   node src/cli.js report --sessions 60 --seed 42 --run out/run.json --out out/report.json
//   node src/cli.js trust
//   node src/cli.js fit --csv my-aggregates.csv --site commerce

import fs from 'node:fs';
import zlib from 'node:zlib';
import { generatePlan, writePlanJson, streamPlanSessions, streamPlanMeta } from './plan.js';
import { createTwin } from './twin.js';
import { runHttp, runBrowser } from './runner.js';
import { scorePlan, createScoreAccumulator, compareToTraceEvents } from './scorer.js';
import { computeTrust } from './trust.js';
import { parseAggregateCsv, fitToAggregates, fetchCrUX } from './importers.js';
import { SITE_ARCHETYPES } from './presets.js';
import { MIXTURE_PRESETS } from './actors.js';
import { PRESETS } from './persona.js';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) args[key] = true;
      else { args[key] = next; i++; }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function loadConfig(args) {
  let config = {};
  if (args.config) config = JSON.parse(fs.readFileSync(args.config, 'utf8'));
  const pick = (key, cast = (v) => v) => {
    if (args[key] !== undefined) config[key] = cast(args[key]);
  };
  pick('seed', Number);
  pick('sessions', Number);
  pick('preset');
  pick('region');
  pick('site');
  pick('mixture');
  pick('detail');
  pick('siteType');
  return config;
}

function writeOut(args, data, label) {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  if (args.out) {
    fs.mkdirSync(new URL('.', `file://${process.cwd()}/${args.out}`).pathname, { recursive: true });
    if (args.gzip || args.out.endsWith('.gz')) {
      fs.writeFileSync(args.out, zlib.gzipSync(text));
    } else {
      fs.writeFileSync(args.out, text);
    }
    console.log(`${label} written to ${args.out} (${text.length} bytes raw)`);
  } else {
    console.log(text);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const command = args._[0];
  const config = loadConfig(args);

  if (command === 'plan') {
    // Streaming writer (v0.7): sessions are generated and serialized chunk
    // by chunk, so --sessions up to 1,000,000 runs with flat memory and
    // never builds one giant JSON string. Output bytes are identical to
    // the in-memory plan at any size where both run.
    // --compact: transport form (about 1.9 MB gzip at 10K vs 7.5 MB).
    // Combine with --gzip or a .gz --out for the wire. See plan.js.
    const started = performance.now();
    const chunkSize = args['chunk-size'] ? Number(args['chunk-size']) : undefined;
    let sink = process.stdout;
    let fileStream = null;
    let gzipStream = null;
    if (args.out) {
      fs.mkdirSync(new URL('.', `file://${process.cwd()}/${args.out}`).pathname, { recursive: true });
      fileStream = fs.createWriteStream(args.out);
      sink = fileStream;
      if (args.gzip || args.out.endsWith('.gz')) {
        gzipStream = zlib.createGzip();
        gzipStream.pipe(fileStream);
        sink = gzipStream;
      }
    } else if (args.gzip) {
      gzipStream = zlib.createGzip();
      gzipStream.pipe(process.stdout);
      sink = gzipStream;
    }
    const result = await writePlanJson(config, sink, { chunkSize, compact: Boolean(args.compact) });
    if (gzipStream) {
      gzipStream.end();
      await new Promise((resolve, reject) => {
        (fileStream || process.stdout).once('finish', resolve);
        gzipStream.once('error', reject);
        if (!fileStream) resolve();
      });
    } else if (fileStream) {
      fileStream.end();
      await new Promise((resolve, reject) => {
        fileStream.once('finish', resolve);
        fileStream.once('error', reject);
      });
    }
    const ms = Math.round(performance.now() - started);
    console.error(`plan: ${result.sessions} sessions, mixture ${result.meta.mixture}, streamed in ${ms} ms (${result.bytes} bytes raw${args.out ? `, written to ${args.out}` : ''})`);
    return;
  }

  if (command === 'twin') {
    const port = Number(args.port || 4173);
    const twin = createTwin({ rateLimitPerMinute: Number(args['rate-limit'] || 90) });
    const { url } = await twin.listen(port);
    console.log(`twin listening at ${url} (Ctrl+C to stop)`);
    return; // server keeps the process alive
  }

  if (command === 'run') {
    const plan = generatePlan(config);
    let baseUrl = args.target;
    let twin = null;
    if (!baseUrl) {
      twin = createTwin();
      const { url } = await twin.listen(0);
      baseUrl = url;
      console.error(`no --target given; bundled twin at ${url}`);
    }
    const options = {
      baseUrl,
      concurrency: Number(args.concurrency || 8),
      timeScale: Number(args['time-scale'] ?? 0.01),
      rateCapRps: Number(args['rate-cap'] || 40),
      iOwnThisTarget: Boolean(args['i-own-this-target']),
      limit: args.limit ? Number(args.limit) : undefined,
      shard: args.shard ? args.shard.split('/').map(Number) : undefined,
    };
    try {
      const run = args.mode === 'browser'
        ? await runBrowser(plan, options)
        : await runHttp(plan, options);
      console.error(`run: ${run.sessionsRun} sessions via ${run.mode} in ${run.wallMs} ms`);
      writeOut(args, run, 'run');
    } finally {
      if (twin) await twin.close();
    }
    return;
  }

  if (command === 'report') {
    const run = args.run ? JSON.parse(fs.readFileSync(args.run, 'utf8')) : null;
    let report;
    let plan = null;
    if (args.traces || args.farm) {
      // Trace comparison needs the session graph; in-memory path (100K cap).
      plan = generatePlan(config);
      report = scorePlan(plan, run);
    } else {
      // Streaming scorer (v0.7): generate + score chunk by chunk, flat
      // memory to the 1,000,000 ceiling, identical report to scorePlan.
      const chunkSize = args['chunk-size'] ? Number(args['chunk-size']) : undefined;
      const meta = streamPlanMeta(config);
      const acc = createScoreAccumulator({ run });
      for (const chunk of streamPlanSessions(config, { chunkSize })) acc.addChunk(chunk);
      report = acc.finish({ version: meta.version, seed: meta.seed, mixture: meta.mixture });
    }
    if (args.traces || args.farm) {
      const events = fs.readFileSync(args.traces || args.farm, 'utf8')
        .split('\n').filter(Boolean).map((line) => JSON.parse(line));
      report.traceComparison = compareToTraceEvents(plan, events);
    }
    writeOut(args, report, 'report');
    return;
  }

  if (command === 'demo') {
    // One command, under 5 minutes, no network beyond localhost twin.
    const demoConfig = { seed: 42, sessions: 120, site: args.site || 'commerce', region: args.region || 'global', mixture: 'realistic-web', ...config };
    const plan = generatePlan(demoConfig);
    const twin = createTwin();
    const { url } = await twin.listen(0);
    try {
      const run = await runHttp(plan, { baseUrl: url, concurrency: 8, timeScale: 0.005, rateCapRps: 160 });
      const report = scorePlan(plan, run);
      const trust = computeTrust({ sessionsPerSite: 2000 });
      console.log(JSON.stringify({
        demo: 'plan -> bundled twin run -> scorer report -> trust composite',
        sessions: plan.meta.sessions, site: plan.meta.siteType, region: plan.meta.region,
        counts: plan.meta.counts, runSessions: run.sessionsRun,
        realismFlags: report.realismFlags,
        tradeoffAt50: report.tradeoff.find((t) => t.threshold === 50),
        trustCompositePercent: trust.compositePercent,
        trustLayers: trust.layers.map((l) => ({ layer: l.layer, score: l.score, evidence: l.evidence, weight: l.weight })),
        next: 'node src/cli.js plan --help via README quickstart; fit your own aggregates with: node src/cli.js fit --csv aggregates.csv',
      }, null, 2));
    } finally { await twin.close(); }
    return;
  }

  if (command === 'trust') {
    writeOut(args, computeTrust({ seed: Number(args.seed || 42) }), 'trust');
    return;
  }

  if (command === 'fit') {
    if (args.crux) {
      const result = await fetchCrUX(args.crux, args['crux-key'] || process.env.CRUX_API_KEY, args['form-factor'] || 'PHONE');
      writeOut(args, result, 'crux');
      return;
    }
    if (!args.csv) throw new Error('fit needs --csv <aggregate.csv> (metric,value rows) or --crux <origin> with --crux-key. See docs/MEASUREMENT-SOURCES.md');
    const { metrics, unrecognized } = parseAggregateCsv(fs.readFileSync(args.csv, 'utf8'));
    const fit = fitToAggregates(metrics);
    writeOut(args, { site: args.site || 'commerce', metrics, unrecognized, ...fit }, 'fit');
    return;
  }

  if (command === 'sources') {
    console.log(fs.readFileSync(new URL('../docs/DATA-SOURCES.md', import.meta.url), 'utf8'));
    return;
  }

  console.error(`usage: human-traffic-sim <demo|plan|run|report|twin|trust|fit|sources> [--seed N] [--sessions N] [--site ${Object.keys(SITE_ARCHETYPES).join('|')}] [--region ${Object.keys(PRESETS).join('|')}] [--mixture ${Object.keys(MIXTURE_PRESETS).join('|')}] [--config file] [--out file]`);
  process.exitCode = 2;
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exitCode = 1;
});
