// v0.4 session_shape + dwell_scroll academic calibration tests.
// Targets: Adressa held-out day, MIND dev, WebQAmGaze held-out
// participants, OTTO held-out (docs/CALIBRATION.md v0.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan } from '../src/plan.js';
import { computeTrust } from '../src/trust.js';

const humans = (site) => generatePlan({
  seed: 42, sessions: 4000, site, region: 'global', mixture: 'human-only',
}).sessions;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

test('content session shape sits near Adressa held-out day', () => {
  const h = humans('content');
  const pages = h.map((s) => s.session.pageCount);
  const single = pages.filter((p) => p === 1).length / pages.length;
  const durMean = mean(h.map((s) => s.session.durationSec));
  // Adressa held-out: pages mean 2.77, single 0.480 (window-censored),
  // duration mean 223.6s. Bands allow definition distance, not drift.
  assert.ok(mean(pages) > 2.3 && mean(pages) < 3.3, `pages mean ${mean(pages)}`);
  assert.ok(single > 0.36 && single < 0.55, `single share ${single}`);
  assert.ok(durMean > 120 && durMean < 320, `duration mean ${durMean}`);
});

test('commerce duration mean sits between market and OTTO clocks', () => {
  const h = humans('commerce');
  const durMean = mean(h.map((s) => s.session.durationSec));
  // Contentsquare retail dense-hit 178s, OTTO sparse-hit 382.8s.
  assert.ok(durMean > 178 && durMean < 383, `duration mean ${durMean}`);
  const pages = mean(h.map((s) => s.session.pageCount));
  assert.ok(pages > 3.4 && pages < 5.2, `pages mean ${pages}`);
});

test('fixated words: seen is not fixated (WebQAmGaze about 0.43)', () => {
  const h = humans('content');
  const pages = h.flatMap((s) => s.session.pages);
  const fix = mean(pages.map((p) => p.scroll.fixatedFraction));
  assert.ok(fix > 0.36 && fix < 0.50, `fixated fraction mean ${fix}`);
  for (const p of pages.slice(0, 500)) {
    assert.ok(p.scroll.wordsFixated <= (p.scroll.wordsSeen ?? 0) + 1);
    assert.ok(p.scroll.fixatedFraction >= 0.05 && p.scroll.fixatedFraction <= 0.95);
  }
});

test('entry referrer and return gap fields are populated priors', () => {
  const h = humans('content');
  const refs = new Set(h.map((s) => s.session.entryReferrer));
  assert.ok(refs.has('direct') && refs.has('search'));
  const gaps = h.map((s) => s.session.returnGapHours);
  assert.ok(gaps.every((g) => g > 0 && g <= 24 * 21));
  const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  assert.ok(median > 1 && median < 30, `return gap median ${median}h`);
});

test('trust dwell_scroll is academic-tier with both clocks printed', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 1500 });
  const dwell = trust.layers.find((l) => l.layer === 'dwell_scroll');
  assert.equal(dwell.evidence, 'measured-against-academic');
  assert.ok(dwell.detail.adressaTarget > 0.3);
  assert.ok(dwell.detail.webQAmGazeTarget > 0.4);
  assert.ok(dwell.detail.commerce.durationBandSec[1] > dwell.detail.commerce.durationBandSec[0]);
  const shape = trust.layers.find((l) => l.layer === 'session_shape');
  assert.ok(shape.detail.contentTargetPagesMean > 2);
  assert.ok(shape.detail.adressaKsPages < 0.15);
});
