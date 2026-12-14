import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Rng } from '../src/rng.js';
import { generateTouchTap, generateTouchSwipe, MOTOR_PARAMS } from '../src/behavior.js';
import { generatePlan } from '../src/plan.js';
import {
  fitMixtureToLabeledShares, kindSharesOf, parseAggregateCsv, fitToAggregates,
} from '../src/importers.js';
import { computeTrust } from '../src/trust.js';

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// BrainRun held-out (731 users): tap contact median 65ms, 6.8% over
// 340ms; swipe duration median 118ms, peak velocity median 3.14px/ms
// at 188px displacement. Bands below are wide enough for seed noise,
// narrow enough to fail the old lognormal(92, 0.4) clamp-340 model.
test('touch tap contact matches BrainRun held-out shape, incl. long-press tail', () => {
  const rng = new Rng(42);
  const taps = Array.from({ length: 20000 }, (_, i) => generateTouchTap(rng.fork(`t${i}`)));
  const contact = taps.map((t) => t.contactMs);
  assert.ok(median(contact) > 55 && median(contact) < 75, `median ${median(contact)}`);
  const over340 = contact.filter((c) => c > 340).length / contact.length;
  assert.ok(over340 > 0.02 && over340 < 0.10, `over340 share ${over340}`);
  const longPress = taps.filter((t) => t.longPress).length / taps.length;
  assert.ok(longPress > 0.02 && longPress < 0.07, `longPress share ${longPress}`);
});

test('touch swipe kinematics: duration near displacement-independent, peak scales', () => {
  const rng = new Rng(7);
  const small = Array.from({ length: 8000 }, (_, i) => generateTouchSwipe(rng.fork(`a${i}`), 80));
  const large = Array.from({ length: 8000 }, (_, i) => generateTouchSwipe(rng.fork(`b${i}`), 320));
  const durSmall = median(small.map((s) => s.durationMs));
  const durLarge = median(large.map((s) => s.durationMs));
  assert.ok(durSmall > 95 && durSmall < 145, `duration median ${durSmall}`);
  assert.ok(Math.abs(durLarge - durSmall) / durSmall < 0.25,
    `duration must not scale with displacement: ${durSmall} vs ${durLarge}`);
  const peakSmall = median(small.map((s) => s.peakVelocityPxMs));
  const peakLarge = median(large.map((s) => s.peakVelocityPxMs));
  assert.ok(peakLarge > peakSmall * 2, `peak must scale with displacement: ${peakSmall} vs ${peakLarge}`);
  const peak198 = median(Array.from({ length: 8000 },
    (_, i) => generateTouchSwipe(rng.fork(`c${i}`), 198).peakVelocityPxMs));
  assert.ok(peak198 > 2.6 && peak198 < 3.8, `peak at 198px ${peak198} vs BrainRun 3.14-3.18`);
});

test('plan touch clicks and scroll swipes carry fitted kinematics', () => {
  const plan = generatePlan({ seed: 42, sessions: 3000, mixture: 'human-only' });
  const taps = plan.sessions.flatMap((s) => s.session.pages.flatMap((p) => p.clicks))
    .filter((c) => c.input === 'touch-tap');
  assert.ok(taps.length > 1000);
  assert.ok(median(taps.map((c) => c.contactMs)) < 80,
    `plan contact median ${median(taps.map((c) => c.contactMs))} (old model: 92)`);
  assert.ok(taps.every((c) => c.contactMs === c.clickHoldMs));
  const swipes = plan.sessions.flatMap((s) => s.session.pages.flatMap(
    (p) => (p.scroll.events || []).filter((e) => e.input === 'touch-swipe')));
  // Summary detail drops events; swipe fields are asserted via full detail.
  const full = generatePlan({ seed: 42, sessions: 800, mixture: 'human-only', detail: 'full' });
  const fullSwipes = full.sessions.flatMap((s) => s.session.pages.flatMap(
    (p) => (p.scroll.events || []).filter((e) => e.input === 'touch-swipe')));
  assert.ok(fullSwipes.length > 100, `touch swipe events ${fullSwipes.length}`);
  assert.ok(fullSwipes.every((e) => e.swipeDurationMs > 0
    && e.swipeDisplacementPx > 0 && e.swipePeakVelocityPxMs > 0));
  assert.equal(swipes.length, 0);
});

test('touch targets data file carries held-out provenance', () => {
  const touch = JSON.parse(fs.readFileSync(
    new URL('../data/touch-targets.json', import.meta.url), 'utf8'));
  assert.match(touch.source, /CC0|cc-zero/);
  assert.ok(touch.heldOut.taps > 700000);
  assert.ok(touch.ks.heldOut.tapContact < touch.before.tapContactKsHeldOut / 2,
    'held-out tap KS must at least halve vs the old model');
  assert.ok(touch.score > 90 && touch.score < 97);
});

test('mixture fit: request shares convert to session shares', () => {
  // Imperva-shaped request shares; deep-crawling bots emit far more
  // requests per session, so session human share must rise sharply.
  const fit = fitMixtureToLabeledShares(
    { human: 0.47, good_bot: 0.13, bad_bot: 0.40, agent: 0 },
    {
      denominator: 'requests', labeledCount: 100000,
      requestsPerSession: { human: 6, good_bot: 40, bad_bot: 25, agent: 10 },
    },
  );
  assert.equal(fit.convertedToSessions, true);
  assert.ok(fit.kindShares.human > 0.75, `session human ${fit.kindShares.human}`);
  const ratioSum = Object.values(fit.ratios).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(ratioSum - 1) < 0.01);
  assert.equal(fit.ratios.ai_agent, 0);
  // Within-kind splits keep base proportions: crawler > api > monitor.
  assert.ok(fit.ratios.good_bot_crawler > fit.ratios.good_bot_api);
  assert.ok(fit.ratios.good_bot_api > fit.ratios.good_bot_monitor);
});

test('mixture fit: small labeled samples shrink toward the prior', () => {
  const shares = { human: 0.8, good_bot: 0.05, bad_bot: 0.14, agent: 0.01 };
  const small = fitMixtureToLabeledShares(shares, { labeledCount: 200 });
  const large = fitMixtureToLabeledShares(shares, { labeledCount: 200000 });
  assert.ok(small.kindShares.human < large.kindShares.human,
    'small sample must stay closer to the 0.55 prior');
  assert.ok(small.priorWeight > 0.4 && large.priorWeight < 0.01);
  assert.ok(small.standardErrors.human > large.standardErrors.human * 10);
  const noCount = fitMixtureToLabeledShares(shares, {});
  assert.ok(noCount.warnings.some((w) => /no labeledCount/.test(w)));
  assert.equal(noCount.kindShares.human, 0.8);
});

test('mixture fit: partial shares, unconverted requests, and loud failures', () => {
  const partial = fitMixtureToLabeledShares({ human: 0.7 }, { labeledCount: 5000 });
  assert.ok(Math.abs(Object.values(partial.kindShares).reduce((a, b) => a + b, 0) - 1) < 0.01);
  assert.ok(partial.warnings.some((w) => /not measured/.test(w)));
  const unconverted = fitMixtureToLabeledShares(
    { human: 0.47, good_bot: 0.13, bad_bot: 0.40, agent: 0 },
    { denominator: 'requests', labeledCount: 10000 },
  );
  assert.equal(unconverted.convertedToSessions, false);
  assert.ok(unconverted.warnings.some((w) => /overweighted/.test(w)));
  assert.throws(() => fitMixtureToLabeledShares({ human: 70, bad_bot: 30 }), /outside \[0,1\]/);
  assert.throws(() => fitMixtureToLabeledShares({ human: 0.7, bad_bot: 0.7 }), /sum to/);
  assert.throws(() => fitMixtureToLabeledShares({}), /no kind shares/);
  assert.throws(
    () => fitMixtureToLabeledShares({ human: 1 }, { denominator: 'visits' }),
    /denominator/,
  );
});

test('aggregate CSV with labeled kind shares fits a full mixture', () => {
  const { metrics } = parseAggregateCsv([
    'metric,value', 'human_share,70%', 'good_bot_share,10%',
    'bad_bot_share,18%', 'ai_agent_share,2%', 'labeled_sessions,5000',
  ].join('\n'));
  const fit = fitToAggregates(metrics);
  assert.ok(fit.adjustments.mixture, 'mixture adjustment present');
  assert.ok(Math.abs(fit.adjustments.mixture.kindShares.human - 0.694) < 0.01);
  const kinds = kindSharesOf(fit.adjustments.mixture.ratios);
  assert.ok(Math.abs(kinds.human - fit.adjustments.mixture.kindShares.human) < 0.01);
});

test('trust mixture score is TV-derived and motor detail carries touch', () => {
  const trust = computeTrust({ sessionsPerSite: 1200 });
  const mixture = trust.layers.find((l) => l.layer === 'mixture_priors');
  const tvs = Object.values(mixture.detail.totalVariationToVendor);
  const expected = 100 * (1 - tvs.reduce((a, b) => a + b, 0) / tvs.length);
  assert.ok(Math.abs(mixture.score - expected) < 0.1,
    `score ${mixture.score} vs TV-derived ${expected}`);
  assert.ok(mixture.detail.vendorToVendorTv > 0.2,
    'vendors disagree with each other; that disagreement is the evidence ceiling');
  const motor = trust.layers.find((l) => l.layer === 'motor');
  assert.ok(motor.detail.touch, 'touch sub-layer printed in motor detail');
  assert.ok(motor.detail.touch.score > 90);
  assert.match(motor.caveat, /BrainRun/);
});

test('motor params export is the shipped default, regimes intact', () => {
  assert.equal(MOTOR_PARAMS.exploreShare, 0.55);
  const plan = generatePlan({ seed: 42, sessions: 2000, mixture: 'human-only' });
  const mouse = plan.sessions.flatMap((s) => s.session.pages.flatMap((p) => p.clicks))
    .filter((c) => c.input === 'mouse');
  const explore = mouse.filter((c) => c.regime === 'explore').length / mouse.length;
  assert.ok(explore > 0.45 && explore < 0.65, `explore share ${explore}`);
});
