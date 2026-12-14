// Motor/typing academic calibration gates (v0.3). These pin sim summary
// statistics to held-out academic targets stored in
// data/motor-typing-targets.json (Aalto held-out typists, SapiMouse
// held-out users). Bands are wide enough for seed variation, narrow
// enough to fail if homing time, digraph multipliers or the IKI tail
// regress to the pre-calibration literature priors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Rng, samplePersona, generateTyping, generateMouseMove, computeTrust, EVIDENCE_MULTIPLIER } from '../src/index.js';

const targets = JSON.parse(fs.readFileSync(new URL('../data/motor-typing-targets.json', import.meta.url), 'utf8'));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

test('academic targets carry provenance, KS and AUC, no raw data', () => {
  assert.equal(targets.evidenceTier, 'measured-against-academic');
  assert.ok(targets.typing.ks.logIki < 0.1);
  assert.ok(targets.motor.ks.logMt < 0.3);
  assert.ok(targets.typing.aucPerTypistClassifier > 0.5, 'AUC printed, not hidden');
  assert.ok(targets.motor.aucPerSegmentClassifier.adserpHeldOut > 0.5);
  assert.ok(targets.motor.datasets.adserp.heldOut.score > targets.motor.beforeTwoDatasetBasis.adserpHeldOutScore,
    'web-browsing held-out score improved over single-regime model');
  assert.equal(EVIDENCE_MULTIPLIER['measured-against-academic'], 0.97);
});

test('typing sim matches Aalto held-out shape bands', () => {
  const rng = new Rng(123);
  const ikis = [];
  const holds = [];
  let bs = 0;
  let total = 0;
  for (let i = 0; i < 300; i++) {
    const p = samplePersona(rng.fork(`p${i}`), 'global');
    const t = generateTyping(rng.fork(`t${i}`), p.digital,
      'The quick brown fox jumps over the lazy dog near the river bank', 'full');
    bs += t.backspaces;
    total += t.keystrokes;
    for (const e of t.events) { ikis.push(e.ikiMs); holds.push(e.dwellMs); }
  }
  const ikiMedian = median(ikis);
  assert.ok(ikiMedian > 130 && ikiMedian < 215, `IKI median ${ikiMedian} vs held-out 160`);
  const over500 = ikis.filter((v) => v > 500).length / ikis.length;
  assert.ok(over500 > 0.05 && over500 < 0.17, `IKI over 500ms share ${over500} vs held-out about 0.097`);
  const holdMedian = median(holds);
  assert.ok(holdMedian > 88 && holdMedian < 122, `hold median ${holdMedian} vs held-out 104`);
  const share = bs / total;
  // Correction ecology estimand changed from Aalto transcription
  // (held-out 0.057) to KLiCKe composition (fit 0.114, held-out
  // 0.104 essay share; short text truncates revision bursts, see
  // data/typing-correction-targets.json and the KLiCKe test file).
  assert.ok(share > 0.07 && share < 0.13, `backspace share ${share} vs KLiCKe held-out 0.104`);
});

test('mouse sim matches two-regime held-out shape bands (AdSERP web + SapiMouse guided)', () => {
  const rng = new Rng(123);
  const mts = [];
  const holds = [];
  const tPeaks = [];
  const regimes = { explore: 0, direct: 0 };
  for (let i = 0; i < 3000; i++) {
    const p = samplePersona(rng.fork(`p${i}`), 'global');
    const d = 80 + 1100 * Math.pow(rng.next(), 1.6);
    const mv = generateMouseMove(rng.fork(`m${i}`), p.digital,
      { x: 600, y: 400 }, { x: 600 + d, y: 400 }, 56);
    mts.push(mv.mtMs);
    holds.push(mv.clickHoldMs);
    tPeaks.push(mv.tPeakRatio);
    regimes[mv.regime]++;
    assert.ok(mv.homingMs >= 0 && mv.pointingMs > 0);
  }
  // Summary MT median sits between SapiMouse held-out 819ms (guided,
  // 498px) and AdSERP held-out 1226ms (web browsing, 280px); the old
  // single-regime band topped at 1050 and failed real web segments.
  const mtMedian = median(mts);
  assert.ok(mtMedian > 900 && mtMedian < 1450, `MT median ${mtMedian} vs held-out 819 guided / 1226 web`);
  const holdMedian = median(holds);
  assert.ok(holdMedian > 80 && holdMedian < 120, `hold median ${holdMedian} vs held-out 88 guided / 110 web`);
  const tPeakMedian = median(tPeaks);
  assert.ok(tPeakMedian > 0.16 && tPeakMedian < 0.36, `t_peak median ${tPeakMedian} vs held-out 0.368 guided / 0.189 web`);
  const exploreShare = regimes.explore / 3000;
  assert.ok(exploreShare > 0.48 && exploreShare < 0.62, `explore regime share ${exploreShare}`);
});

test('trust motor/typing layers use academic evidence tier', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 800 });
  for (const name of ['motor', 'typing']) {
    const layer = trust.layers.find((l) => l.layer === name);
    assert.equal(layer.evidence, 'measured-against-academic');
    assert.equal(layer.evidenceMultiplier, 0.97);
    assert.ok(layer.score > 70 && layer.score < 100);
  }
  assert.ok(trust.compositePercent > 75 && trust.compositePercent < 90, // ceiling raised: persona/joint/device evidence lanes collected tax room
    `composite ${trust.compositePercent}`);
});
