// v0.5 session polarization + funnel tests.
// Targets: OTTO held-out test head, REES46 interior-session cross-check
// (validation only), Adressa held-out day, GA4 market medians as a
// printed gap (docs/CALIBRATION.md v0.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan } from '../src/plan.js';
import { computeTrust } from '../src/trust.js';

const humans = (site) => generatePlan({
  seed: 42, sessions: 4000, site, region: 'global', mixture: 'human-only',
}).sessions;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const share = (h, f) => h.filter(f).length / h.length;

test('commerce page-count distribution is polarized like OTTO/REES46', () => {
  const h = humans('commerce');
  const pages = h.map((s) => s.session.pageCount);
  const sorted = [...pages].sort((a, b) => a - b);
  // OTTO held-out + REES46 interior: single 0.33-0.34, median 2,
  // mean 4.73-4.74 events. Sim pages include home/list/search, so
  // bands allow unit distance but require the exactly-2 mass v0.4
  // lacked (two-page share was 0.059, median 3).
  assert.equal(sorted[Math.floor(sorted.length / 2)], 2, 'pages median 2');
  assert.ok(share(h, (s) => s.session.pageCount === 2) > 0.10, 'two-page mass present');
  assert.ok(mean(pages) > 3.6 && mean(pages) < 4.6, `pages mean ${mean(pages)}`);
  const single = share(h, (s) => s.session.pageCount === 1);
  assert.ok(single > 0.30 && single < 0.45, `single share ${single}`);
});

test('funnel cart/checkout shares sit near OTTO held-out, not v0.4 overshoot', () => {
  const h = humans('commerce');
  const cart = share(h, (s) => s.session.pages.some((p) => p.type === 'cart'));
  const checkout = share(h, (s) => s.session.pages.some((p) => p.type === 'checkout'));
  // OTTO held-out cart/order visit shares 0.163/0.059; v0.4 sim was
  // 0.189/0.093. Checkout page visit is not a completed order.
  assert.ok(cart > 0.12 && cart < 0.19, `cart share ${cart}`);
  assert.ok(checkout > 0.04 && checkout < 0.085, `checkout share ${checkout}`);
  assert.ok(checkout < cart, 'funnel narrows');
});

test('GA4-engaged gap narrowed but still printed above retail band', () => {
  const h = humans('commerce');
  const ga4 = share(h, (s) => s.session.ga4Engaged);
  // v0.4: 0.718. Market ecommerce medians 0.544-0.639, retail band in
  // trust detail 0.54-0.61. Multi-page share alone exceeds the band
  // top while single share matches OTTO/REES46, so the gap is a
  // denominator difference, asserted here so it cannot silently grow.
  assert.ok(ga4 > 0.61 && ga4 < 0.71, `ga4 engaged ${ga4}`);
  const fleeting = share(h, (s) => s.session.segment === 'fleeting');
  assert.ok(fleeting > 0.28, `fleeting share ${fleeting}`);
});

test('unscored archetypes stay near market rows after polarization', () => {
  // Contentsquare rows: saas 4.2 pages, booking 5.4 pages.
  const saas = mean(humans('saas').map((s) => s.session.pageCount));
  const booking = mean(humans('booking').map((s) => s.session.pageCount));
  assert.ok(saas > 3.6 && saas < 4.9, `saas pages mean ${saas}`);
  assert.ok(booking > 4.3 && booking < 6.0, `booking pages mean ${booking}`);
});

test('trust session/funnel scores improved over v0.4 without dwell regression', () => {
  const trust = computeTrust({ seed: 42, sessionsPerSite: 4000 });
  const get = (n) => trust.layers.find((l) => l.layer === n).score;
  // v0.4: session_shape 82.4, funnel 92.5, dwell_scroll 89.3,
  // composite 83.0. Bands leave seed headroom, forbid backsliding.
  assert.ok(get('session_shape') > 86, `session_shape ${get('session_shape')}`);
  assert.ok(get('funnel') > 95, `funnel ${get('funnel')}`);
  assert.ok(get('dwell_scroll') > 88, `dwell_scroll ${get('dwell_scroll')}`);
  assert.ok(trust.compositePercent > 84, `composite ${trust.compositePercent}`);
});
