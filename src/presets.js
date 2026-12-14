// Site archetypes and region aliases (v0.2 generalization).
//
// deepTailMult scales the deep-segment dwell/idle tail per archetype:
// commerce/content have sparse-hit held-out duration means (OTTO/
// Adressa) justifying a full tail; saas/booking only have dense-hit
// market session times, so their tail is damped (docs/CALIBRATION.md
// v0.5). Every archetype parameter carries a source/confidence label. Market
// targets are Contentsquare 2026 Digital Experience Benchmarks industry
// aggregates (99B sessions, Q4 2025, vendor customer data - see
// docs/DATA-SOURCES.md). Parameters without a market row are labeled
// priors, never presented as measured.

export const SITE_ARCHETYPES = {
  content: {
    label: 'Content / news',
    intentWeights: { read: 2.6, shop: 0.25, search_task: 0.8, account_task: 0.35, browse: 1.4 },
    pageBudgetMult: 1.02,
    // 0.88 to 0.94 in v0.6: shallower OPeRA scroll lowered the
    // article words-seen dwell floor and content duration median
    // fell 8.3s to 6.8s vs Adressa held-out 9s (docs/CALIBRATION.md).
    dwellMult: 0.94,
    scrollDepthAdd: 0.34,
    exitHazardAdd: 0.06,
    bounceShare: 0.49,
    deepTailMult: 1.0,
    source: 'Contentsquare 2026 media row: 2.5 pages/session, 2m25s session, 61.4% scroll rate; Adressa held-out day (CC BY-NC-SA, validation): 2.79 pages/session, single share 0.442, duration mean 208s median 14s; Chartbeat engaged-time (55% of pageviews under 15s engaged, definition differs from Adressa activeTime under-15 share 0.368).',
    confidence: 'market-aggregate + academic held-out validation',
  },
  commerce: {
    label: 'Commerce / retail',
    intentWeights: { read: 0.5, shop: 2.8, search_task: 1.1, account_task: 0.5, browse: 1.2 },
    pageBudgetMult: 2.10,
    dwellMult: 1.1,
    scrollDepthAdd: -0.04,
    exitHazardAdd: 0.0,
    bounceShare: 0.40,
    deepTailMult: 1.0,
    source: 'Contentsquare 2026 retail row: 5.1 pages/session, 2m58s, 42.3% scroll; OTTO held-out visit shape + REES46 independent session cross-check (docs/CALIBRATION.md v0.5).',
    confidence: 'held-out-raw + market-aggregate',
  },
  saas: {
    label: 'SaaS / dashboard',
    intentWeights: { read: 0.6, shop: 0.15, search_task: 0.7, account_task: 2.8, browse: 0.8 },
    pageBudgetMult: 1.6,
    dwellMult: 1.25,
    scrollDepthAdd: -0.06,
    exitHazardAdd: -0.05,
    bounceShare: 0.32,
    deepTailMult: 0.3,
    source: 'Contentsquare 2026 software row: 4.2 pages/session, 3m04s, 43.2% scroll. Account-task flow shape is a labeled prior.',
    confidence: 'market-aggregate + prior',
  },
  search: {
    label: 'Search / directory',
    intentWeights: { read: 0.7, shop: 0.7, search_task: 3.2, account_task: 0.3, browse: 0.9 },
    pageBudgetMult: 1.0,
    dwellMult: 0.62,
    scrollDepthAdd: -0.02,
    exitHazardAdd: 0.05,
    bounceShare: 0.46,
    deepTailMult: 0.5,
    source: 'Prior shaped by search-task literature (short SERP dwell, reformulation); no direct market row - labeled prior.',
    confidence: 'prior',
  },
  community: {
    label: 'Community / forum',
    intentWeights: { read: 1.8, shop: 0.2, search_task: 0.7, account_task: 0.9, browse: 1.8 },
    pageBudgetMult: 1.5,
    dwellMult: 1.1,
    scrollDepthAdd: 0.06,
    exitHazardAdd: -0.04,
    bounceShare: 0.28,
    deepTailMult: 0.7,
    source: 'Prior: long thread reading, returning members. No direct market row - labeled prior.',
    confidence: 'prior',
  },
  booking: {
    label: 'Booking / travel',
    intentWeights: { read: 0.6, shop: 1.6, search_task: 1.6, account_task: 0.7, browse: 1.0 },
    pageBudgetMult: 2.6,
    dwellMult: 1.42,
    scrollDepthAdd: 0.04,
    exitHazardAdd: -0.06,
    bounceShare: 0.34,
    deepTailMult: 0.3,
    source: 'Contentsquare 2026 travel row: 5.4 pages/session, 4m26s, 55.1% scroll.',
    confidence: 'market-aggregate',
  },
};

export const SITE_ALIASES = {
  news: 'content', media: 'content', blog: 'content',
  retail: 'commerce', ecommerce: 'commerce', shop: 'commerce',
  dashboard: 'saas', app: 'saas',
  directory: 'search',
  forum: 'community', social: 'community',
  travel: 'booking', hospitality: 'booking',
};

export function resolveSiteArchetype(name) {
  const key = SITE_ALIASES[name] || name;
  const archetype = SITE_ARCHETYPES[key];
  if (!archetype) {
    throw new Error(
      `unknown site archetype: ${name}. Valid: ${Object.keys(SITE_ARCHETYPES).join(', ')} (aliases: ${Object.keys(SITE_ALIASES).join(', ')})`,
    );
  }
  return { name: key, ...archetype };
}

// Region preset names accepted by --region / config.region. Canonical
// persona preset keys live in persona.js PRESETS.
export const REGION_ALIASES = {
  vietnam: 'vn', vn: 'vn',
  global: 'global', world: 'global',
  us: 'us', usa: 'us', 'united-states': 'us',
  eu: 'eu', europe: 'eu',
  sea: 'sea', 'southeast-asia': 'sea',
};

export function resolveRegion(name, validKeys) {
  const key = REGION_ALIASES[name] || name;
  if (!validKeys.includes(key)) {
    throw new Error(
      `unknown region: ${name}. Valid: ${validKeys.join(', ')} (aliases: ${Object.keys(REGION_ALIASES).join(', ')})`,
    );
  }
  return key;
}
