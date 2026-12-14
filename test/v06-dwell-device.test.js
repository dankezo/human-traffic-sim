// v0.6 lane: dwell_scroll OPeRA held-out scroll + device realized mix.
// Targets in data/scroll-device-targets.json (OPeRA CC BY 4.0 fit
// 35 users / held-out 18 users; StatCounter CC BY-SA snapshot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan } from '../src/plan.js';
import { computeTrust } from '../src/trust.js';

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const quantile = (xs, f) => [...xs].sort((a, b) => a - b)[Math.floor(f * xs.length)];

test('scroll screenfuls sit near OPeRA held-out users (commerce desktop)', () => {
  const plan = generatePlan({
    seed: 42, sessions: 4000, site: 'commerce', region: 'global',
    mixture: 'human-only', detail: 'full',
  });
  const pages = plan.sessions
    .filter((s) => s.identity.deviceClass === 'desktop')
    .flatMap((s) => s.session.pages.filter((p) => ['list', 'product'].includes(p.type)));
  const scrolled = pages.filter((p) => p.scroll.scrolled);
  const events = scrolled.flatMap((p) => p.scroll.events ?? []);
  // Held-out: scrolled per-user mean 0.815, bursts per-user mean
  // 5.66, gap median 1357ms (fit 1591), delta median 0.315 viewport,
  // up share 0.237, depth median 1.885 screenfuls. Bands allow the
  // fit/held-out user variance, not drift back to v0.5 (scrolled
  // 0.87, bursts 4.27, up 0.068).
  const scrolledShare = scrolled.length / pages.length;
  assert.ok(scrolledShare > 0.68 && scrolledShare < 0.82, `scrolled ${scrolledShare}`);
  const burstsMean = mean(scrolled.map((p) => p.scroll.bursts));
  assert.ok(burstsMean > 4.5 && burstsMean < 7.5, `bursts mean ${burstsMean}`);
  const upShare = events.filter((e) => e.direction === 'up-reread').length / events.length;
  assert.ok(upShare > 0.15 && upShare < 0.30, `up share ${upShare}`);
  const deltaMedian = quantile(events.map((e) => Math.abs(e.deltaScreenfuls)), 0.5);
  assert.ok(deltaMedian > 0.22 && deltaMedian < 0.42, `delta median ${deltaMedian}`);
  const pauseMedian = quantile(events.map((e) => e.pauseBeforeMs), 0.5);
  assert.ok(pauseMedian > 1100 && pauseMedian < 2100, `pause median ${pauseMedian}`);
  const depthMedian = quantile(scrolled.map((p) => p.scroll.depthScreenfuls), 0.5);
  assert.ok(depthMedian > 1.5 && depthMedian < 2.8, `depth screenfuls median ${depthMedian}`);
});

test('scroll fractions and screenfuls agree; up bursts move up', () => {
  const plan = generatePlan({
    seed: 7, sessions: 800, site: 'commerce', region: 'global',
    mixture: 'human-only', detail: 'full',
  });
  let upChecked = 0;
  for (const s of plan.sessions) {
    for (const p of s.session.pages) {
      const sc = p.scroll;
      assert.ok(sc.pageHeightScreenfuls >= 1.2 && sc.pageHeightScreenfuls <= 24);
      assert.ok(sc.depthScreenfuls > 0);
      assert.ok(Math.abs(sc.depthFraction - Math.min(1, sc.depthScreenfuls / sc.pageHeightScreenfuls) ) < 0.05,
        `fraction/screenful mismatch ${sc.depthFraction} vs ${sc.depthScreenfuls}/${sc.pageHeightScreenfuls}`);
      if (!sc.scrolled) assert.equal(sc.bursts, 0);
      for (const e of sc.events ?? []) {
        if (e.direction === 'up-reread') {
          upChecked++;
          assert.ok(e.deltaScreenfuls < 0 && e.deltaFraction < 0, 'up burst must move up');
        } else {
          assert.ok(e.deltaScreenfuls > 0, 'down burst must move down');
        }
      }
    }
  }
  assert.ok(upChecked > 100, `up bursts checked ${upChecked}`);
});

test('device realized mix lands on StatCounter target; tablet no longer 4%', () => {
  for (const region of ['global', 'us', 'eu', 'vietnam', 'sea']) {
    const plan = generatePlan({
      seed: 42, sessions: 4000, site: 'commerce', region, mixture: 'human-only',
    });
    const share = (k) => plan.sessions.filter((s) => s.identity.deviceClass === k).length / plan.sessions.length;
    assert.ok(share('tablet') < 0.03, `${region} tablet ${share('tablet')}`);
    if (region === 'global') {
      // StatCounter Oct 2026 page views: phone 0.6005 desktop
      // 0.3835 tablet 0.016. v0.5 realized 0.559/0.401/0.040.
      assert.ok(Math.abs(share('phone') - 0.6005) < 0.02, `phone ${share('phone')}`);
      assert.ok(Math.abs(share('desktop') - 0.3835) < 0.02, `desktop ${share('desktop')}`);
      assert.ok(Math.abs(share('tablet') - 0.016) < 0.01, `tablet ${share('tablet')}`);
    }
  }
});

test('trust prints OPeRA held-out parts and device score above 95', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 2000 });
  const dwell = trust.layers.find((l) => l.layer === 'dwell_scroll');
  assert.equal(dwell.evidence, 'measured-against-academic');
  assert.ok(dwell.detail.operaHeldOut.sim.pages > 500);
  assert.ok(dwell.detail.operaHeldOut.target.users === 18);
  assert.ok(dwell.detail.operaHeldOut.upShare > 0.8, `opera up part ${dwell.detail.operaHeldOut.upShare}`);
  const device = trust.layers.find((l) => l.layer === 'device_identity');
  assert.ok(device.score > 95, `device score ${device.score}`);
  assert.ok(device.detail.totalVariation < 0.02);
  assert.ok(device.detail.cruxHeldOut.includes('not collected'));
});
