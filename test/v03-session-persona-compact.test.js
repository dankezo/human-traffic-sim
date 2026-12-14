import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { generatePlan, compactPlan } from '../src/plan.js';
import { computeTrust } from '../src/trust.js';

const humans = (cfg) => generatePlan({ seed: 42, mixture: 'human-only', ...cfg }).sessions;

test('session segments and three duration clocks are consistent', () => {
  const h = humans({ sessions: 3000, site: 'commerce', region: 'global' });
  const segs = new Set(h.map((s) => s.session.segment));
  for (const k of ['fleeting', 'focused_single', 'engaged_multi', 'deep']) {
    assert.ok(segs.has(k), `segment ${k} present`);
  }
  for (const s of h) {
    const x = s.session;
    assert.equal(x.singlePage, x.pageCount === 1);
    assert.ok(x.wallClockSec + 0.01 >= x.engagedSec, 'wall >= engaged');
    assert.ok(Math.abs(x.wallClockSec - x.engagedSec - x.idleSec) < 0.01, 'wall = engaged + idle');
    assert.ok(x.durationSec <= x.wallClockSec + 0.01, 'analytics duration <= wall');
    if (x.singlePage) assert.equal(x.durationSec, 0, 'single-page analytics duration is 0');
    if (x.segment === 'fleeting' || x.segment === 'focused_single') assert.equal(x.pageCount, 1);
  }
  // Fleeting must actually be fleeting: mean engaged well under focused.
  const meanEng = (seg) => {
    const g = h.filter((s) => s.session.segment === seg);
    return g.reduce((a, s) => a + s.session.engagedSec, 0) / g.length;
  };
  assert.ok(meanEng('fleeting') < 10, `fleeting engaged ${meanEng('fleeting')}`);
  assert.ok(meanEng('focused_single') > meanEng('fleeting') * 3);
  const ga4 = h.filter((s) => s.session.ga4Engaged).length / h.length;
  assert.ok(ga4 > 0.6 && ga4 < 0.85, `ga4 engaged share ${ga4}`);
});

test('desktop sessions last longer than phone sessions', () => {
  const h = humans({ sessions: 4000, site: 'commerce', region: 'global' });
  const meanDur = (dev) => {
    const g = h.filter((s) => s.identity.deviceClass === dev);
    return g.reduce((a, s) => a + s.session.durationSec, 0) / g.length;
  };
  assert.ok(meanDur('desktop') > meanDur('phone') * 1.15,
    `desktop ${meanDur('desktop')} vs phone ${meanDur('phone')}`);
});

test('EU persona marginals match WPP x Eurostat internet target', () => {
  const eu = humans({ sessions: 3000, site: 'commerce', region: 'eu' });
  const age = eu.reduce((a, s) => a + s.persona.demographics.age, 0) / eu.length;
  const female = eu.filter((s) => s.persona.demographics.sex === 'female').length / eu.length;
  assert.ok(age > 43 && age < 50, `eu age mean ${age} (WPP x Eurostat internet target 46.64)`);
  assert.ok(Math.abs(female - 0.5052) < 0.03, `eu female ${female}`);
});

test('compact plan is much smaller and keeps runner fields', () => {
  const plan = generatePlan({ seed: 42, sessions: 2000, mixture: 'defense-stress' });
  const compact = compactPlan(plan);
  const raw = JSON.stringify(plan).length;
  const cRaw = JSON.stringify(compact).length;
  const cGzip = zlib.gzipSync(JSON.stringify(compact)).length;
  assert.ok(cRaw < raw * 0.5, `compact raw ${cRaw} vs summary ${raw}`);
  assert.ok(cGzip < zlib.gzipSync(JSON.stringify(plan)).length * 0.4);
  assert.equal(compact.sessions.length, 2000);
  assert.equal(compact.meta.detail, 'compact');
  for (const s of compact.sessions.slice(0, 50)) {
    assert.ok(s.actorClass && s.session && Array.isArray(s.session.pages));
    assert.ok(Number.isFinite(s.session.engagedSec));
  }
});

test('trust reports both duration clocks and EU persona part', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 1500 });
  const shape = trust.layers.find((l) => l.layer === 'session_shape');
  assert.ok(shape.detail.simEngagedMeanSec > 0);
  assert.ok(shape.detail.simWallClockMeanSec >= shape.detail.simEngagedMeanSec);
  assert.equal(shape.detail.marketRetailSessionSec, 178);
  assert.ok(shape.detail.simGa4EngagedShare > 0.5);
  const persona = trust.layers.find((l) => l.layer === 'persona_population');
  assert.ok(persona.detail.simEuAgeMean > 40);
  assert.equal(persona.detail.targetEuAgeMean, 46.642);
});
