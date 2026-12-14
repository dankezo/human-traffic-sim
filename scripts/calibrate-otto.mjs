// Reproduce OTTO calibration numbers from a downloaded OTTO jsonl file.
// Download: Kaggle otto/recsys-dataset (CC BY 4.0). Raw data is never
// bundled in this repo; this script reads your local copy.
// Usage: node scripts/calibrate-otto.mjs <otto.jsonl> [maxSessions]
import fs from 'node:fs';
import readline from 'node:readline';
import { generatePlan } from '../src/plan.js';
import { ksDistance, auc, mean, quantile } from '../src/stats.js';

const path = process.argv[2];
const maxSessions = Number(process.argv[3] || 50000);
if (!path) { console.error('usage: node scripts/calibrate-otto.mjs <otto.jsonl> [maxSessions]'); process.exit(2); }

const visits = [];
const rl = readline.createInterface({ input: fs.createReadStream(path) });
let sessions = 0;
for await (const line of rl) {
  if (!line.trim() || sessions >= maxSessions) continue;
  sessions++;
  const { events } = JSON.parse(line);
  let start = events[0].ts; let prev = events[0].ts; let count = 1;
  let cart = events[0].type === 'carts'; let order = events[0].type === 'orders';
  for (const e of events.slice(1)) {
    if ((e.ts - prev) / 1000 > 1800) {
      visits.push({ events: count, durationSec: (prev - start) / 1000, cart, order });
      start = e.ts; count = 1; cart = e.type === 'carts'; order = e.type === 'orders';
    } else { count++; cart = cart || e.type === 'carts'; order = order || e.type === 'orders'; }
    prev = e.ts;
  }
  visits.push({ events: count, durationSec: (prev - start) / 1000, cart, order });
}

const plan = generatePlan({ seed: 42, sessions: 8000, site: 'commerce', region: 'global', mixture: 'human-only' });
const sim = plan.sessions.map((s) => ({
  pages: s.session.pageCount,
  durationSec: s.session.durationSec,
  cart: s.session.pages.some((p) => p.type === 'cart'),
}));
const sorted = (xs) => [...xs].sort((a, b) => a - b);
const feature = (x) => Math.log1p(x.pages ?? x.events) + 0.5 * Math.log1p(x.durationSec);
const scores = [...sim.map(feature), ...visits.slice(0, 8000).map(feature)];
const labels = [...sim.map(() => 1), ...visits.slice(0, 8000).map(() => 0)];
console.log(JSON.stringify({
  ottoSessionsRead: sessions,
  ottoVisits: visits.length,
  otto: {
    eventsPerVisitMean: mean(visits.map((v) => v.events)),
    eventsPerVisitMedian: quantile(sorted(visits.map((v) => v.events)), 0.5),
    singleShare: visits.filter((v) => v.events === 1).length / visits.length,
    durationMedianSec: quantile(sorted(visits.map((v) => v.durationSec)), 0.5),
    cartShare: visits.filter((v) => v.cart).length / visits.length,
  },
  sim: {
    pagesMean: mean(sim.map((s) => s.pages)),
    pagesMedian: quantile(sorted(sim.map((s) => s.pages)), 0.5),
    singleShare: sim.filter((s) => s.pages === 1).length / sim.length,
    durationMedianSec: quantile(sorted(sim.map((s) => s.durationSec)), 0.5),
    cartShare: sim.filter((s) => s.cart).length / sim.length,
  },
  ksPagesVsEvents: ksDistance(sim.map((s) => s.pages), visits.map((v) => v.events)),
  ksLogDuration: ksDistance(sim.map((s) => Math.log1p(s.durationSec)), visits.map((v) => Math.log1p(v.durationSec))),
  aucSimVsRealSimpleFeature: auc(scores, labels),
  caveat: 'OTTO events are item clicks, sim pages are pageviews. AUC near 0.5 is indistinguishable on this simple feature; far from 0.5 in either direction means separable.',
}, null, 2));
