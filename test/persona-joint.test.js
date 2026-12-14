import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PRESETS } from '../src/persona.js';
import { generatePopulation } from '../src/population.js';
import { computeTrust, EVIDENCE_MULTIPLIER } from '../src/trust.js';
import { correlation, mean } from '../src/stats.js';

const targets = JSON.parse(fs.readFileSync(
  new URL('../data/persona-joint-targets.json', import.meta.url), 'utf8'));

test('preset age bands and female shares match WPP internet targets', () => {
  for (const preset of ['vn', 'us', 'eu', 'sea', 'global']) {
    const target = targets.presets[preset].internet;
    const weights = PRESETS[preset].ageBands.map((b) => b.weight);
    assert.equal(weights.length, target.bands.length, preset);
    weights.forEach((w, i) => assert.ok(Math.abs(w - target.bands[i]) < 0.001,
      `${preset} band ${i}: preset ${w} vs target ${target.bands[i]}`));
    assert.ok(Math.abs(PRESETS[preset].femaleShare - target.femaleShare) < 0.001, preset);
    assert.ok(Math.abs(PRESETS[preset].education.tertiary
      - targets.education[preset].internetTertiary) < 0.001, preset);
  }
});

test('persona marginals land on targets at n=20000 (vn/eu/sea)', () => {
  for (const preset of ['vn', 'eu', 'sea']) {
    const { actors } = generatePopulation({
      seed: 11, sessions: 20000, preset, mixture: 'human-only',
    });
    const target = targets.presets[preset].internet;
    const ageMean = mean(actors.map((a) => a.persona.demographics.age));
    assert.ok(Math.abs(ageMean - target.ageMean) < 1.2,
      `${preset} age mean ${ageMean} vs target ${target.ageMean}`);
    const female = actors.filter((a) => a.persona.demographics.sex === 'female').length / actors.length;
    assert.ok(Math.abs(female - target.femaleShare) < 0.02, `${preset} female ${female}`);
    const tertiary = actors.filter((a) => ['bachelor', 'postgrad']
      .includes(a.persona.demographics.education)).length / actors.length;
    assert.ok(Math.abs(tertiary - targets.education[preset].internetTertiary) < 0.025,
      `${preset} tertiary ${tertiary} vs ${targets.education[preset].internetTertiary}`);
  }
});

test('education co-varies with digital literacy per person', () => {
  const { actors } = generatePopulation({
    seed: 42, sessions: 8000, preset: 'global', mixture: 'human-only',
  });
  const eduScore = actors.map((a) => ({
    secondary: 0, vocational: 1, bachelor: 2, postgrad: 3,
  }[a.persona.demographics.education]));
  const corr = correlation(eduScore, actors.map((a) => a.persona.traits.digitalLiteracy));
  assert.ok(corr > 0.1 && corr < 0.45, `education-digitalLiteracy corr ${corr}`);
});

test('persona and joint layers carry measured evidence, not cross-check', () => {
  assert.equal(EVIDENCE_MULTIPLIER['measured-against-official'], 0.97);
  const trust = computeTrust({ seed: 42, sessionsPerSite: 2000 });
  const persona = trust.layers.find((l) => l.layer === 'persona_population');
  assert.equal(persona.evidence, 'measured-against-official');
  assert.equal(persona.evidenceMultiplier, 0.97);
  assert.ok(persona.score > 95, `persona score ${persona.score}`);
  for (const preset of ['vn', 'us', 'eu', 'sea', 'global']) {
    assert.ok(persona.detail.perPreset[preset].tv < 0.05, `${preset} TV`);
    assert.ok(persona.detail.perPreset[preset].oldBandScore < 0.85,
      `${preset} old bands were measurably off target`);
  }
  assert.ok(persona.detail.validation.pewUs2023.tvVsModelTarget < 0.02);
  const joint = trust.layers.find((l) => l.layer === 'joint_consistency');
  assert.equal(joint.evidence, 'measured-against-academic');
  assert.equal(joint.evidenceMultiplier, 0.97);
  assert.ok(joint.score > 75 && joint.score < 95,
    `joint score ${joint.score} (real OPeRA distance, not invariant 100)`);
  assert.equal(joint.detail.heldOutUsers.users, 18);
  assert.ok(joint.detail.heldOutUsers.purchaseWithoutCartShare > 0.4,
    'purchaseGivenCart denominator warning stays printed');
  assert.ok(joint.detail.parts.searchSessionShare < 0.75,
    'search share gap is scored, not hidden');
  assert.ok(joint.detail.readingBoundViolationShare < 0.2);
});
