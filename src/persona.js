// Persona sampler: demographics-lite + correlated traits + digital layer.
//
// Design: docs/DESIGN-RESEARCH.md section 4.1 and section 3.
// Confidence labels: age/sex/education marginals are measured against
// official statistics (UN WPP 2024 CC BY 3.0 IGO population reweighted by
// Eurostat EU2024 age/education internet-use rates, World Bank 2024
// penetration levels, Nemotron-Personas CC BY 4.0 education marginals;
// targets and validation errors in data/persona-joint-targets.json,
// reproduce with scripts/calibrate-persona-joint.py). Trait correlations
// remain L/M priors; OPeRA joint checks live in src/trust.js.
// The load-bearing rule: every parameter that shapes behavior is drawn per
// person from a distribution with correlation structure. Fleet-wide constants
// are a fingerprint of the simulator itself, so there are none here.

import { clamp, sigmoid, round4 } from './stats.js';

export const PRESETS = {
  vn: {
    label: 'Vietnam',
    femaleShare: 0.5003,
    timezone: 'Asia/Ho_Chi_Minh',
    locale: 'vi-VN',
    languages: ['vi-VN', 'vi', 'en'],
    // Age bands of internet users: UN WPP 2024 population reweighted by
    // internet-use rates (see header). Within-band age is uniform, which
    // flattens single-year cohort bumps - a labeled simplification.
    ageBands: [
      { value: [16, 24], weight: 0.1766 },
      { value: [25, 34], weight: 0.2171 },
      { value: [35, 44], weight: 0.2312 },
      { value: [45, 54], weight: 0.1763 },
      { value: [55, 64], weight: 0.1345 },
      { value: [65, 85], weight: 0.0642 },
    ],
    education: { tertiary: 0.1861, vocational: 0.1774, ageCenter: 40.4 },
    regions: [
      { value: 'hanoi', weight: 0.16 },
      { value: 'hcmc', weight: 0.20 },
      { value: 'urban_other', weight: 0.34 },
      { value: 'rural', weight: 0.30 },
    ],
    // Mobile-first population: device class base weights before conditioning.
    deviceBase: { phone: 0.74, desktop: 0.24, tablet: 0.02 },
    peakHour: 21,
    dataLimits: 'Age/sex: WPP2024 x Eurostat-gradient transfer model (penetration World Bank 2024 84.15%); Nemotron Vietnam full-population (n=1000000, CC BY 4.0) agrees with WPP adult base within 0.65y mean age. Education: Nemotron Vietnam marginals reweighted by Eurostat education use rates. Device split is a prior pending StatCounter VN snapshot fit.',
  },
  global: {
    label: 'Global',
    femaleShare: 0.4722,
    timezone: 'UTC',
    locale: 'en-US',
    languages: ['en-US', 'en'],
    ageBands: [
      { value: [16, 24], weight: 0.2277 },
      { value: [25, 34], weight: 0.2361 },
      { value: [35, 44], weight: 0.2196 },
      { value: [45, 54], weight: 0.174 },
      { value: [55, 64], weight: 0.1239 },
      { value: [65, 85], weight: 0.0186 },
    ],
    education: { tertiary: 0.23, vocational: 0.26, ageCenter: 37.4 },
    regions: [
      { value: 'urban', weight: 0.58 },
      { value: 'suburban', weight: 0.24 },
      { value: 'rural', weight: 0.18 },
    ],
    // Base weights are pre-conditioning: the office/income desktop
    // boost in samplePersona shifts realized shares about 6 points
    // toward desktop, so the base sits above the StatCounter target
    // (phone 0.6005 / desktop 0.3835 / tablet 0.016 page views) for
    // the realized session mix to land on it. Tablet 0.04 in every
    // preset was prior drift against a measured 0.016-0.024 range.
    deviceBase: { phone: 0.66, desktop: 0.324, tablet: 0.016 },
    peakHour: 21,
    dataLimits: 'Age/sex: WPP2024 world x Eurostat-gradient transfer model (penetration 71.2%); female share 0.4722 uses the World Bank female/male use ratio 68.2/74.2. Education is a labeled prior (mean of regional targets). Device split vs StatCounter GlobalStats page-view shares (CC BY-SA 3.0 snapshot).',
  },
  us: {
    label: 'United States',
    femaleShare: 0.495,
    timezone: 'America/New_York',
    locale: 'en-US',
    languages: ['en-US', 'en', 'es'],
    ageBands: [
      { value: [16, 24], weight: 0.1549 },
      { value: [25, 34], weight: 0.177 },
      { value: [35, 44], weight: 0.1768 },
      { value: [45, 54], weight: 0.1563 },
      { value: [55, 64], weight: 0.1553 },
      { value: [65, 85], weight: 0.1798 },
    ],
    education: { tertiary: 0.2726, vocational: 0.2412, ageCenter: 45.4 },
    regions: [
      { value: 'urban', weight: 0.62 },
      { value: 'suburban', weight: 0.26 },
      { value: 'rural', weight: 0.12 },
    ],
    deviceBase: { phone: 0.54, desktop: 0.44, tablet: 0.02 },
    peakHour: 21,
    dataLimits: 'Age/sex: WPP2024 x Eurostat-gradient transfer model (penetration 94.69%); Pew 2023 age gradient held out, band TV vs model target 0.0095. Education: Nemotron USA marginals (includes minors, so tertiary is a lower bound). Single timezone is a simplification - US spans 6 zones.',
  },
  eu: {
    label: 'European Union',
    femaleShare: 0.5052,
    timezone: 'Europe/Berlin',
    locale: 'en-GB',
    languages: ['en-GB', 'en', 'de', 'fr'],
    ageBands: [
      { value: [16, 24], weight: 0.1299 },
      { value: [25, 34], weight: 0.1579 },
      { value: [35, 44], weight: 0.1779 },
      { value: [45, 54], weight: 0.1857 },
      { value: [55, 64], weight: 0.1756 },
      { value: [65, 85], weight: 0.1729 },
    ],
    education: { tertiary: 0.2205, vocational: 0.4558, ageCenter: 46.6 },
    regions: [
      { value: 'urban', weight: 0.60 },
      { value: 'suburban', weight: 0.25 },
      { value: 'rural', weight: 0.15 },
    ],
    deviceBase: { phone: 0.57, desktop: 0.41, tablet: 0.02 },
    peakHour: 21,
    dataLimits: 'Age/sex: WPP2024 EU27 x Eurostat 2024 measured age use rates (no transfer for shape). Education: Nemotron France/Germany marginals reweighted by Eurostat education use rates; vocational share is high because DE Lehre/Fachschule and FR CAP/BEP count as vocational. Locale/timezone representative, not exhaustive.',
  },
  sea: {
    label: 'Southeast Asia',
    femaleShare: 0.4894,
    timezone: 'Asia/Jakarta',
    locale: 'en-SG',
    languages: ['en-SG', 'en', 'id', 'th', 'vi'],
    ageBands: [
      { value: [16, 24], weight: 0.2165 },
      { value: [25, 34], weight: 0.2333 },
      { value: [35, 44], weight: 0.2186 },
      { value: [45, 54], weight: 0.175 },
      { value: [55, 64], weight: 0.1218 },
      { value: [65, 85], weight: 0.0347 },
    ],
    education: { tertiary: 0.2, vocational: 0.2, ageCenter: 38.2 },
    regions: [
      { value: 'urban', weight: 0.52 },
      { value: 'suburban', weight: 0.20 },
      { value: 'rural', weight: 0.28 },
    ],
    deviceBase: { phone: 0.76, desktop: 0.22, tablet: 0.02 },
    peakHour: 21,
    dataLimits: 'Age/sex: WPP2024 pooled 11 SEA countries x Eurostat-gradient transfer model (population-weighted penetration 76.85%, Myanmar/Timor-Leste imputed). Nemotron has only Singapore+Vietnam SEA variants; Singapore is a high-income outlier used as validation, not fitted. Education is a labeled prior anchored on VN/SG. One timezone/locale cannot represent 11 countries.',
  },
};

const EDUCATIONS = ['secondary', 'vocational', 'bachelor', 'postgrad'];

// Trait factor model. Three latent factors keep the implied correlation
// matrix positive semidefinite by construction, unlike a hand-written
// correlation matrix that can silently stop being a valid covariance.
// Loadings are priors (confidence L) chosen so known directional relations
// hold: digital literacy falls with age, price sensitivity falls with
// income, novelty rises with openness, impulsivity opposes patience.
const TRAIT_DEFS = [
  // name, mean, factor loadings [cognitive, socioeconomic, temperament], age slope per decade from 35
  ['openness', 0.0, [0.55, 0.10, 0.15], -0.08],
  ['conscientiousness', 0.0, [0.30, 0.25, -0.10], 0.06],
  ['extraversion', 0.0, [0.05, 0.05, 0.55], -0.10],
  ['agreeableness', 0.1, [0.0, 0.05, 0.35], 0.05],
  ['neuroticism', -0.1, [-0.10, -0.15, 0.45], -0.04],
  ['digitalLiteracy', 0.0, [0.75, 0.35, -0.05], -0.45],
  ['patience', 0.0, [0.25, 0.10, -0.40], 0.12],
  ['priceSensitivity', 0.0, [-0.05, -0.65, 0.15], 0.03],
  ['impulsivity', -0.1, [-0.20, -0.10, 0.55], -0.18],
  ['conformity', 0.0, [-0.15, 0.0, 0.40], 0.02],
  ['trust', 0.0, [0.10, 0.15, -0.20], -0.03],
  ['noveltySeeking', 0.0, [0.50, 0.10, 0.30], -0.22],
];

export const TRAIT_NAMES = TRAIT_DEFS.map((d) => d[0]);

function sampleEducation(rng, age, preset) {
  // Preset tertiary/vocational shares are internet-user targets from
  // Nemotron education marginals reweighted by Eurostat education use
  // rates (data/persona-joint-targets.json). The old global function
  // put tertiary at 0.52 for a 30-year-old in every region - roughly
  // double the measured VN/EU internet-user share. Cohort slope is a
  // labeled prior centered on the preset target mean age so the
  // realized share lands on the target.
  const edu = preset.education ?? { tertiary: 0.23, vocational: 0.26, ageCenter: 40 };
  const tertiary = clamp(edu.tertiary + (edu.ageCenter - age) * 0.003, 0.02, 0.70);
  const vocational = clamp(edu.vocational + (edu.ageCenter - age) * 0.001, 0.02, 0.70);
  const weights = [
    { value: 'secondary', weight: Math.max(0.02, 1 - tertiary - vocational) },
    { value: 'vocational', weight: vocational },
    { value: 'bachelor', weight: tertiary * 0.88 },
    { value: 'postgrad', weight: tertiary * 0.12 },
  ];
  return rng.weighted(weights);
}

function sampleOccupation(rng, age, education) {
  if (age < 22) return rng.weighted([
    { value: 'student', weight: 0.72 },
    { value: 'service', weight: 0.18 },
    { value: 'office', weight: 0.10 },
  ]);
  if (age >= 62) return rng.weighted([
    { value: 'retired', weight: 0.62 },
    { value: 'service', weight: 0.14 },
    { value: 'office', weight: 0.10 },
    { value: 'homemaker', weight: 0.14 },
  ]);
  const officeBoost = education === 'bachelor' || education === 'postgrad' ? 0.30 : 0;
  return rng.weighted([
    { value: 'office', weight: 0.24 + officeBoost },
    { value: 'service', weight: 0.26 },
    { value: 'manual', weight: 0.18 },
    { value: 'self_employed', weight: 0.16 },
    { value: 'homemaker', weight: 0.08 },
    { value: 'student', weight: Math.max(0.01, 0.10 - (age - 22) * 0.01) },
  ]);
}

function sampleIncomeTier(rng, education, occupation) {
  let score = { secondary: -0.5, vocational: -0.1, bachelor: 0.45, postgrad: 0.8 }[education];
  score += { office: 0.3, self_employed: 0.25, service: -0.15, manual: -0.3, student: -0.7, retired: -0.35, homemaker: -0.2 }[occupation];
  score += rng.gaussian(0, 0.55);
  if (score < -0.55) return 'low';
  if (score < 0.35) return 'mid';
  if (score < 1.05) return 'upper_mid';
  return 'high';
}

function sampleTraits(rng, age, incomeTier, education) {
  // Education shifts the cognitive factor so education, digital
  // literacy and openness co-vary per person instead of education
  // being an independent label. Shift sizes are priors; the OPeRA
  // trait-behavior joint check in trust.js bounds how much trait
  // coupling behavior should show.
  const eduShift = { secondary: -0.35, vocational: -0.05, bachelor: 0.35, postgrad: 0.6 }[education] ?? 0;
  const factors = [rng.gaussian() + eduShift * 0.5, rng.gaussian(), rng.gaussian()];
  const incomeShift = { low: -0.7, mid: -0.15, upper_mid: 0.35, high: 0.8 }[incomeTier];
  const traits = {};
  for (const [name, mean, loadings, ageSlope] of TRAIT_DEFS) {
    const explained = loadings[0] ** 2 + loadings[1] ** 2 + loadings[2] ** 2;
    const residualSd = Math.sqrt(Math.max(0.08, 1 - explained));
    let z = mean
      + loadings[0] * factors[0]
      + loadings[1] * (factors[1] + incomeShift * 0.55)
      + loadings[2] * factors[2]
      + residualSd * rng.gaussian()
      + ageSlope * ((age - 35) / 10);
    traits[name] = round4(sigmoid(z * 1.15));
  }
  return traits;
}

// Strata are scoring rules over traits/demographics, not fixed archetypes
// repeated verbatim. Each person lands in exactly one primary stratum; the
// awkward edge behaviours stay persona-conditional probabilities downstream.
export function assignStratum(rng, demo, traits, digital) {
  const scores = {
    ordinary_reader: 1.0,
    heavy_reader: 0.25 + traits.openness * 0.9 + traits.digitalLiteracy * 0.5,
    shopper: 0.35 + traits.impulsivity * 0.7 + (demo.sex === 'female' ? 0.18 : 0),
    onboarding_new: 0.30 + (1 - traits.digitalLiteracy) * 0.55,
    mobile_first: digital.deviceClass === 'phone' ? 0.55 + traits.digitalLiteracy * 0.4 : 0.02,
    keyboard_only: 0.015 + (demo.age >= 60 ? 0.05 : 0) + traits.conscientiousness * 0.02,
    slow_connection: digital.connection === 'slow' ? 0.9 : 0.03,
    impatient_skimmer: 0.30 + traits.impulsivity * 0.9 - traits.patience * 0.35,
    returning_loyal: 0.30 + traits.conscientiousness * 0.5 + traits.trust * 0.4,
    elderly_cautious: demo.age >= 58 ? 1.15 - traits.digitalLiteracy * 0.4 : 0.01,
    student: demo.occupation === 'student' ? 1.25 : 0.01,
  };
  const items = Object.entries(scores).map(([value, weight]) => ({ value, weight: Math.max(0.005, weight) }));
  return rng.weighted(items);
}

export function samplePersona(rng, presetName = 'vn') {
  const preset = PRESETS[presetName];
  if (!preset) throw new Error(`unknown region preset: ${presetName}. Valid: ${Object.keys(PRESETS).join(', ')}`);
  const band = rng.weighted(preset.ageBands);
  const age = rng.int(band[0], band[1]);
  const sex = rng.chance(preset.femaleShare ?? 0.5) ? 'female' : 'male';
  const region = rng.weighted(preset.regions);
  const education = sampleEducation(rng, age, preset);
  const occupation = sampleOccupation(rng, age, education);
  const incomeTier = sampleIncomeTier(rng, education, occupation);
  const demo = { age, sex, region, education, occupation, incomeTier };
  const traits = sampleTraits(rng, age, incomeTier, education);

  // Digital layer, conditional on demographics + traits (design 4.1 layer C).
  const desktopBoost = (occupation === 'office' ? 0.22 : 0)
    + (incomeTier === 'high' ? 0.10 : 0)
    - (age < 25 ? 0.10 : 0);
  const deviceClass = rng.weighted([
    { value: 'phone', weight: Math.max(0.05, preset.deviceBase.phone - desktopBoost) },
    { value: 'desktop', weight: Math.max(0.03, preset.deviceBase.desktop + desktopBoost) },
    { value: 'tablet', weight: preset.deviceBase.tablet },
  ]);
  const connection = rng.weighted([
    { value: 'fast', weight: region === 'rural' ? 0.30 : 0.55 },
    { value: 'medium', weight: 0.38 },
    { value: 'slow', weight: region === 'rural' ? 0.32 : 0.07 },
  ]);

  // Motor/typing/reading parameters per person. Ranges from design section 3:
  // Fitts b 100-150 ms/bit, t_peak 0.32-0.45, sigma 0.30-0.40, SDN k
  // 0.02-0.05, tremor 8-12 Hz, typing mean 51.56 WPM SD 20.2 (Dhakal 2018),
  // reading mean 238 wpm (Brysbaert 2019). Skill shifts the means; the draw
  // is always per person.
  const skill = traits.digitalLiteracy;
  const ageMotorPenalty = clamp((age - 45) / 60, 0, 0.55);
  const digital = {
    deviceClass,
    connection,
    chronotypePhaseH: round4(clamp(rng.gaussian(0, 1.15) + (age < 25 ? 0.7 : age > 60 ? -0.8 : 0), -3, 3)),
    fittsA: round4(clamp(rng.gaussian(52 - skill * 18 + ageMotorPenalty * 36, 14), 4, 130)),
    fittsB: round4(clamp(rng.gaussian(168 - skill * 42 + ageMotorPenalty * 48, 20), 92, 260)),
    tPeakRatio: round4(clamp(rng.gaussian(0.37, 0.07), 0.22, 0.58)),
    sigmaLognormal: round4(clamp(rng.gaussian(0.35, 0.04), 0.24, 0.48)),
    sdnK: round4(clamp(rng.gaussian(0.034 - skill * 0.008 + ageMotorPenalty * 0.014, 0.007), 0.012, 0.07)),
    tremorHz: round4(clamp(rng.gaussian(10, 1.1), 7.5, 13)),
    tremorAmpPx: round4(clamp(rng.lognormal(0.30 + ageMotorPenalty * 0.35, 0.45), 0.05, 1.6)),
    typingWpm: round4(clamp(rng.gaussian(32 + skill * 42 - ageMotorPenalty * 16, 16), 8, 125)),
    typingErrorRate: round4(clamp(rng.lognormal(0.045 - skill * 0.02 + ageMotorPenalty * 0.02, 0.5), 0.004, 0.22)),
    readingWpm: round4(clamp(rng.gaussian(196 + traits.openness * 62 + skill * 34 - ageMotorPenalty * 30, 42), 85, 430)),
    tabPropensity: round4(clamp(rng.lognormal(0.10 + skill * 0.22, 0.65), 0.005, 0.85)),
    backPropensity: round4(clamp(rng.lognormal(0.085, 0.5), 0.01, 0.4)),
    // OPeRA fit split (35 users, Amazon list/product pageviews):
    // per-user scrolled share mean 0.737. The old mean near 0.88
    // overscrolled every readable page; see data/scroll-device-targets.json.
    scrollPropensity: round4(clamp(rng.gaussian(0.68 + traits.openness * 0.16, 0.15), 0.12, 0.97)),
    dwellScaleMult: round4(clamp(rng.lognormal(0.62 + traits.patience * 0.68, 0.38), 0.22, 3.4)),
  };

  const stratum = assignStratum(rng, demo, traits, digital);
  return { preset: presetName, demographics: demo, traits, digital, stratum };
}

export { EDUCATIONS };
