// Actor classes and mixture presets (design section 4.7).
//
// Every actor carries a ground-truth label so the scorer reports per class.
// Bot classes are labeled test actors for sites the operator owns or is
// authorized to test: rate-capped, localhost by default, no captcha solving,
// no stealth, no fingerprint spoofing, no credential material.

export const ACTOR_CLASSES = {
  human: {
    kind: 'human', label: 'Human persona', js: true, mouse: true,
    description: 'Seeded persona with correlated traits and research-grounded behavior.',
  },
  good_bot_crawler: {
    kind: 'good_bot', label: 'Declared search crawler', js: false, mouse: false,
    description: 'Robots-aware, polite rate, stable declared UA, breadth crawl.',
  },
  good_bot_monitor: {
    kind: 'good_bot', label: 'Uptime monitor', js: false, mouse: false,
    description: 'Fixed-interval single-URL checks.',
  },
  good_bot_api: {
    kind: 'good_bot', label: 'Legit API client', js: false, mouse: false,
    description: 'Regular cadence API-shaped requests with token-auth shape.',
  },
  naive_scraper: {
    kind: 'bad_bot', label: 'Naive scraper', js: false, mouse: false,
    description: 'Plain HTTP, no JS, sequential enumeration, near-constant delays.',
  },
  headless_scraper: {
    kind: 'bad_bot', label: 'Headless browser scraper', js: true, mouse: false,
    description: 'Default automation shape: teleport clicks, instant dwell, exact-centre targets.',
  },
  adaptive_bot: {
    kind: 'bad_bot', label: 'Humanlike adaptive bot', js: true, mouse: true,
    description: 'Jittered timing and mouse paths, slow under-threshold harvesting, identity rotation.',
  },
  herd_bot: {
    kind: 'bad_bot', label: 'Herd crew member', js: true, mouse: false,
    description: 'Coordinated identities, synchronized starts, partitioned target space.',
  },
  form_abuse_bot: {
    kind: 'bad_bot', label: 'Form abuse bot', js: true, mouse: false,
    description: 'Spam/refresh cadence against twin forms only. Pattern shape, never credential material.',
  },
  ai_agent: {
    kind: 'agent', label: 'AI agent browser', js: true, mouse: true,
    description: 'Snapshot-driven steps, long think pauses, semantic targets, occasional loops.',
  },
};

export const MIXTURE_PRESETS = {
  'human-only': { human: 1 },
  'realistic-web': {
    human: 0.55, good_bot_crawler: 0.08, good_bot_monitor: 0.02, good_bot_api: 0.05,
    naive_scraper: 0.10, headless_scraper: 0.08, adaptive_bot: 0.05,
    herd_bot: 0.03, form_abuse_bot: 0.02, ai_agent: 0.02,
  },
  'defense-stress': {
    human: 0.62, good_bot_crawler: 0.04, good_bot_monitor: 0.01, good_bot_api: 0.03,
    naive_scraper: 0.06, headless_scraper: 0.07, adaptive_bot: 0.08,
    herd_bot: 0.06, form_abuse_bot: 0.01, ai_agent: 0.02,
  },
  'bot-only': {
    naive_scraper: 0.28, headless_scraper: 0.24, adaptive_bot: 0.20,
    herd_bot: 0.16, form_abuse_bot: 0.06, ai_agent: 0.06,
  },
};

// Exact allocation by largest remainder, so a 10,000-session run hits the
// configured ratios to within one session per class - ratio drift would
// silently change what a false-positive number means.
export function allocateMixture(total, ratios) {
  const entries = Object.entries(ratios).filter(([, r]) => r > 0);
  const sum = entries.reduce((s, [, r]) => s + r, 0);
  if (sum <= 0) throw new Error('mixture ratios must sum to a positive value');
  const exact = entries.map(([cls, r]) => {
    const raw = (r / sum) * total;
    return { cls, count: Math.floor(raw), remainder: raw - Math.floor(raw) };
  });
  let assigned = exact.reduce((s, e) => s + e.count, 0);
  exact.sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; assigned < total; i = (i + 1) % exact.length) {
    exact[i].count++;
    assigned++;
  }
  const out = {};
  for (const e of exact) out[e.cls] = e.count;
  return out;
}

export function resolveMixture(mixture) {
  if (!mixture) return { name: 'realistic-web', ratios: MIXTURE_PRESETS['realistic-web'] };
  if (typeof mixture === 'string') {
    const canonical = mixture === 'antirea-stress' ? 'defense-stress' : mixture; // deprecated alias, removed in v0.3
    const ratios = MIXTURE_PRESETS[canonical];
    if (!ratios) throw new Error(`unknown mixture preset: ${mixture}. Valid: ${Object.keys(MIXTURE_PRESETS).join(', ')}, or a custom {actorClass: ratio} object. Actor classes: ${Object.keys(ACTOR_CLASSES).join(', ')}`);
    mixture = canonical;
    return { name: mixture, ratios };
  }
  for (const cls of Object.keys(mixture)) {
    if (!ACTOR_CLASSES[cls]) throw new Error(`unknown actor class: ${cls}`);
  }
  return { name: 'custom', ratios: mixture };
}

// Per-actor bot parameters, drawn per actor (no fleet constants even for
// bots - a bot class with one exact cadence is a caricature, and defenses
// tuned against caricatures fail against the real distribution).
export function sampleBotParams(rng, actorClass) {
  switch (actorClass) {
    case 'good_bot_crawler':
      return {
        delaySecMedian: rng.lognormal(2.2, 0.35, 0.4, 12),
        maxPages: rng.int(8, 60),
        respectsRobots: true,
        userAgent: 'Mozilla/5.0 (compatible; HumanTrafficSimCrawler/0.2; +https://example.invalid/bot)',
      };
    case 'good_bot_monitor':
      return {
        intervalSec: rng.pick([30, 60, 60, 120, 300]),
        jitterSec: rng.range(0, 2),
        maxPages: rng.int(3, 12),
        userAgent: 'HumanTrafficSimMonitor/0.1',
      };
    case 'good_bot_api':
      return {
        delaySecMedian: rng.lognormal(0.8, 0.3, 0.1, 5),
        maxPages: rng.int(10, 80),
        userAgent: 'HumanTrafficSimApiClient/0.1',
      };
    case 'naive_scraper':
      return {
        delaySecMedian: rng.lognormal(0.12, 0.25, 0.01, 1.5),
        enumeration: 'sequential',
        maxPages: rng.int(40, 400),
        userAgent: rng.pick(['python-requests/2.32', 'curl/8.7', 'Go-http-client/2.0', 'axios/1.7']),
      };
    case 'headless_scraper':
      return {
        delaySecMedian: rng.lognormal(0.35, 0.3, 0.05, 2.5),
        enumeration: rng.pick(['sequential', 'shuffled']),
        maxPages: rng.int(30, 300),
        teleportClicks: true,
      };
    case 'adaptive_bot':
      return {
        delaySecMedian: rng.lognormal(4.5, 0.55, 0.8, 30),
        enumeration: 'shuffled',
        maxPages: rng.int(25, 220),
        identityRotationEvery: rng.int(15, 60),
        mousePaths: true,
      };
    case 'herd_bot':
      return {
        delaySecMedian: rng.lognormal(0.9, 0.4, 0.1, 6),
        enumeration: 'partitioned',
        maxPages: rng.int(30, 260),
        syncWindowSec: rng.range(2, 45),
      };
    case 'form_abuse_bot':
      return {
        delaySecMedian: rng.lognormal(0.5, 0.45, 0.05, 4),
        maxPages: rng.int(6, 60),
        targetForm: rng.pick(['login', 'search', 'cart']),
      };
    case 'ai_agent':
      return {
        thinkSecMedian: rng.lognormal(6, 0.6, 1, 40),
        maxPages: rng.int(4, 25),
        loopChance: rng.range(0.02, 0.14),
      };
    default:
      return {};
  }
}
