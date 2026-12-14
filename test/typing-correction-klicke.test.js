// Typing correction ecology gates vs KLiCKe composition logs
// (CC BY 4.0; 242 fit / 118 held-out writers, aggregates in
// data/typing-correction-targets.json). These fail if the revision
// component is removed (burst tail collapses to the old max-4
// transcription ecology) or if notice/within/post pause structure
// regresses to machine-gun backspacing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Rng, samplePersona, generateTyping, computeTrust } from '../src/index.js';

const targets = JSON.parse(fs.readFileSync(
  new URL('../data/typing-correction-targets.json', import.meta.url), 'utf8'));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

function ecology(text, n, seed = 123) {
  const rng = new Rng(seed);
  const bursts = []; const pre = []; const within = []; const post = [];
  let bs = 0; let total = 0; let revision = 0; let correction = 0;
  for (let i = 0; i < n; i++) {
    const p = samplePersona(rng.fork(`p${i}`), 'global');
    const t = generateTyping(rng.fork(`t${i}`), p.digital, text, 'full');
    bs += t.backspaces; total += t.keystrokes;
    revision += t.revisionBursts; correction += t.correctionBursts;
    let run = 0;
    for (const e of t.events) {
      if (e.key === 'Backspace') {
        if (run === 0) pre.push(e.ikiMs); else within.push(e.ikiMs);
        run++;
      } else if (run > 0) { bursts.push(run); post.push(e.ikiMs); run = 0; }
    }
    if (run > 0) bursts.push(run);
  }
  return {
    pooledShare: bs / total, bursts,
    burstMean: bursts.reduce((a, x) => a + x, 0) / bursts.length,
    burstGe5: bursts.filter((x) => x >= 5).length / bursts.length,
    revisionShare: revision / Math.max(1, correction),
    preMedian: median(pre), withinMedian: median(within), postMedian: median(post),
  };
}

test('KLiCKe targets carry license, split discipline and held-out numbers', () => {
  assert.match(targets.source, /CC BY 4\.0/);
  assert.equal(targets.fit.writers, 242);
  assert.equal(targets.heldOut.writers, 118);
  assert.ok(targets.heldOut.backspaceShareKb > 0.09 && targets.heldOut.backspaceShareKb < 0.12);
  assert.ok(targets.heldOut.burstGe5Share > 0.15, 'revision tail present in real data');
});

test('long-text sim ecology matches KLiCKe held-out bands', () => {
  const essay = ('the quick brown fox jumps over the lazy dog near the river bank '
    + 'while people watch and wonder about the weather today ').repeat(14).slice(0, 1600);
  const eco = ecology(essay, 250);
  const held = targets.heldOut;
  assert.ok(Math.abs(eco.pooledShare - held.backspaceShareKb) < 0.025,
    `pooled share ${eco.pooledShare} vs held-out ${held.backspaceShareKb}`);
  assert.ok(Math.abs(eco.burstMean - held.burstMean) < 0.7,
    `burst mean ${eco.burstMean} vs held-out ${held.burstMean}`);
  assert.ok(Math.abs(eco.burstGe5 - held.burstGe5Share) < 0.06,
    `burst>=5 ${eco.burstGe5} vs held-out ${held.burstGe5Share}`);
  assert.ok(eco.revisionShare > 0.15 && eco.revisionShare < 0.35,
    `revision share of bursts ${eco.revisionShare}`);
  // Pause structure: decision pause before, near-normal pace inside,
  // rephrase pause after. Old ecology had within about 95ms and
  // post about 159ms; both must stay well above that.
  assert.ok(eco.preMedian > 380 && eco.preMedian < 720, `pre median ${eco.preMedian} vs held-out 506`);
  assert.ok(eco.withinMedian > 105 && eco.withinMedian < 200, `within median ${eco.withinMedian} vs held-out 139`);
  assert.ok(eco.postMedian > 220 && eco.postMedian < 460, `post median ${eco.postMedian} vs held-out 310`);
});

test('short query truncates revision tail but keeps it present', () => {
  const eco = ecology('wireless noise cancelling headphones black friday deal', 1500);
  assert.ok(eco.pooledShare > 0.07 && eco.pooledShare < 0.13, `query pooled share ${eco.pooledShare}`);
  assert.ok(eco.burstGe5 > 0.08, `query burst>=5 ${eco.burstGe5} (old ecology: 0)`);
  assert.ok(Math.max(...eco.bursts) >= 8, 'long delete-and-rephrase bursts occur in queries');
});

test('trust typing detail prints KLiCKe ecology and pooled share', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 800 });
  const typing = trust.layers.find((l) => l.layer === 'typing');
  assert.match(typing.source, /KLiCKe/);
  assert.equal(typing.detail.correctionEcology.klickeHeldOut.writers, 118);
  assert.ok(typing.detail.livePlanPooledBackspaceShare
    > typing.detail.livePlanBackspaceShare,
  'pooled share exceeds mean-of-samples (short-text truncation)');
});
