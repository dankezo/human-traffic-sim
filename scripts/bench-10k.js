// Bench: plan generation at 10,000 sessions, measured honestly.
// Usage: node scripts/bench-10k.js [seed] [mixture]
import zlib from 'node:zlib';
import { generatePlan } from '../src/plan.js';
import { scorePlan } from '../src/scorer.js';

const seed = Number(process.argv[2] || 42);
const mixture = process.argv[3] || 'defense-stress';
const started = performance.now();
const plan = generatePlan({ seed, sessions: 10000, mixture });
const planMs = performance.now() - started;
const json = JSON.stringify(plan);
const gzipBytes = zlib.gzipSync(json).length;
const scoreStarted = performance.now();
const report = scorePlan(plan);
const scoreMs = performance.now() - scoreStarted;
console.log(JSON.stringify({
  seed,
  mixture,
  sessions: plan.meta.sessions,
  counts: plan.meta.counts,
  planMs: Math.round(planMs),
  rawBytes: json.length,
  gzipBytes,
  heapMB: Math.round(process.memoryUsage().heapUsed / 1048576),
  scoreMs: Math.round(scoreMs),
  realismFlags: report.realismFlags,
  tradeoffAt50: report.tradeoff.find((t) => t.threshold === 50),
}, null, 2));
