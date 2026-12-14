// v0.6 integration: session recovery after the device/scroll/persona
// lanes, with every other layer held. Before recovery (seed 42,
// 4000/site): session_shape 87.0, composite 87.7138, commerce
// duration median 48.7s, content 6.8s. The recovery is inter-hit
// idle for engaged-multi (+0.05 chance gated by deepTailMult, the
// sparse-hit clock includes gaps) plus content dwellMult 0.88 to
// 0.94; page dwell itself is not inflated (article dwell median
// stays in its 35-85s band) and GA4-engaged must not move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan } from '../src/plan.js';
import { computeTrust } from '../src/trust.js';

test('v0.6 trust: session recovered, no other layer broken', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 4000 });
  const get = (n) => trust.layers.find((l) => l.layer === n);
  // Recovered from 87.0; v0.5 was 90.3 on the easier dwell basis.
  assert.ok(get('session_shape').score > 89, `session ${get('session_shape').score}`);
  assert.ok(trust.compositePercent > 87.8, `composite ${trust.compositePercent}`);
  assert.ok(trust.compositePercent < 90, `composite ${trust.compositePercent} stays honest`);
  // Lanes integrated in v0.6, held at their measured levels.
  assert.ok(get('persona_population').score > 96, `persona ${get('persona_population').score}`);
  assert.equal(get('persona_population').evidence, 'measured-against-official');
  assert.ok(get('joint_consistency').score > 83, `joint ${get('joint_consistency').score}`);
  assert.equal(get('joint_consistency').evidence, 'measured-against-academic');
  assert.ok(get('device_identity').score > 95, `device ${get('device_identity').score}`);
  assert.ok(get('dwell_scroll').score > 88, `dwell ${get('dwell_scroll').score}`);
  assert.ok(get('funnel').score > 95, `funnel ${get('funnel').score}`);
  assert.ok(get('motor').detail.touch.score > 90,
    `touch sub-score ${get('motor').detail.touch.score}`);
  // Mixture score is TV-derived (84.8), not the old magic constant 85.
  assert.ok(Math.abs(get('mixture_priors').score - 84.8) < 0.2,
    `mixture ${get('mixture_priors').score}`);
  const s = get('session_shape').detail;
  assert.ok(s.simDurationMedianSec > 50, `commerce duration median ${s.simDurationMedianSec}`);
  // Seed-42 deterministic: 8.76s recovered, 8.21s if the content
  // dwellMult lift is reverted, 6.82s before recovery,
  // Adressa held-out 9s.
  assert.ok(s.contentSimDurationMedianSec > 8.45,
    `content duration median ${s.contentSimDurationMedianSec}`);
  assert.ok(s.contentSimDurationMeanSec > 215,
    `content duration mean ${s.contentSimDurationMeanSec}`);
  // Recovery must not widen these gaps:
  assert.ok(s.simGa4EngagedShare > 0.61 && s.simGa4EngagedShare < 0.71,
    `ga4 engaged ${s.simGa4EngagedShare} (gap printed, not widened)`);
  assert.ok(Math.abs(s.simSingleShare - 0.38) < 0.03, `single ${s.simSingleShare}`);
});

test('engaged idle recovery is gated: saas/booking duration stays bounded', () => {
  // deepTailMult 0.3 for saas/booking (dense-hit market clocks only),
  // so their engaged idle lift is +0.015, not +0.05. Duration means
  // were already above dense-hit market rows (184s/266s) in v0.5;
  // this fails if the recovery is applied ungated.
  const meanDur = (site) => {
    const h = generatePlan({
      seed: 42, sessions: 4000, site, region: 'global', mixture: 'human-only',
    }).sessions;
    return h.reduce((a, x) => a + x.session.durationSec, 0) / h.length;
  };
  assert.ok(meanDur('saas') < 320, `saas duration mean ${meanDur('saas')}`);
  assert.ok(meanDur('booking') < 430, `booking duration mean ${meanDur('booking')}`);
});
