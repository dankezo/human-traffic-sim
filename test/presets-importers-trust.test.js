import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generatePlan } from '../src/plan.js';
import { SITE_ARCHETYPES } from '../src/presets.js';
import { PRESETS } from '../src/persona.js';
import { parseAggregateCsv, fitToAggregates, parseCrUXResponse, fetchCrUX, deviceFitFromSnapshot } from '../src/importers.js';
import { computeTrust, LAYER_WEIGHTS } from '../src/trust.js';
import { compareToTraceEvents } from '../src/scorer.js';

test('every site archetype x region generates a valid plan', () => {
  for (const site of Object.keys(SITE_ARCHETYPES)) {
    for (const region of Object.keys(PRESETS)) {
      const plan = generatePlan({ seed: 7, sessions: 60, site, region, mixture: 'realistic-web' });
      assert.equal(plan.sessions.length, 60, `${site}/${region}`);
      assert.equal(plan.meta.siteType, site);
      assert.equal(plan.meta.region, region);
      for (const s of plan.sessions) {
        assert.ok(s.session.pageCount >= 1);
        assert.ok(Number.isFinite(s.session.durationSec));
      }
    }
  }
});

test('archetypes differ measurably: content shorter than booking', () => {
  const meanPages = (site) => {
    const plan = generatePlan({ seed: 42, sessions: 3000, site, region: 'global', mixture: 'human-only' });
    return plan.sessions.reduce((a, s) => a + s.session.pageCount, 0) / plan.sessions.length;
  };
  assert.ok(meanPages('content') < meanPages('booking'));
  assert.ok(meanPages('content') < meanPages('commerce'));
});

test('friendly errors list valid presets', () => {
  assert.throws(() => generatePlan({ site: 'nope' }), /Valid: content, commerce/);
  assert.throws(() => generatePlan({ region: 'mars' }), /unknown region/);
  assert.throws(() => generatePlan({ mixture: 'nope' }), /Valid: human-only/);
});

test('deprecated antirea-stress alias still resolves to defense-stress', () => {
  const plan = generatePlan({ seed: 1, sessions: 20, mixture: 'antirea-stress' });
  assert.equal(plan.meta.mixture, 'defense-stress');
});

test('aggregate CSV importer: metric/value, percents, durations, aliases', () => {
  const { metrics, unrecognized } = parseAggregateCsv([
    'metric,value',
    'sessions,12000',
    'pages_per_session,5.1',
    'average_session_duration,3:02',
    'bounce_rate,42%',
    'scroll_depth,0.55',
    'mobile_share,63%',
    'mystery_metric,9',
  ].join('\n'));
  assert.equal(metrics.pagesPerSession, 5.1);
  assert.equal(metrics.sessionDurationSec, 182);
  assert.equal(metrics.bounceRate, 0.42);
  assert.equal(metrics.mobileShare, 0.63);
  assert.deepEqual(unrecognized, ['mystery_metric']);
  const fit = fitToAggregates(metrics);
  assert.ok(fit.adjustments.pageBudgetMultScale > 1);
  assert.equal(fit.adjustments.bounceShare, 0.42);
  assert.ok(fit.adjustments.deviceBase.phone > 0.6);
  assert.ok(fit.reasoning.length >= 4);
});

test('aggregate CSV importer: header-row shape and loud failure', () => {
  const { metrics } = parseAggregateCsv('sessions,pages_per_session,bounce_rate\n9000,4.2,0.38');
  assert.equal(metrics.pagesPerSession, 4.2);
  assert.throws(() => parseAggregateCsv('foo,bar\n1,2'), /no recognized/);
});

test('CrUX parser and graceful no-key failure', async () => {
  const parsed = parseCrUXResponse({
    record: {
      key: { origin: 'https://example.com', formFactor: 'PHONE' },
      metrics: { largest_contentful_paint: { percentiles: { p75: 2400 }, histogram: [{ start: 0, end: 2500, density: 0.8 }] } },
    },
  });
  assert.equal(parsed.metrics.largest_contentful_paint.p75, 2400);
  await assert.rejects(() => fetchCrUX('https://example.com', null), /free Google Cloud API key/);
});

test('StatCounter snapshot importer carries license and attribution', () => {
  const snapshot = JSON.parse(fs.readFileSync(new URL('../data/statcounter-snapshot.json', import.meta.url), 'utf8'));
  const fit = deviceFitFromSnapshot(snapshot);
  assert.equal(fit.license, 'CC BY-SA 3.0');
  assert.match(fit.attribution, /StatCounter/);
  const sum = fit.deviceBase.phone + fit.deviceBase.desktop + fit.deviceBase.tablet;
  assert.ok(Math.abs(sum - 1) < 0.01);
});

test('trust composite: weights sum to 1, layers labeled, no inflated claim', () => {
  const trust = computeTrust({ sessionsPerSite: 1500 });
  const weightSum = Object.values(LAYER_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(weightSum - 1) < 1e-9);
  assert.equal(trust.layers.length, Object.keys(LAYER_WEIGHTS).length);
  for (const layer of trust.layers) {
    assert.ok(layer.evidence, layer.layer);
    assert.ok(layer.score >= 0 && layer.score <= 100, layer.layer);
  }
  assert.ok(trust.compositePercent > 50 && trust.compositePercent < 95,
    `composite ${trust.compositePercent} must stay honest, never 95-100`);
  const recomputed = trust.layers.reduce((a, l) => a + l.contribution, 0);
  assert.ok(Math.abs(recomputed - trust.compositePercent) < 0.01);
});

test('trace comparison on synthetic fixture (no local farm dependency)', () => {
  const events = [];
  for (let i = 0; i < 80; i++) {
    for (let j = 0; j < 12; j++) {
      events.push({
        persona: i % 5 === 0 ? 'slow_attacker' : 'ordinary_reader',
        identity: `id-${i}`,
        ts: new Date(Date.UTC(2026, 0, 1, j)).toISOString(),
        recordIds: [j * 3, j * 3 + 1],
      });
    }
  }
  const plan = generatePlan({ seed: 42, sessions: 2000, mixture: 'defense-stress' });
  const comparison = compareToTraceEvents(plan, events);
  assert.ok(comparison.farmIdentities > 50);
  assert.match(comparison.caveat, /not real humans/);
});
