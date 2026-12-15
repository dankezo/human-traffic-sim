// Streaming scale benchmark: generate + score + serialize (+ gzip) in one
// pass, counting bytes instead of writing gigabytes to disk.
//   node scripts/bench-stream.js [sessions] [chunkSize]
// Defaults: 1000000 sessions, defense-stress, seed 42, summary detail.
import zlib from 'node:zlib';
import { streamPlanSessions, streamPlanMeta } from '../src/plan.js';
import { createScoreAccumulator } from '../src/scorer.js';

const sessions = Number(process.argv[2] || 1000000);
const chunkSize = Number(process.argv[3] || 1000);
const config = { seed: 42, sessions, site: 'commerce', region: 'global', mixture: 'defense-stress' };

let peakHeap = 0;
let peakRss = 0;
const sampler = setInterval(() => {
  const m = process.memoryUsage();
  peakHeap = Math.max(peakHeap, m.heapUsed);
  peakRss = Math.max(peakRss, m.rss);
}, 50);

const meta = streamPlanMeta(config);
const acc = createScoreAccumulator();
const gzip = zlib.createGzip();
let rawBytes = 0;
let gzipBytes = 0;
gzip.on('data', (c) => { gzipBytes += c.length; });
const gzipDone = new Promise((resolve, reject) => {
  gzip.once('end', resolve);
  gzip.once('error', reject);
});
const feed = async (text) => {
  rawBytes += Buffer.byteLength(text);
  if (!gzip.write(text)) await new Promise((r) => gzip.once('drain', r));
};

const started = performance.now();
await feed(`{"meta":${JSON.stringify(meta)},"sessions":[`);
let written = 0;
for (const chunk of streamPlanSessions(config, { chunkSize })) {
  acc.addChunk(chunk);
  await feed((written ? ',' : '') + chunk.map((s) => JSON.stringify(s)).join(','));
  written += chunk.length;
}
await feed(']}');
gzip.end();
await gzipDone;
const report = acc.finish({ version: meta.version, seed: meta.seed, mixture: meta.mixture });
const wallMs = Math.round(performance.now() - started);
clearInterval(sampler);
const m = process.memoryUsage();
peakHeap = Math.max(peakHeap, m.heapUsed);
peakRss = Math.max(peakRss, m.rss);
const mb = (b) => Math.round(b / 1048576 * 10) / 10;
console.log(JSON.stringify({
  sessions,
  chunkSize,
  wallMs,
  sessionsPerSec: Math.round(sessions / (wallMs / 1000)),
  rawMB: mb(rawBytes),
  gzipMB: mb(gzipBytes),
  peakHeapMB: mb(peakHeap),
  peakRssMB: mb(peakRss),
  tradeoffAt50: report.tradeoff.find((t) => t.threshold === 50),
  realismFlags: report.realismFlags.map((f) => f.check),
}, null, 2));
