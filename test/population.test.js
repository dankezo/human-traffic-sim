import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/rng.js';
import { samplePersona, TRAIT_NAMES } from '../src/persona.js';
import { sampleIdentity, validateIdentity, circadianHourWeights } from '../src/identity.js';
import { allocateMixture, MIXTURE_PRESETS } from '../src/actors.js';
import { generatePopulation } from '../src/population.js';
import { correlation, countBy, entropyBits, mean, sd } from '../src/stats.js';

test('population is deterministic per seed and differs across seeds', () => {
  const a = generatePopulation({ seed: 7, sessions: 200, mixture: 'realistic-web' });
  const b = generatePopulation({ seed: 7, sessions: 200, mixture: 'realistic-web' });
  const c = generatePopulation({ seed: 8, sessions: 200, mixture: 'realistic-web' });
  assert.equal(JSON.stringify(a.actors), JSON.stringify(b.actors));
  assert.notEqual(JSON.stringify(a.actors), JSON.stringify(c.actors));
});

test('session index forking: first 100 actors identical in 100 and 1000 runs', () => {
  // Mixture allocation changes class assignment with total N, so compare the
  // human-only preset where class is constant: persona/identity of actor i
  // must not depend on how many sessions were requested.
  const small = generatePopulation({ seed: 3, sessions: 100, mixture: 'human-only' });
  const large = generatePopulation({ seed: 3, sessions: 1000, mixture: 'human-only' });
  for (let i = 0; i < 100; i++) {
    assert.equal(small.actors[i].persona.demographics.age, large.actors[i].persona.demographics.age);
    assert.equal(small.actors[i].identity.userAgent, large.actors[i].identity.userAgent);
  }
});

test('100K identity draw has zero coherence violations', () => {
  const rng = new Rng('coherence-100k');
  let violations = 0;
  const kinds = {};
  for (let i = 0; i < 100000; i++) {
    const persona = samplePersona(rng.fork(`p-${i}`), i % 2 ? 'vn' : 'global');
    const identity = sampleIdentity(rng.fork(`i-${i}`), persona);
    violations += validateIdentity(identity).length;
    kinds[identity.deviceKind] = (kinds[identity.deviceKind] || 0) + 1;
  }
  assert.equal(violations, 0);
  assert.ok(Object.keys(kinds).length >= 7, `device kind coverage: ${JSON.stringify(kinds)}`);
});

test('validator catches planted incoherence (negative control)', () => {
  const rng = new Rng('validator-control');
  const persona = samplePersona(rng, 'vn');
  const identity = sampleIdentity(rng, persona);
  const broken = { ...identity, hardwareConcurrency: 128, deviceMemoryGb: 999 };
  assert.ok(validateIdentity(broken).length >= 2);
  const safariLie = { ...identity, userAgent: 'Mozilla/5.0 Version/17.0 Safari/605.1' };
  assert.ok(validateIdentity(safariLie).length >= 1);
});

test('persona marginals within tolerance (VN preset, n=20000)', () => {
  const { actors } = generatePopulation({ seed: 11, sessions: 20000, mixture: 'human-only', preset: 'vn' });
  const phoneShare = actors.filter((a) => a.identity.deviceClass === 'phone').length / actors.length;
  assert.ok(phoneShare > 0.60 && phoneShare < 0.82, `phone share ${phoneShare}`);
  const femaleShare = actors.filter((a) => a.persona.demographics.sex === 'female').length / actors.length;
  assert.ok(Math.abs(femaleShare - 0.5) < 0.02, `female share ${femaleShare}`);
  const meanAge = mean(actors.map((a) => a.persona.demographics.age));
  assert.ok(meanAge > 36 && meanAge < 44, `mean age ${meanAge} (WPP internet target 40.36)`);
  const strata = countBy(actors, (a) => a.persona.stratum);
  assert.ok(Object.keys(strata).length >= 10, `strata coverage ${JSON.stringify(strata)}`);
  for (const [stratum, count] of Object.entries(strata)) {
    assert.ok(count / actors.length < 0.45, `stratum ${stratum} dominates: ${count}`);
  }
});

test('traits are correlated per person, not independent, not constant', () => {
  const { actors } = generatePopulation({ seed: 13, sessions: 8000, mixture: 'human-only' });
  const get = (name) => actors.map((a) => a.persona.traits[name]);
  for (const name of TRAIT_NAMES) {
    assert.ok(sd(get(name)) > 0.08, `trait ${name} has fleet-constant smell, sd=${sd(get(name))}`);
  }
  const ages = actors.map((a) => a.persona.demographics.age);
  assert.ok(correlation(ages, get('digitalLiteracy')) < -0.25, 'digital literacy must fall with age');
  assert.ok(correlation(get('openness'), get('noveltySeeking')) > 0.15, 'openness/novelty correlation');
  assert.ok(correlation(get('patience'), get('impulsivity')) < -0.05, 'patience/impulsivity opposition');
});

test('no fleet-wide constants in digital parameters', () => {
  const { actors } = generatePopulation({ seed: 17, sessions: 4000, mixture: 'human-only' });
  for (const field of ['fittsB', 'typingWpm', 'readingWpm', 'dwellScaleMult']) {
    const values = actors.map((a) => a.persona.digital[field]);
    const unique = new Set(values).size;
    assert.ok(unique > values.length * 0.8, `${field}: only ${unique} unique of ${values.length}`);
    assert.ok(sd(values) > 0, `${field} sd zero`);
  }
  // Bounded ratios rounded to 4 decimals quantize naturally; the fleet
  // constant check there is spread, not uniqueness ratio.
  const tPeak = actors.map((a) => a.persona.digital.tPeakRatio);
  assert.ok(new Set(tPeak).size > 1000, 'tPeakRatio diversity');
  assert.ok(sd(tPeak) > 0.02, `tPeakRatio sd ${sd(tPeak)}`);
});

test('mixture allocation exact at 10000 for every preset', () => {
  for (const [name, ratios] of Object.entries(MIXTURE_PRESETS)) {
    const counts = allocateMixture(10000, ratios);
    const total = Object.values(counts).reduce((s, x) => s + x, 0);
    assert.equal(total, 10000, name);
    const sum = Object.values(ratios).reduce((s, x) => s + x, 0);
    for (const [cls, ratio] of Object.entries(ratios)) {
      assert.ok(Math.abs(counts[cls] - (ratio / sum) * 10000) <= 1, `${name}/${cls}`);
    }
  }
});

test('mixture population labels and interleaving', () => {
  const { actors, counts } = generatePopulation({ seed: 19, sessions: 10000, mixture: 'defense-stress' });
  const byClass = countBy(actors, (a) => a.actorClass);
  assert.deepEqual(byClass, counts);
  // Classes must not be sorted by index.
  const firstHundredHumans = actors.slice(0, 100).filter((a) => a.actorClass === 'human').length;
  assert.ok(firstHundredHumans > 30 && firstHundredHumans < 95, `interleave ${firstHundredHumans}`);
  for (const actor of actors) {
    assert.equal(actor.groundTruth, actor.actorClass);
    if (actor.actorClass !== 'human') assert.ok(actor.botParams, 'bot params present');
  }
});

test('NAT sharing: not one IP per session, cohorts bounded and labeled', () => {
  const { actors } = generatePopulation({ seed: 23, sessions: 10000, mixture: 'realistic-web' });
  const ips = countBy(actors, (a) => a.network.publicIpId);
  const uniqueIps = Object.keys(ips).length;
  assert.ok(uniqueIps < actors.length * 0.85, `unique IPs ${uniqueIps} too close to session count`);
  assert.ok(uniqueIps > actors.length * 0.15, `unique IPs ${uniqueIps} too few`);
  const maxCohort = Math.max(...Object.values(ips));
  assert.ok(maxCohort >= 8, 'some real sharing exists');
  for (const actor of actors) {
    assert.equal(actor.network.cohortSize, ips[actor.network.publicIpId]);
  }
});

test('circadian arrivals peak in evening, trough at night, never uniform', () => {
  const weights = circadianHourWeights(21, 0);
  const peak = weights.indexOf(Math.max(...weights));
  assert.ok(peak >= 19 && peak <= 22, `peak hour ${peak}`);
  assert.ok(weights[4] < weights[21] * 0.25, 'night trough');
  const { actors } = generatePopulation({ seed: 29, sessions: 10000, mixture: 'human-only' });
  const hours = countBy(actors, (a) => Math.floor(a.startOffsetSec / 3600));
  assert.ok((hours[21] || 0) > (hours[4] || 0) * 3, `evening vs night ${hours[21]} vs ${hours[4]}`);
});

test('identity entropy: profiles are diverse, duplicates are rare', () => {
  const { actors } = generatePopulation({ seed: 31, sessions: 10000, mixture: 'human-only' });
  const keys = countBy(actors, (a) => [
    a.identity.deviceKind, a.identity.screen.width, a.identity.screen.height,
    a.identity.hardwareConcurrency, a.identity.declaredBrowser, a.identity.colorScheme,
  ].join('|'));
  assert.ok(entropyBits(keys) > 5, `profile entropy ${entropyBits(keys)} bits`);
});
