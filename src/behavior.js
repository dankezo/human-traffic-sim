// Behavior engine: intent, session flow, dwell, scroll, mouse, touch,
// typing, awkward edges, and per-class bot session shapes.
//
// Design: docs/DESIGN-RESEARCH.md sections 3, 4.2, 4.3, 4.4, 4.7.
// Every parameter that shapes behavior is drawn per person in persona.js;
// this module only applies the equations. Priors stay labeled in the design
// doc; nothing here is cited as measured human data.

import { clamp, round4 } from './stats.js';

export const PAGE_TYPES = {
  home: { path: '/', wordsMedian: 420, dwellK: 0.72, dwellLambda: 17 },
  list: { path: '/list', wordsMedian: 650, dwellK: 0.70, dwellLambda: 23 },
  article: { path: '/article', wordsMedian: 850, dwellK: 0.78, dwellLambda: 38 },
  product: { path: '/product', wordsMedian: 520, dwellK: 0.74, dwellLambda: 28 },
  search: { path: '/search', wordsMedian: 300, dwellK: 0.68, dwellLambda: 14 },
  form: { path: '/form', wordsMedian: 220, dwellK: 0.80, dwellLambda: 34 },
  cart: { path: '/cart', wordsMedian: 260, dwellK: 0.76, dwellLambda: 25 },
  login: { path: '/login', wordsMedian: 120, dwellK: 0.82, dwellLambda: 21 },
  checkout: { path: '/checkout', wordsMedian: 340, dwellK: 0.80, dwellLambda: 38 },
  account: { path: '/account', wordsMedian: 380, dwellK: 0.74, dwellLambda: 23 },
};

const INTENTS = ['read', 'shop', 'search_task', 'account_task', 'browse'];

// Semi-Markov transitions per intent. Rows need not sum to 1; exit is a
// separate hazard so session length emerges instead of being scripted.
const TRANSITIONS = {
  read: { home: [['article', 5], ['list', 3], ['search', 1.5]], article: [['article', 3.2], ['list', 2.2], ['home', 1]], list: [['article', 5], ['list', 1.6]], search: [['article', 4], ['list', 2]] },
  // Funnel weights (v0.5): product-to-cart and cart-to-checkout lowered
  // toward OTTO train-head cart/order visit shares (0.160/0.047, fit
  // slice) after v0.4 deeper sessions pushed sim cart/checkout to
  // 0.189/0.093 against held-out 0.163/0.059. Cart page visit is not
  // an add-to-cart event: REES46 add-to-cart session share is 0.062 and
  // market add-to-cart is 5-8% of all sessions, both different
  // denominators - see docs/CALIBRATION.md v0.5.
  shop: { home: [['list', 4.5], ['search', 2.2], ['product', 1.6]], list: [['product', 5.5], ['list', 1.8], ['search', 1]], product: [['product', 2.6], ['list', 2.2], ['cart', 1.95]], search: [['list', 3.4], ['product', 2.6]], cart: [['checkout', 2.6], ['product', 1.2], ['list', 1]], checkout: [['home', 1]] },
  search_task: { home: [['search', 6], ['list', 1.5]], search: [['article', 3], ['product', 2.4], ['list', 2], ['search', 1.4]], article: [['search', 1.6], ['article', 1.8]], product: [['search', 1.4], ['list', 1.6]], list: [['product', 2.6], ['article', 2]] },
  account_task: { home: [['login', 5], ['account', 2]], login: [['account', 6]], account: [['account', 2], ['form', 2.2], ['home', 1]], form: [['account', 3], ['home', 1]] },
  browse: { home: [['list', 3.4], ['article', 2.4], ['product', 1.8], ['search', 1.2]], list: [['product', 3], ['article', 2], ['list', 1.6]], article: [['article', 2], ['list', 2]], product: [['list', 2.2], ['product', 2], ['cart', 0.6]], search: [['list', 2.6], ['article', 1.8]], cart: [['list', 1.4], ['checkout', 0.9]] },
};

const SEARCH_QUERIES = [
  'giay chay bo nam', 'dien thoai tam trung', 'cach nau pho bo', 'laptop van phong',
  'ao khoac mua dong', 'may loc nuoc', 'sach ky nang song', 've may bay ha noi',
  'running shoes sale', 'best budget phone', 'how to learn piano', 'coffee beans',
  'noi com dien', 'tai nghe bluetooth', 'ban phim co', 'kem chong nang',
  'cheap flights to lisbon', 'wireless earbuds review', 'python tutorial beginners', 'hotel near central station',
];

const FORM_TEXTS = [
  'Nguyen Van An', 'Tran Thi Mai', 'Le Hoang Nam', 'Pham Thu Hang',
  'Ha Noi, Viet Nam', 'Ho Chi Minh City', '12 Le Loi street', 'Giao hang nhanh giup minh',
  'Jane Smith', 'John Doe', 'Berlin, Germany', '221B Baker Street', 'Please deliver after 6pm',
];

function erf(x) {
  // Abramowitz-Stegun approximation, enough for progress curves.
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

function normalCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

// Sigma-lognormal stroke progress: Plamondon kinematic theory. The velocity
// peak sits at tPeak, before the midpoint - the asymmetry Bezier paths miss.
function strokeProgress(tMs, tPeakMs, sigma) {
  if (tMs <= 0) return 0;
  const mu = Math.log(tPeakMs) + sigma * sigma;
  return normalCdf((Math.log(tMs) - mu) / sigma);
}

export function fittsMovementTimeMs(digital, distancePx, targetWidthPx) {
  const id = Math.log2(distancePx / Math.max(4, targetWidthPx) + 1);
  return digital.fittsA + digital.fittsB * id;
}

// Generate one mouse movement. Returns summary always; points when detail
// is full. Pointing time follows Shannon Fitts; total MT adds a homing /
// visual-search component, because click-terminated segments in academic
// sets run far longer than the pure ballistic time at matched distance.
//
// Two regimes (fit on fit-split users only, docs/CALIBRATION.md motor
// v0.4): 'direct' aimed clicks like the SapiMouse guided task (MT median
// 785ms at 487px, velocity peak at 0.38 of segment), and 'explore'
// browse-then-click approaches like AdSERP real SERP browsing (MT median
// 1154ms at only 290px, peak at 0.19, mean 3.5 measured submovements):
// a fast primary stroke covering 68-85% of the distance, then a long
// low-speed homing phase with quick corrective darts. A single-regime
// model cannot match both segment shapes; web sessions mix the two.
// Motor regime parameters, fit on fit-split users only
// (scripts/calibrate-academic.py; docs/CALIBRATION.md). Exported so
// calibration sweeps vary them without editing the generator; the
// shipped defaults are the fitted values, not sweep leftovers.
export const MOTOR_PARAMS = {
  exploreShare: 0.55,
  exploreHomingMedianMs: 1000, exploreHomingSigma: 0.70,
  directHomingShare: 0.70,
  directHomingMedianMs: 450, directHomingSigma: 0.72,
  directNoHomingMedianMs: 80,
  exploreCorrections: [0, 0.10, 0.30, 0.35, 0.25],
  directCorrections: [0.08, 0.50, 0.42],
  overshootShare: 0.30,
  explorePeakHomingFrac: 0.05,
  directPeakHomingFrac: 0.35,
};

export function generateMouseMove(rng, digital, from, to, targetWidthPx, detail = 'summary', params = MOTOR_PARAMS) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const mtIdeal = fittsMovementTimeMs(digital, distance, targetWidthPx);
  const explore = rng.chance(params.exploreShare);
  const pointingMs = clamp(rng.lognormal(mtIdeal, 0.14), 90, 3200);
  const homingMs = explore
    ? clamp(rng.lognormal(params.exploreHomingMedianMs, params.exploreHomingSigma), 40, 3200)
    : (rng.chance(params.directHomingShare)
      ? clamp(rng.lognormal(params.directHomingMedianMs, params.directHomingSigma), 40, 2600)
      : clamp(rng.lognormal(params.directNoHomingMedianMs, 0.6), 10, 600));
  const mtMs = clamp(pointingMs + homingMs, 110, 4200);
  // Explore peak sits in the primary stroke, before homing; direct peak
  // is spread across the whole segment.
  const tPeakMs = homingMs * (explore ? params.explorePeakHomingFrac : params.directPeakHomingFrac)
    + pointingMs * clamp(rng.gaussian(digital.tPeakRatio, 0.06), 0.15, 0.60);
  const sigma = clamp(rng.gaussian(digital.sigmaLognormal, 0.025), 0.22, 0.5);
  const overshoot = rng.chance(params.overshootShare);
  const primaryFrac = overshoot
    ? rng.range(1.05, 1.15)
    : (explore ? rng.range(0.68, 0.85) : rng.range(0.88, 0.97));
  const corrections = distance < 60 ? (rng.chance(0.45) ? 1 : 0) : rng.weighted(
    (explore ? params.exploreCorrections : params.directCorrections)
      .map((weight, value) => ({ value, weight })),
  );
  const curveAmp = rng.gaussian(0, Math.min(130, distance * 0.24)) * (rng.chance(0.12) ? 2.2 : 1);
  const aimOffset = {
    x: rng.gaussian(0, targetWidthPx * 0.16),
    y: rng.gaussian(0, targetWidthPx * 0.16),
  };
  const landing = { x: to.x + aimOffset.x, y: to.y + aimOffset.y };
  const preClickDwellMs = clamp(rng.lognormal(205, 0.55), 35, 1400);
  // Hold median 84ms direct (SapiMouse fit) vs 104ms explore (AdSERP
  // fit), both with a long-hold tail.
  const clickHoldMs = rng.chance(0.08)
    ? clamp(rng.lognormal(460, 0.55), 180, 2400)
    : clamp(rng.lognormal(explore ? 105 : 88, 0.34), 30, 420);

  const summary = {
    regime: explore ? 'explore' : 'direct',
    distancePx: round4(distance),
    targetWidthPx,
    mtMs: round4(mtMs),
    pointingMs: round4(pointingMs),
    homingMs: round4(homingMs),
    mtIdealMs: round4(mtIdeal),
    tPeakRatio: round4(tPeakMs / mtMs), // segment ratio: onset-to-peak / onset-to-click (scored vs SapiMouse)
    tPeakPrimaryRatio: round4(clamp(digital.tPeakRatio,0.2,0.6)), // stroke physiology, definition-stable
    tPeakSegmentRatio: round4(tPeakMs / mtMs),
    submovements: 1 + corrections,
    overshoot,
    landingOffsetPx: round4(Math.hypot(aimOffset.x, aimOffset.y)),
    preClickDwellMs: round4(preClickDwellMs),
    clickHoldMs: round4(clickHoldMs),
  };
  if (detail !== 'full') return summary;

  const points = [];
  const sampleMs = 8; // 125 Hz device polling prior; browser coalesces later
  const dirX = distance === 0 ? 1 : (landing.x - from.x) / distance;
  const dirY = distance === 0 ? 0 : (landing.y - from.y) / distance;
  const perpX = -dirY;
  const perpY = dirX;
  const tremorPhase = rng.range(0, Math.PI * 2);
  let prev = { x: from.x, y: from.y };
  // Correlated (not per-sample white) motor noise: white noise creates
  // velocity spikes no real pointer shows, worst at the landing point.
  let noiseX = 0;
  let noiseY = 0;
  const steps = Math.max(4, Math.min(320, Math.round(mtMs / sampleMs)));
  const rawProgress = (t) => {
    let p = primaryFrac * strokeProgress(t, tPeakMs, sigma);
    // Corrective strokes pull the residual in late in the movement.
    // Explore corrections are quick darts (peak ~60ms after onset), not
    // stretched over the homing phase: stretched corrections produce no
    // measurable velocity peaks, unlike real hover corrections.
    for (let c = 0; c < corrections; c++) {
      const cStart = mtMs * ((overshoot ? 0.66 : (explore ? 0.45 : 0.52)) + c * (explore ? 0.13 : 0.15));
      const cPeak = cStart + (explore ? 60 : mtMs * 0.09);
      const residual = 1 - primaryFrac;
      p += (residual / corrections) * strokeProgress(Math.max(0, t - cStart), Math.max(18, cPeak - cStart), sigma * 0.9);
    }
    return p;
  };
  // Normalize so progress ends at exactly 1: the unnormalized CDF sum
  // stops short and forcing the landing point created a velocity spike
  // in the final sample that no real pointer shows.
  const endProgress = Math.max(0.5, rawProgress(mtMs));
  for (let s = 0; s <= steps; s++) {
    const t = (s / steps) * mtMs;
    const progress = clamp(rawProgress(t) / endProgress, 0, 1.18);
    const curve = Math.sin(Math.PI * clamp(progress, 0, 1)) * curveAmp;
    let x = from.x + (landing.x - from.x) * progress + perpX * curve;
    let y = from.y + (landing.y - from.y) * progress + perpY * curve;
    const speed = Math.hypot(x - prev.x, y - prev.y) / sampleMs; // px per ms
    const sdn = digital.sdnK * speed * sampleMs;
    const tremorSuppression = clamp(1 - speed * 1.6, 0.12, 1);
    const tremor = digital.tremorAmpPx * tremorSuppression
      * Math.sin(2 * Math.PI * digital.tremorHz * (t / 1000) + tremorPhase);
    const endTaper = clamp((steps - s) / 4, 0, 1);
    noiseX = noiseX * 0.72 + rng.gaussian(0, Math.max(0.02, sdn)) * endTaper;
    noiseY = noiseY * 0.72 + rng.gaussian(0, Math.max(0.02, sdn)) * endTaper;
    x += noiseX + perpX * tremor * endTaper;
    y += noiseY + perpY * tremor * endTaper;
    if (s === steps) { x = landing.x; y = landing.y; }
    points.push({ t: round4(t), x: round4(x), y: round4(y) });
    prev = { x, y };
  }
  return { ...summary, points };
}

// Touch kinematics fit on BrainRun (Papamichail et al., CC0,
// Zenodo 2598135; 2192 users, split by user 1461 fit / 731 held-out,
// aggregates in data/touch-targets.json). Game gestures, not web
// browsing: contact duration and swipe velocity are finger
// physiology, but approach time before a tap and landing error vs a
// target are NOT in BrainRun (no hover, no target), so mtMs and
// landingOffsetPx below remain labeled priors. Tap drift is also
// unmeasured there (97.5% of taps record a single point, dx=dy=0).
// Fit-split facts: tap contact median 66ms with a long-press tail
// (5.4% over 340ms) - a two-component mixture, not one lognormal;
// swipe duration median 116ms, near-independent of displacement
// (log-log slope 0.05); peak velocity scales as displacement^0.79
// (median 3.18 px/ms at 198px, residual sigma 0.41).
export const TOUCH_PARAMS = {
  tapMedianMs: 63, tapSigma: 0.55,
  tapLongPressShare: 0.04, tapLongPressMedianMs: 500, tapLongPressSigma: 0.7,
  swipeShiftMs: 20, swipeMedianMs: 100, swipeSigma: 0.6,
  swipeDispRefPx: 198, swipePeakRefPxMs: 3.18,
  swipePeakDispSlope: 0.79, swipePeakSigma: 0.41,
};

export function generateTouchTap(rng, params = TOUCH_PARAMS) {
  const longPress = rng.chance(params.tapLongPressShare);
  const contactMs = clamp(longPress
    ? rng.lognormal(params.tapLongPressMedianMs, params.tapLongPressSigma)
    : rng.lognormal(params.tapMedianMs, params.tapSigma), 8, 3000);
  return { contactMs: round4(contactMs), longPress };
}

// Swipe kinematics conditional on finger displacement. Duration is
// shifted-lognormal (fit KS 0.054 vs 0.098 plain lognormal); peak
// velocity follows the fitted displacement power law with lognormal
// residual, so duration, displacement and peak stay jointly
// plausible instead of three independent draws.
export function generateTouchSwipe(rng, displacementPx, params = TOUCH_PARAMS) {
  const disp = clamp(displacementPx, 10, 1200);
  const durationMs = clamp(
    params.swipeShiftMs + rng.lognormal(params.swipeMedianMs, params.swipeSigma),
    25, 2500,
  );
  const peakVelocityPxMs = clamp(
    params.swipePeakRefPxMs * Math.pow(disp / params.swipeDispRefPx, params.swipePeakDispSlope)
      * rng.lognormal(1, params.swipePeakSigma),
    0.1, 15,
  );
  return {
    displacementPx: round4(disp),
    durationMs: round4(durationMs),
    peakVelocityPxMs: round4(peakVelocityPxMs),
    meanVelocityPxMs: round4(disp / durationMs),
  };
}

const KEY_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const KEY_POS = {};
KEY_ROWS.forEach((row, r) => {
  [...row].forEach((ch, c) => { KEY_POS[ch] = [r, c + r * 0.35]; });
});
function adjacentKey(rng, ch) {
  const pos = KEY_POS[ch.toLowerCase()];
  if (!pos) return ch;
  const candidates = Object.keys(KEY_POS).filter((k) => {
    const p = KEY_POS[k];
    return k !== ch.toLowerCase() && Math.abs(p[0] - pos[0]) <= 1 && Math.abs(p[1] - pos[1]) <= 1.05;
  });
  return candidates.length ? rng.pick(candidates) : ch;
}
function digraphClass(prev, ch) {
  if (!prev) return 'start';
  if (prev === ch) return 'repeat';
  if (ch === ' ') return 'space';
  const a = KEY_POS[prev.toLowerCase()];
  const b = KEY_POS[ch.toLowerCase()];
  if (!a || !b) return 'other';
  const leftHand = (p) => p[1] < 4.6;
  if (leftHand(a) !== leftHand(b)) return 'alternate';
  return 'same_hand';
}
// Digraph multipliers measured on Aalto 136M fit split (96 typists,
// docs/CALIBRATION.md v0.3): alternate-hand fastest, shift/punct/other
// transitions slowest. Literature priors had repeat and space backwards.
// v0.4 refit on KeyRecs free-text fit split (66 typists, CC BY 4.0 Zenodo 7886743, md5 verified):
// alternate .773 repeat .852 same_hand 1.011 space .949 other 1.574; held-out 33 typists IKI median 175ms.
const DIGRAPH_MULT = { start: 1.14, repeat: 0.85, alternate: 0.77, same_hand: 1.01, space: 0.95, other: 1.57 };

// Typing with correction ecology, refit on KLiCKe composition logs
// (Tian et al. 2025, CC BY 4.0 via The Learning Agency; systematic
// sample of 360 of 4992 writers from the official WritingTask.zip,
// split by writer hash: 242 fit / 118 held-out, aggregates in
// data/typing-correction-targets.json). Composition is the estimand
// for search/form typing (own words), not transcription: fit split
// backspace share 0.114 of keyboard events, burst mean 4.21 with
// 21.5% of bursts deleting 5+ chars (revision deletions), pre-burst
// pause median 506ms (3.4x IKI median), within-burst IKI 135ms
// (0.92x), post-burst 315ms (2.1x), backspace hold 65ms vs 95ms
// overall. Held-out writers: share 0.104, burst mean 3.90, burst>=5
// 19.4%, same pause medians. The old ecology (Aalto/Dhakal
// transcription, share about 0.06, bursts capped at 4 by construction,
// no revision tail) is retained only as a cross-check in docs: it
// under-produces exactly the long delete-and-rephrase bursts that
// composition typing shows. Burst length here is a two-component
// mixture (immediate typo repair + revision deletion capped by chars
// already typed), so short query text truncates the revision tail
// naturally and realized share lands below the essay share.
export function generateTyping(rng, digital, text, detail = 'summary') {
  // Median IKI sits well below the WPM-implied mean interval: real
  // typists burst, then pause (Aalto mean/median IKI ratio about 1.49).
  const medianIki = (60000 / (digital.typingWpm * 5)) * 0.66;
  const typoProb = clamp(digital.typingErrorRate * 1.12, 0.006, 0.30); // tuned so long-text pooled backspace share lands on KLiCKe fit 0.114
  const events = [];
  let t = 0;
  let backspaces = 0;
  let typos = 0;
  let uncorrected = 0;
  let correctionBursts = 0;
  let revisionBursts = 0;
  let maxBurst = 0;
  let prev = '';
  const paceWander = { value: 0 };
  let pendingPauseMs = 0;
  const pushKey = (key, ikiMult = 1) => {
    paceWander.value = clamp(paceWander.value * 0.94 + rng.gaussian(0, 0.07), -0.4, 0.4);
    let iki = clamp(rng.lognormal(medianIki * ikiMult * Math.exp(paceWander.value), 0.48), 24, 2400);
    // Word-planning pauses: about 4% of intervals carry an extra pause,
    // which is where the real IKI right tail comes from.
    if (rng.chance(0.04)) iki += clamp(rng.lognormal(380, 0.7), 80, 2600);
    iki += pendingPauseMs;
    pendingPauseMs = 0;
    t += iki;
    // Backspace hold is shorter than character hold (KLiCKe fit:
    // 65ms vs 95ms median, ratio 0.68).
    const dwell = clamp(rng.lognormal(94 * (52 / Math.max(18, digital.typingWpm)) ** 0.18, 0.38), 30, 420)
      * (key === 'Backspace' ? 0.7 : 1);
    events.push({ t: round4(t), key, ikiMs: round4(iki), dwellMs: round4(dwell) });
    if (key === 'Backspace') backspaces++;
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const mult = DIGRAPH_MULT[digraphClass(prev, ch)] ?? 1;
    if (/[a-z]/i.test(ch) && rng.chance(typoProb)) {
      typos++;
      pushKey(adjacentKey(rng, ch), mult);
      const detected = rng.chance(0.90);
      if (detected) {
        // Detection lag: 0-3 more characters before the repair burst.
        const lag = rng.weighted([
          { value: 0, weight: 0.52 }, { value: 1, weight: 0.27 },
          { value: 2, weight: 0.14 }, { value: 3, weight: 0.07 },
        ]);
        let typed = 1;
        for (let k = 1; k <= lag && i + k < text.length; k++) {
          pushKey(text[i + k], DIGRAPH_MULT[digraphClass(text[i + k - 1], text[i + k])] ?? 1);
          typed++;
        }
        // Revision component (KLiCKe fit: 21.5% of bursts delete 5+
        // chars): about 25% of detected corrections escalate into a
        // delete-and-rephrase of already-typed text, extra depth
        // lognormal median 7 chars, capped by chars typed so far.
        let extra = 0;
        if (rng.chance(0.25)) {
          extra = Math.min(i, clamp(Math.round(rng.lognormal(7, 0.85)), 3, 48));
          if (extra < 3) extra = 0;
        }
        const burst = typed + extra;
        correctionBursts++;
        if (extra > 0) revisionBursts++;
        if (burst > maxBurst) maxBurst = burst;
        // Notice/revision-decision pause before the burst (KLiCKe
        // pre-burst median 506ms, 3.4x IKI median; revision bursts
        // carry the longer decision pause).
        pendingPauseMs += clamp(rng.lognormal(extra > 0 ? 560 : 280, 0.55), 60, 2400);
        // Within-burst backspace IKI is near-normal pace, not machine
        // gun (KLiCKe 135ms vs 147ms IKI median, ratio 0.92).
        for (let k = 0; k < burst; k++) pushKey('Backspace', 0.85);
        // Rephrase/retype planning pause (KLiCKe post-burst median
        // 315ms, 2.1x IKI median), then retype the deleted span.
        pendingPauseMs += clamp(rng.lognormal(120, 0.6), 30, 1200);
        for (let k = 0; k < burst; k++) {
          pushKey(text[i - extra + k], 0.9);
        }
        prev = text[i + typed - 1];
        i += typed;
        continue;
      }
      uncorrected++;
      prev = ch;
      i++;
      continue;
    }
    pushKey(ch, mult);
    if (ch === ' ' && rng.chance(0.16)) pendingPauseMs += clamp(rng.lognormal(320, 0.6), 60, 2200);
    prev = ch;
    i++;
  }
  const summary = {
    text,
    chars: text.length,
    keystrokes: events.length,
    backspaces,
    backspaceShare: round4(events.length ? backspaces / events.length : 0),
    correctionBursts,
    revisionBursts,
    maxBurst,
    typos,
    uncorrectedErrors: uncorrected,
    durationMs: round4(t),
    meanIkiMs: round4(events.length ? t / events.length : 0),
  };
  return detail === 'full' ? { ...summary, events } : summary;
}

// Scroll model refit on OPeRA (CC BY 4.0, Amazon shopping sessions,
// scroll_detail position/distance; fit 35 users, held-out 18 users,
// aggregates in data/scroll-device-targets.json). OPeRA records no
// page height, so the fitted estimands are screenfuls, not fractions:
// scrolled share, bursts per scrolled pageview, inter-scroll gap,
// delta in viewport heights, up-scroll share, max depth in
// screenfuls (1 + maxTop/viewportHeight). Page height in screenfuls
// below is a labeled prior that converts between the two; it is not
// fitted and its uncertainty is printed in trust detail.
const PAGE_HEIGHT_SCREENFULS = {
  article: 4.5, list: 6.5, product: 5.5, home: 3.5,
  search: 4, cart: 2.5, checkout: 2.5, account: 3,
};

export function generateScroll(rng, persona, pageType, words, detail = 'summary', site = null) {
  const digital = persona.digital;
  const readable = ['article', 'product', 'list'].includes(pageType);
  // Article reading scrolls more than commerce browsing (OPeRA is
  // commerce-only, so the article factor stays a labeled prior).
  const scrollProb = clamp(
    digital.scrollPropensity * (pageType === 'article' ? 1.12 : readable ? 1 : 0.45),
    0.02, 0.98,
  );
  const pageHeight = clamp(
    rng.lognormal(PAGE_HEIGHT_SCREENFULS[pageType] ?? 4, 0.45), 1.2, 24,
  );
  const fixatedFraction = round4(clamp(
    rng.gaussian(0.43 + (persona.traits.patience - 0.5) * 0.12, 0.18), 0.05, 0.95,
  ));
  if (!rng.chance(scrollProb)) {
    // No scroll: the first viewport is what was seen, so depth
    // fraction and screenfuls agree by construction.
    const depthScreenfuls = rng.range(0.7, 1.15);
    const depthFraction = round4(clamp(depthScreenfuls / pageHeight, 0.02, 0.95));
    return {
      scrolled: false, depthFraction, bursts: 0, upBursts: 0,
      depthScreenfuls: round4(depthScreenfuls),
      pageHeightScreenfuls: round4(pageHeight),
      pauseMedianMs: 0, deltaMedianScreenfuls: 0,
      wordsSeen: Math.round(words * depthFraction),
      fixatedFraction: round4(clamp(rng.gaussian(0.43, 0.18), 0.05, 0.95)),
      events: detail === 'full' ? [] : undefined,
    };
  }
  // Conditional depth is right-skewed in OPeRA (max depth median
  // 1.92 screenfuls, mean 3.63 on the fit split): lognormal median
  // by page type, not the old symmetric gaussian around 0.58-0.72.
  const medianDepth = clamp(
    (pageType === 'article' ? 0.70 : pageType === 'list' ? 0.31
      : pageType === 'product' ? 0.26 : 0.28)
    + (site?.scrollDepthAdd ?? 0) * 0.8
    + (persona.traits.openness - 0.5) * 0.08,
    0.05, 0.9,
  );
  const targetScreenfuls = clamp(
    rng.lognormal(medianDepth, 1.15) * pageHeight, 1.05, pageHeight,
  );
  // Bursts are generated, not counted from depth: down deltas are
  // lognormal in viewport heights (OPeRA fit median 0.341, heavy
  // tail), up-reread bursts are 24% of events (fit 0.238; the old
  // model labeled 7% up while still advancing), pauses lognormal
  // with median near the fit inter-scroll gap 1591ms at mid patience.
  const events = [];
  const pauses = [];
  const deltas = [];
  let pos = 1; // screenfuls seen; first viewport counts as 1
  let maxPos = 1;
  let upBursts = 0;
  let t = 0;
  while (maxPos < targetScreenfuls && events.length < 80) {
    const pauseMs = clamp(
      rng.lognormal(1450 * (0.6 + persona.traits.patience), 0.95), 140, 16000,
    );
    t += pauseMs;
    pauses.push(pauseMs);
    const up = events.length > 0 && pos > 1.2 && rng.chance(0.30);
    const delta = clamp(rng.lognormal(0.34, 1.25), 0.02, 4);
    deltas.push(delta);
    if (up) { upBursts++; pos = Math.max(1, pos - delta); }
    else { pos = Math.min(pageHeight, pos + delta); maxPos = Math.max(maxPos, pos); }
    const isTouch = digital.deviceClass === 'phone' || digital.deviceClass === 'tablet';
    // Finger travel per burst: content delta in screenfuls times a
    // viewport-height/momentum mapping (labeled prior, about 620px
    // per screenful at the BrainRun median displacement 198px);
    // duration and peak velocity conditional on displacement are
    // BrainRun-fitted (generateTouchSwipe).
    const swipe = isTouch
      ? generateTouchSwipe(rng.fork(`swipe-${events.length}`),
        clamp(delta * 620 * rng.lognormal(1, 0.35), 25, 900))
      : null;
    events.push({
      t: round4(t),
      deltaFraction: round4((up ? -delta : delta) / pageHeight),
      deltaScreenfuls: round4(up ? -delta : delta),
      depthAfter: round4(pos / pageHeight),
      depthAfterScreenfuls: round4(pos),
      pauseBeforeMs: round4(pauseMs),
      direction: up ? 'up-reread' : 'down',
      input: isTouch ? 'touch-swipe' : 'wheel',
      ...(swipe ? {
        swipeDurationMs: swipe.durationMs,
        swipeDisplacementPx: swipe.displacementPx,
        swipePeakVelocityPxMs: swipe.peakVelocityPxMs,
      } : {}),
    });
  }
  const depth = clamp(maxPos / pageHeight, 0.02, 1);
  const median = (xs) => {
    const sorted = [...xs].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  };
  const summary = {
    scrolled: true,
    depthFraction: round4(depth),
    bursts: events.length,
    upBursts,
    depthScreenfuls: round4(maxPos),
    pageHeightScreenfuls: round4(pageHeight),
    pauseMedianMs: round4(median(pauses)),
    deltaMedianScreenfuls: round4(median(deltas)),
    wordsSeen: Math.round(words * depth),
    // WebQAmGaze held-out participants fixated only about 43% of words
    // in a text (webcam gaze, skipping included): seen is not fixated,
    // and dwell bounds should be read against fixated words.
    fixatedFraction,
  };
  return detail === 'full' ? { ...summary, events } : summary;
}

function sampleIntent(rng, persona, site = null) {
  const t = persona.traits;
  const w = site?.intentWeights ?? {};
  return rng.weighted([
    { value: 'read', weight: (0.22 + t.openness * 0.35) * (w.read ?? 1) },
    { value: 'shop', weight: (0.20 + t.impulsivity * 0.28 + t.priceSensitivity * 0.18) * (w.shop ?? 1) },
    { value: 'search_task', weight: (0.20 + t.digitalLiteracy * 0.22) * (w.search_task ?? 1) },
    { value: 'account_task', weight: (persona.stratum === 'returning_loyal' ? 0.30 : 0.10) * (w.account_task ?? 1) },
    { value: 'browse', weight: (0.24 + t.noveltySeeking * 0.25) * (w.browse ?? 1) },
  ]);
}

function dwellForPage(rng, persona, pageType, words, scroll, site = null) {
  const def = PAGE_TYPES[pageType];
  const scale = def.dwellLambda
    * (0.55 + words / 950)
    * persona.digital.dwellScaleMult
    * (persona.stratum === 'impatient_skimmer' ? 0.55 : 1)
    * (persona.stratum === 'heavy_reader' && pageType === 'article' ? 1.5 : 1)
    * (site?.dwellMult ?? 1);
  let dwell = rng.weibull(scale, def.dwellK, 0.7, 1500);
  // Joint consistency: you cannot have read words you did not dwell on.
  // Skim/scan speed is about 2.8x silent reading speed (Brysbaert modes).
  const wordsSeen = scroll.wordsSeen ?? Math.round(words * (scroll.depthFraction ?? 0.1));
  const minDwell = (wordsSeen / (persona.digital.readingWpm * 2.8)) * 60;
  if (pageType === 'article' || pageType === 'product') {
    dwell = Math.max(dwell, minDwell * rng.range(0.72, 1.15));
  }
  return clamp(dwell, 0.7, 1800);
}

export function generateHumanSession(rng, actor, detail = 'summary', site = null) {
  const persona = actor.persona;
  const intent = sampleIntent(rng.fork('intent'), persona, site);
  const flowRng = rng.fork('flow');
  const pages = [];
  const awkward = [];
  const stack = [];
  // Entry page: real visits land deep (search/social referral), not
  // always on home. OTTO median visit is 2 item events; a sim that
  // always starts home+list inflates pages and duration medians.
  let current = intent === 'account_task' ? 'home'
    : intent === 'search_task' ? flowRng.weighted([{ value: 'search', weight: 0.55 }, { value: 'home', weight: 0.45 }])
    : intent === 'shop' ? flowRng.weighted([{ value: 'product', weight: 0.42 }, { value: 'list', weight: 0.36 }, { value: 'home', weight: 0.22 }])
    : intent === 'read' ? flowRng.weighted([{ value: 'article', weight: 0.55 }, { value: 'list', weight: 0.25 }, { value: 'home', weight: 0.20 }])
    : flowRng.weighted([{ value: 'home', weight: 0.5 }, { value: 'list', weight: 0.3 }, { value: 'article', weight: 0.2 }]);
  // Bounce segment: a large share of real visits are single-page
  // (OTTO visit single-event share 33-39%; Contentsquare bounce by
  // industry). Without this segment the session-length distribution is
  // far too concentrated - measured in docs/CALIBRATION.md.
  const bounceProb = clamp(
    (site?.bounceShare ?? 0.30) * (1.18 - persona.traits.patience * 0.36)
      * (persona.stratum === 'impatient_skimmer' ? 1.35 : 1)
      * (persona.stratum === 'heavy_reader' ? 0.45 : 1),
    0.02, 0.85,
  );
  const isBounce = flowRng.chance(bounceProb);
  // Latent intent segment (v0.3, docs/CALIBRATION.md): single-page
  // visits split into fleeting (under GA4 10s engaged threshold) and
  // focused (single-page but engaged). Contentsquare bounce counts
  // both as bounce; GA4 bounce counts only fleeting. One bounce draw
  // cannot match both definitions, so the segment is explicit.
  // Polarization (v0.5): held-out OTTO and independent REES46 both show
  // single share about 0.33-0.34 with median 2 events and mean 4.7 -
  // a large exactly-2 mass plus a deep tail. v0.4 sim had two-page
  // share only 0.059 (commerce), so the median sat at 3 while the mean
  // lagged. Fleeting share up (GA4-engaged gap), deep share up, and
  // segment-conditional exit hazard below create the missing mass.
  const segment = isBounce
    ? (flowRng.chance(0.90) ? 'fleeting' : 'focused_single')
    : (flowRng.chance(0.215 + persona.traits.patience * 0.12) ? 'deep' : 'engaged_multi');
  const deepSession = segment === 'deep';
  const pageBudget = isBounce ? 1 : Math.max(2, Math.round(flowRng.lognormal(
    (persona.stratum === 'heavy_reader' ? 7.5 : persona.stratum === 'impatient_skimmer' ? 2.8 : 4.9)
      * (site?.pageBudgetMult ?? 1),
    0.62, 2, 42,
  )));
  // Device session-time effect: Contentsquare retail desktop 5m07s vs
  // mobile 2m19s (ratio 2.21); applied at dwell level at reduced
  // strength because page count also varies by device in reality.
  const deviceDwellMult = persona.digital.deviceClass === 'desktop' ? 1.32
    : persona.digital.deviceClass === 'tablet' ? 1.05 : 0.84;
  let recordsViewed = 0;
  let cursor = { x: actor.identity.viewport.width * flowRng.range(0.3, 0.7), y: actor.identity.viewport.height * flowRng.range(0.25, 0.6) };

  for (let step = 0; step < pageBudget; step++) {
    const def = PAGE_TYPES[current];
    const words = Math.round(flowRng.lognormal(def.wordsMedian, 0.45, 40, 6000));
    const scroll = generateScroll(flowRng.fork(`scroll-${step}`), persona, current, words, detail, site);
    if (isBounce) { // bounce visits barely scroll; keep words-seen consistent with short dwell
      const scrollKeep = segment === 'fleeting' ? flowRng.range(0.03, 0.10) : flowRng.range(0.50, 0.90);
      scroll.depthFraction = round4(scroll.depthFraction * scrollKeep);
      if (scroll.depthScreenfuls !== undefined) {
        scroll.depthScreenfuls = round4(scroll.depthFraction * (scroll.pageHeightScreenfuls ?? 1));
      }
      if (scroll.events) {
        for (const e of scroll.events) {
          e.deltaFraction = round4(e.deltaFraction * scrollKeep);
          e.depthAfter = round4(e.depthAfter * scrollKeep);
          if (e.deltaScreenfuls !== undefined) e.deltaScreenfuls = round4(e.deltaScreenfuls * scrollKeep);
          if (e.depthAfterScreenfuls !== undefined) e.depthAfterScreenfuls = round4(e.depthAfterScreenfuls * scrollKeep);
        }
      }
      if (scroll.wordsSeen !== undefined) scroll.wordsSeen = Math.round(words * scroll.depthFraction);
    }
    let dwellSec = dwellForPage(flowRng.fork(`dwell-${step}`), persona, current, words, scroll, site)
      * deviceDwellMult;
    if (step === 0 && !isBounce) dwellSec *= 1.22; // landing evaluation dwell
    if (segment === 'fleeting') dwellSec *= flowRng.range(0.04, 0.16);
    else if (segment === 'focused_single') dwellSec *= flowRng.range(0.8, 1.7);
    else if (segment === 'engaged_multi') dwellSec *= 1.0;
    if (deepSession) dwellSec *= 1 + 0.55 * (site?.deepTailMult ?? 1); // engaged tail: OTTO duration mean/median ratio about 5
    // Joint consistency after all multipliers: words seen cannot exceed
    // what the final dwell allows at skim speed. Leaving early means
    // seeing fewer words, not reading impossibly fast.
    if (scroll.wordsSeen !== undefined) {
      const maxWordsSeen = Math.floor(dwellSec * persona.digital.readingWpm * 2.8 / 60 * 1.35);
      if (scroll.wordsSeen > maxWordsSeen) scroll.wordsSeen = Math.max(0, maxWordsSeen);
      scroll.wordsFixated = Math.round(scroll.wordsSeen * (scroll.fixatedFraction ?? 0.43));
    }
    const page = {
      step,
      type: current,
      path: def.path,
      words,
      dwellSec: round4(dwellSec),
      scroll,
      clicks: [],
      typing: null,
      idleSec: 0,
    };
    if (current === 'article' || current === 'product') recordsViewed++;

    // Clicks: 0-3 per page, target sizes from real UI ranges.
    const clickCount = flowRng.weighted([
      { value: 0, weight: 0.30 }, { value: 1, weight: 0.44 },
      { value: 2, weight: 0.19 }, { value: 3, weight: 0.07 },
    ]);
    for (let c = 0; c < clickCount; c++) {
      const target = {
        x: actor.identity.viewport.width * flowRng.range(0.08, 0.92),
        y: actor.identity.viewport.height * flowRng.range(0.10, 0.92),
      };
      const targetWidth = flowRng.pick([28, 36, 44, 56, 72, 96, 128, 180]);
      if (persona.digital.deviceClass === 'phone' || persona.digital.deviceClass === 'tablet') {
        // Contact duration is BrainRun-fitted (generateTouchTap);
        // mtMs approach and landing offset remain labeled priors -
        // BrainRun records neither hover nor target position.
        const tap = generateTouchTap(flowRng.fork(`tap-${step}-${c}`));
        page.clicks.push({
          input: 'touch-tap',
          targetWidthPx: targetWidth,
          tapOffsetMm: round4(Math.abs(flowRng.gaussian(2.6, 1.7))),
          contactMs: tap.contactMs,
          longPress: tap.longPress,
          mtMs: round4(clamp(flowRng.lognormal(310, 0.45), 90, 1600)),
          tPeakRatio: null,
          submovements: 1,
          overshoot: false,
          landingOffsetPx: round4(Math.abs(flowRng.gaussian(4, 3.4))),
          preClickDwellMs: round4(clamp(flowRng.lognormal(180, 0.55), 30, 1100)),
          clickHoldMs: tap.contactMs,
        });
      } else if (persona.stratum === 'keyboard_only') {
        page.clicks.push({
          input: 'keyboard',
          targetWidthPx: targetWidth,
          mtMs: round4(clamp(flowRng.lognormal(640, 0.5), 160, 3200)),
          tPeakRatio: null,
          submovements: 0,
          overshoot: false,
          landingOffsetPx: 0,
          preClickDwellMs: round4(clamp(flowRng.lognormal(260, 0.5), 60, 1400)),
          clickHoldMs: round4(clamp(flowRng.lognormal(88, 0.35), 35, 320)),
          tabStops: flowRng.int(1, 14),
        });
      } else {
        const move = generateMouseMove(flowRng.fork(`mouse-${step}-${c}`), persona.digital, cursor, target, targetWidth, detail);
        page.clicks.push({ input: 'mouse', ...move });
        cursor = target;
      }
      // Misclick + recovery: small targets, mobile more than desktop.
      const misclickProb = (targetWidth < 44 ? 0.028 : 0.008)
        * (persona.digital.deviceClass === 'phone' ? 1.8 : 1)
        * (1.25 - persona.traits.digitalLiteracy * 0.5);
      if (flowRng.chance(misclickProb)) {
        awkward.push({ step, kind: 'misclick-recovery', recoverySec: round4(flowRng.lognormal(2.4, 0.6, 0.4, 18)) });
      }
    }

    if (current === 'search') {
      const query = flowRng.pick(SEARCH_QUERIES);
      page.typing = generateTyping(flowRng.fork(`typing-${step}`), persona.digital, query, detail);
    } else if (current === 'form' || current === 'checkout' || current === 'login') {
      const text = current === 'login' ? 'user@example.com' : flowRng.pick(FORM_TEXTS);
      page.typing = generateTyping(flowRng.fork(`typing-${step}`), persona.digital, text, detail);
      if (flowRng.chance(0.10 + persona.traits.impulsivity * 0.10)) {
        awkward.push({ step, kind: 'form-abandon', field: flowRng.pick(['name', 'address', 'phone', 'payment']) });
      }
    }

    // Idle / tab-park: dwell already counts reading; idle is extra dead time.
    // v0.6 session recovery: the device-mix shift toward phone
    // (dwell mult 0.84) and shallower OPeRA scroll (lower words-seen
    // dwell floor) pulled the sparse-hit duration median down
    // (commerce 53s to 48.7s, content 8.3s to 6.8s, seed 42) while
    // page counts, funnel and GA4-engaged were unchanged. The
    // scored duration clock (OTTO/Adressa last-hit minus first-hit)
    // includes inter-hit gaps, so engaged-multi - the median mass -
    // gets +0.05 idle chance where a sparse-hit held-out clock
    // justifies it (deepTailMult gating, as the deep tail), instead
    // of inflating page dwell: a +12% engaged dwell lift scored
    // similarly but pushed article dwell median to 89s, outside the
    // 35-85s behavioural band. Fleeting/deep untouched, so the
    // GA4 gap does not widen. 5-seed measured net positive in
    // docs/CALIBRATION.md v0.6.
    const idleChance = clamp(persona.digital.tabPropensity * 0.45
      + (segment === 'deep' ? 0.24 * (site?.deepTailMult ?? 1)
        : segment === 'engaged_multi' ? 0.05 + 0.05 * (site?.deepTailMult ?? 1) : 0), 0, 0.75);
    if (flowRng.chance(idleChance)) {
      page.idleSec = round4(flowRng.lognormal(deepSession ? 115 * (site?.deepTailMult ?? 1) : 95, 1.2, 4, 1740));
      awkward.push({ step, kind: 'tab-park-idle', idleSec: page.idleSec });
    }
    if (persona.digital.connection === 'slow' && flowRng.chance(0.16)) {
      awkward.push({ step, kind: 'refresh-after-slow-load' });
    }

    pages.push(page);

    // Exit hazard rises with step and falls with patience. Segment
    // term (v0.5): engaged_multi exits early at a decaying extra rate
    // (the exactly-2/3 mass in OTTO/REES46), deep sessions persist.
    const segmentExit = segment === 'engaged_multi' ? 0.30 * Math.exp(-step / 2.5)
      : segment === 'deep' ? -0.04 : 0;
    const exitProb = clamp(
      0.095 + step * 0.037 - persona.traits.patience * 0.10 + segmentExit
      + (persona.stratum === 'impatient_skimmer' ? 0.14 : 0) + (site?.exitHazardAdd ?? 0)
      - (persona.stratum === 'heavy_reader' ? 0.07 : 0),
      0.03, 0.82,
    );
    if (step >= 1 && flowRng.chance(deepSession ? exitProb * 0.22 : exitProb)) break;
    if (step === pageBudget - 1) break;

    // Back navigation through the explicit stack.
    if (stack.length && flowRng.chance(persona.digital.backPropensity)) {
      current = stack.pop();
      awkward.push({ step, kind: 'backtrack' });
      continue;
    }
    const options = TRANSITIONS[intent][current] || TRANSITIONS.browse[current] || [['home', 1]];
    const next = flowRng.weighted(options.map(([value, weight]) => ({ value, weight })));
    stack.push(current);
    current = next;
  }

  // Session duration as analytics define it: last hit minus first hit,
  // so the final page dwell is excluded. Comparing full dwell sums to
  // GA/OTTO durations inflates the median by one page.
  const lastPage = pages[pages.length - 1];
  const wallClockSec = pages.reduce((s, p) => s + p.dwellSec + p.idleSec, 0);
  const engagedSec = pages.reduce((s, p) => s + p.dwellSec, 0);
  const idleSec = pages.reduce((s, p) => s + p.idleSec, 0);
  const durationSec = Math.max(0, wallClockSec
    - (lastPage ? lastPage.dwellSec + lastPage.idleSec : 0));
  return {
    intent,
    segment,
    // Entry referrer mix shaped by Adressa day log (direct 0.48, search
    // 0.31, internal 0.14, social 0.02, other 0.05); archetype priors
    // shift search/social weight, labeled prior outside content.
    entryReferrer: flowRng.weighted([
      { value: 'direct', weight: 0.48 },
      { value: 'search', weight: site?.name === 'search' ? 0.10 : 0.31 },
      { value: 'internal', weight: 0.14 },
      { value: 'social', weight: site?.name === 'content' || site?.name === 'community' ? 0.05 : 0.02 },
      { value: 'other', weight: 0.05 },
    ]),
    // Return gap to a previous visit: same-day returners dominate
    // censored one-day windows (Adressa median 1.53h within-day), while
    // six-week windows show multi-day medians (MIND train 16.8h). A
    // two-component mixture, labeled prior, not scored.
    returnGapHours: round4(flowRng.chance(0.55)
      ? flowRng.lognormal(2.2, 0.9, 0.05, 20)
      : flowRng.lognormal(26, 0.85, 4, 24 * 21)),
    singlePage: pages.length === 1,
    // GA4 engaged: over 10s engaged, key event (checkout), or 2+ views.
    ga4Engaged: pages.length >= 2 || engagedSec > 10
      || pages.some((p) => p.type === 'checkout'),
    pages,
    awkward,
    pageCount: pages.length,
    recordsViewed,
    // Three duration definitions, kept separate on purpose (v0.3):
    // durationSec = analytics last-hit minus first-hit (OTTO/GA style,
    // includes idle gaps before the last hit, excludes final page);
    // engagedSec = dwell only, idle excluded (engaged-time style);
    // wallClockSec = everything including final page and idle.
    // Mixing these is how session-duration targets appear to disagree.
    durationSec: round4(durationSec),
    engagedSec: round4(engagedSec),
    wallClockSec: round4(wallClockSec),
    idleSec: round4(idleSec),
  };
}

// Bot/agent session shapes. Deliberately distinct distributions per class;
// the scorer must separate them from humans by behavior, and the adaptive
// bot is the honest hard case.
export function generateBotSession(rng, actor, detail = 'summary') {
  const cls = actor.actorClass;
  const params = actor.botParams || {};
  const pages = [];
  const maxPages = params.maxPages ?? 30;
  const pageCount = cls === 'good_bot_monitor'
    ? Math.min(maxPages, rng.int(3, 10))
    : Math.max(1, Math.round(rng.lognormal(Math.min(maxPages, 26), 0.7, 1, maxPages)));
  let recordsViewed = 0;
  let recordId = rng.int(1, 900);
  const partition = actor.index % 8;
  for (let step = 0; step < pageCount; step++) {
    let type;
    let path;
    if (cls === 'good_bot_monitor') {
      type = 'home'; path = '/';
    } else if (cls === 'form_abuse_bot') {
      type = params.targetForm === 'login' ? 'login' : params.targetForm === 'cart' ? 'cart' : 'search';
      path = PAGE_TYPES[type].path;
    } else if (step % 5 === 0 && cls !== 'ai_agent') {
      type = 'list'; path = `/list?page=${Math.floor(step / 5) + 1}`;
    } else {
      type = rng.chance(0.72) ? 'product' : 'article';
      if (params.enumeration === 'sequential') recordId += rng.int(1, 3);
      else if (params.enumeration === 'partitioned') recordId = partition * 125 + step * 8 + rng.int(0, 7);
      else recordId = rng.int(1, 1000);
      path = `${PAGE_TYPES[type].path}?id=${recordId}`;
      recordsViewed++;
    }
    let dwellSec;
    if (cls === 'good_bot_monitor') dwellSec = (params.intervalSec ?? 60) + rng.range(0, params.jitterSec ?? 1);
    else if (cls === 'ai_agent') dwellSec = rng.lognormal(params.thinkSecMedian ?? 6, 0.6, 0.8, 90);
    else if (cls === 'adaptive_bot') dwellSec = rng.lognormal(params.delaySecMedian ?? 4.5, 0.55, 0.6, 60);
    else dwellSec = rng.lognormal(params.delaySecMedian ?? 0.4, cls === 'naive_scraper' ? 0.22 : 0.38, 0.02, 30);

    const page = {
      step, type, path,
      words: Math.round(rng.lognormal(PAGE_TYPES[type].wordsMedian, 0.4, 40, 4000)),
      dwellSec: round4(dwellSec),
      scroll: { scrolled: cls === 'adaptive_bot' || cls === 'ai_agent', depthFraction: cls === 'adaptive_bot' ? round4(rng.range(0.15, 0.8)) : 0, bursts: cls === 'adaptive_bot' ? rng.int(1, 6) : 0 },
      clicks: [],
      typing: null,
      idleSec: 0,
    };
    if (cls === 'headless_scraper' || cls === 'herd_bot') {
      page.clicks.push({
        input: 'teleport', targetWidthPx: 64, mtMs: round4(rng.range(0, 18)),
        tPeakRatio: null, submovements: 0, overshoot: false, landingOffsetPx: 0,
        preClickDwellMs: round4(rng.range(0, 40)), clickHoldMs: round4(rng.range(0, 30)),
      });
    } else if (cls === 'adaptive_bot' || cls === 'ai_agent') {
      const digital = actor.persona.digital?.fittsB ? actor.persona.digital : null;
      const from = { x: 300, y: 300 };
      const to = { x: rng.range(80, 1100), y: rng.range(80, 800) };
      if (digital) {
        page.clicks.push({ input: 'mouse', ...generateMouseMove(rng.fork(`botmouse-${step}`), digital, from, to, 64, detail) });
      }
    }
    if (cls === 'form_abuse_bot') {
      page.typing = {
        text: '[form-abuse-pattern]', chars: 18, keystrokes: 18, backspaces: 0,
        backspaceShare: 0, typos: 0, uncorrectedErrors: 0,
        durationMs: round4(rng.range(4, 90)), meanIkiMs: round4(rng.range(0.2, 5)),
      };
    }
    pages.push(page);
  }
  return {
    intent: cls,
    segment: cls,
    singlePage: pages.length === 1,
    ga4Engaged: pages.length >= 2,
    pages,
    awkward: cls === 'ai_agent' && rng.chance(params.loopChance ?? 0.06)
      ? [{ step: 1, kind: 'agent-loop-retry' }] : [],
    pageCount: pages.length,
    recordsViewed,
    durationSec: round4(pages.reduce((s, p) => s + p.dwellSec, 0)),
    engagedSec: round4(pages.reduce((s, p) => s + p.dwellSec, 0)),
    wallClockSec: round4(pages.reduce((s, p) => s + p.dwellSec + p.idleSec, 0)),
    idleSec: round4(pages.reduce((s, p) => s + p.idleSec, 0)),
  };
}

export function generateSession(rng, actor, detail = 'summary', site = null) {
  return actor.actorClass === 'human'
    ? generateHumanSession(rng, actor, detail, site)
    : generateBotSession(rng, actor, detail);
}
