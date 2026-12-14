import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/rng.js';
import { generatePlan } from '../src/plan.js';
import { generateMouseMove, generateTyping, fittsMovementTimeMs } from '../src/behavior.js';
import { samplePersona } from '../src/persona.js';
import { linregress, mean, summarize } from '../src/stats.js';

const plan = generatePlan({ seed: 42, sessions: 6000, mixture: 'defense-stress' });
const humans = plan.sessions.filter((s) => s.actorClass === 'human');

test('plan byte-identical per seed', () => {
  const a = JSON.stringify(generatePlan({ seed: 99, sessions: 300, mixture: 'realistic-web' }));
  const b = JSON.stringify(generatePlan({ seed: 99, sessions: 300, mixture: 'realistic-web' }));
  assert.equal(a, b);
});

test('pages per session: median 2-4, mean 3.2-5.2, bounce 20-45% (OTTO/market calibrated)', () => {
  const stats = summarize(humans.map((s) => s.session.pageCount));
  assert.ok(stats.p50 >= 2 && stats.p50 <= 4, `median ${stats.p50}`);
  assert.ok(stats.mean >= 3.2 && stats.mean <= 5.2, `mean ${stats.mean}`);
  const bounce = humans.filter((s) => s.session.pageCount === 1).length / humans.length;
  assert.ok(bounce > 0.20 && bounce < 0.45, `bounce share ${bounce}`); // OTTO single-event visit share 0.33-0.39
});

test('dwell: overall median 12-30s, article median 35-85s, long tail exists', () => {
  const all = summarize(humans.flatMap((s) => s.session.pages.map((p) => p.dwellSec)));
  assert.ok(all.p50 >= 12 && all.p50 <= 30, `dwell median ${all.p50}`);
  assert.ok(all.p90 > all.p50 * 3, 'dwell tail');
  const article = summarize(humans.flatMap((s) => s.session.pages.filter((p) => p.type === 'article').map((p) => p.dwellSec)));
  assert.ok(article.p50 >= 35 && article.p50 <= 85, `article dwell median ${article.p50}`);
});

test('joint consistency: article dwell covers skim time for words seen', () => {
  let checked = 0;
  let violations = 0;
  for (const s of humans) {
    for (const p of s.session.pages) {
      if (p.type !== 'article') continue;
      checked++;
      const wordsSeen = p.scroll.wordsSeen ?? 0;
      const skimSec = (wordsSeen / (s.persona.digital.readingWpm * 2.8)) * 60;
      if (p.dwellSec < skimSec * 0.65) violations++;
    }
  }
  assert.ok(checked > 500);
  assert.ok(violations / checked < 0.02, `joint violations ${violations}/${checked}`);
});

test('mouse: pointing Fitts-strong, total MT noisy like real segments, t_peak asymmetric', () => {
  // Academic calibration v0.3: pure pointing follows Fitts tightly, but
  // click-terminated total MT in SapiMouse/Balabit regresses on distance
  // with R2 only 0.03-0.09 because homing/search dominates. The old
  // R2 > 0.65 assertion was self-referential and unrealistic.
  const clicks = humans.flatMap((s) => s.session.pages.flatMap((p) => p.clicks)).filter((c) => c.input === 'mouse');
  assert.ok(clicks.length > 2000);
  const ids = clicks.map((c) => Math.log2(c.distancePx / c.targetWidthPx + 1));
  const regPointing = linregress(ids, clicks.map((c) => c.pointingMs));
  assert.ok(regPointing.r2 > 0.55, `pointing~ID R2 ${regPointing.r2}`);
  assert.ok(regPointing.b > 90 && regPointing.b < 175, `Fitts slope ${regPointing.b}`);
  const regTotal = linregress(ids, clicks.map((c) => c.mtMs));
  assert.ok(regTotal.r2 > 0.03 && regTotal.r2 < 0.45, `total MT~ID R2 ${regTotal.r2}`);
  const tPeak = summarize(clicks.map((c) => c.tPeakRatio));
  assert.ok(tPeak.mean > 0.18 && tPeak.mean < 0.38, `t_peak mean ${tPeak.mean} (two-regime: web 0.189 / guided 0.368 held-out medians)`);
  const overshootShare = clicks.filter((c) => c.overshoot).length / clicks.length;
  assert.ok(overshootShare > 0.18 && overshootShare < 0.42, `overshoot ${overshootShare}`);
  const exactCentre = clicks.filter((c) => c.landingOffsetPx === 0).length;
  assert.equal(exactCentre, 0, 'no exact-centre landings');
});

test('mouse full detail: points monotonic in time, velocity peaks before midpoint', () => {
  const rng = new Rng('mouse-full');
  const persona = samplePersona(rng, 'vn');
  let peakBeforeMid = 0;
  let trials = 0;
  for (let i = 0; i < 120; i++) {
    const move = generateMouseMove(rng.fork(`m-${i}`), persona.digital, { x: 100, y: 100 }, { x: 760, y: 520 }, 56, 'full');
    assert.ok(move.points.length >= 8);
    for (let k = 1; k < move.points.length; k++) {
      assert.ok(move.points[k].t >= move.points[k - 1].t, 'time monotonic');
    }
    let peakIdx = 0;
    let peakSpeed = -1;
    for (let k = 1; k < move.points.length; k++) {
      const speed = Math.hypot(move.points[k].x - move.points[k - 1].x, move.points[k].y - move.points[k - 1].y);
      if (speed > peakSpeed) { peakSpeed = speed; peakIdx = k; }
    }
    trials++;
    if (move.points[peakIdx].t / move.mtMs < 0.55) peakBeforeMid++;
  }
  assert.ok(peakBeforeMid / trials > 0.72, `peak before midpoint ${peakBeforeMid}/${trials}`);
});

test('fitts movement time grows with distance, shrinks with target width', () => {
  const digital = { fittsA: 20, fittsB: 125 };
  assert.ok(fittsMovementTimeMs(digital, 800, 40) > fittsMovementTimeMs(digital, 200, 40));
  assert.ok(fittsMovementTimeMs(digital, 800, 160) < fittsMovementTimeMs(digital, 800, 40));
});

test('typing: backspace share near KLiCKe composition ecology, IKI human-shaped', () => {
  const typings = humans.flatMap((s) => s.session.pages.map((p) => p.typing)).filter(Boolean);
  assert.ok(typings.length > 800);
  const share = typings.reduce((a, t) => a + t.backspaces, 0)
    / typings.reduce((a, t) => a + t.keystrokes, 0);
  // KLiCKe essay share fit 0.114 / held-out 0.104; plan texts are
  // short queries/forms, revision tail truncated, pooled plan share
  // lands below essay share (measured about 0.09).
  assert.ok(share > 0.06 && share < 0.12, `backspace share ${share}`);
  const rng = new Rng('typing-direct');
  const persona = samplePersona(rng, 'vn');
  const sample = generateTyping(rng, persona.digital, 'the quick brown fox jumps over the lazy dog', 'full');
  assert.ok(sample.events.length >= sample.chars);
  assert.ok(sample.meanIkiMs > 60 && sample.meanIkiMs < 900);
});

test('scroll: article scroll rate high, depth vs Contentsquare media scroll rate 0.614', () => {
  const article = humans.flatMap((s) => s.session.pages.filter((p) => p.type === 'article'));
  const rate = article.filter((p) => p.scroll.scrolled).length / article.length;
  assert.ok(rate > 0.72 && rate < 0.95, `article scroll rate ${rate}`);
  const depth = summarize(article.filter((p) => p.scroll.scrolled).map((p) => p.scroll.depthFraction));
  assert.ok(depth.mean > 0.45 && depth.mean < 0.80, `scroll depth mean ${depth.mean}`);
});

test('awkward edges all present at plausible rates', () => {
  const kinds = {};
  for (const s of humans) for (const a of s.session.awkward) kinds[a.kind] = (kinds[a.kind] || 0) + 1;
  for (const kind of ['misclick-recovery', 'backtrack', 'tab-park-idle', 'form-abandon']) {
    assert.ok(kinds[kind] > 20, `${kind}: ${kinds[kind]}`);
  }
  const misclickPerSession = kinds['misclick-recovery'] / humans.length;
  assert.ok(misclickPerSession < 0.35, `misclick rate ${misclickPerSession}`);
});

test('bot classes separate from humans on records and dwell', () => {
  const humanRecords = summarize(humans.map((s) => s.session.recordsViewed));
  for (const cls of ['naive_scraper', 'headless_scraper', 'adaptive_bot', 'herd_bot']) {
    const group = plan.sessions.filter((s) => s.actorClass === cls);
    const records = summarize(group.map((s) => s.session.recordsViewed));
    assert.ok(records.p50 > humanRecords.p50 * 5, `${cls} records p50 ${records.p50} vs human ${humanRecords.p50}`);
  }
  const naiveDwell = mean(plan.sessions.filter((s) => s.actorClass === 'naive_scraper')
    .flatMap((s) => s.session.pages.map((p) => p.dwellSec)));
  const humanDwell = mean(humans.flatMap((s) => s.session.pages.map((p) => p.dwellSec)));
  assert.ok(naiveDwell < humanDwell * 0.1, `naive dwell ${naiveDwell} vs human ${humanDwell}`);
  const adaptiveDwell = mean(plan.sessions.filter((s) => s.actorClass === 'adaptive_bot')
    .flatMap((s) => s.session.pages.map((p) => p.dwellSec)));
  assert.ok(adaptiveDwell > naiveDwell * 4, 'adaptive bot is the slow hard case');
});

test('teleport clicks only from headless/herd classes', () => {
  for (const s of plan.sessions) {
    for (const p of s.session.pages) {
      for (const c of p.clicks) {
        if (c.input === 'teleport') {
          assert.ok(['headless_scraper', 'herd_bot'].includes(s.actorClass), s.actorClass);
        }
      }
    }
  }
});
