import { ACTOR_CLASSES, MIXTURE_PRESETS } from './actors.js';

// Measurement-source importers (v0.2).
//
// Public tools measure other sites only in aggregate: form factor, Core
// Web Vitals, device/browser shares, category engagement. Raw mouse,
// scroll and keystroke traces of another site are visible only to that
// site's owner through their own analytics. These importers therefore
// fit aggregate statistics, never per-user traces. See
// docs/MEASUREMENT-SOURCES.md for the full source map and terms.

const METRIC_ALIASES = {
  sessions: ['sessions', 'visits', 'session_count'],
  pagesPerSession: ['pagespersession', 'pages_per_session', 'pageviews_per_session', 'views_per_session', 'screenpageviews_per_session'],
  sessionDurationSec: ['sessiondurationsec', 'avg_session_duration', 'average_session_duration', 'session_duration', 'avg_engagement_time', 'engaged_time'],
  bounceRate: ['bouncerate', 'bounce_rate'],
  singlePageShare: ['singlepageshare', 'single_page_share', 'single_page_sessions_share'],
  scrollDepth: ['scrolldepth', 'scroll_depth', 'avg_scroll_depth', 'scroll_rate'],
  conversionRate: ['conversionrate', 'conversion_rate', 'purchase_rate'],
  cartRate: ['cartrate', 'cart_rate', 'add_to_cart_rate'],
  rageClickRate: ['rageclickrate', 'rage_click_rate', 'rage_clicks_per_session'],
  deadClickRate: ['deadclickrate', 'dead_click_rate', 'dead_clicks_per_session'],
  mobileShare: ['mobileshare', 'mobile_share', 'phone_share'],
  desktopShare: ['desktopshare', 'desktop_share'],
  tabletShare: ['tabletshare', 'tablet_share'],
  humanShare: ['humanshare', 'human_share'],
  botShare: ['botshare', 'bot_share', 'automated_share'],
  goodBotShare: ['goodbotshare', 'good_bot_share'],
  badBotShare: ['badbotshare', 'bad_bot_share'],
  aiAgentShare: ['aiagentshare', 'ai_agent_share', 'agent_share'],
  labeledSessions: ['labeledsessions', 'labeled_sessions', 'labeled_count'],
  requestsPerHumanSession: ['requestsperhumansession', 'requests_per_human_session'],
  requestsPerGoodBotSession: ['requestspergoodbotsession', 'requests_per_good_bot_session'],
  requestsPerBadBotSession: ['requestsperbadbotsession', 'requests_per_bad_bot_session'],
  requestsPerAiAgentSession: ['requestsperaiagentsession', 'requests_per_ai_agent_session'],
};

function normalizeKey(key) {
  return key.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

// Accepts two shapes:
//  1. metric,value rows (GA4/Clarity/Hotjar aggregate exports reshaped)
//  2. one header row + one data row with metric names as columns
// Values may be plain numbers, percents ("42%"), or durations ("3:02").
export function parseAggregateCsv(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .filter((l) => !l.startsWith('#'));
  if (!lines.length) throw new Error('empty CSV');
  const split = (line) => line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const raw = {};
  const first = split(lines[0]).map(normalizeKey);
  if (first[0] === 'metric' && first[1] === 'value') {
    for (const line of lines.slice(1)) {
      const [k, v] = split(line);
      if (k) raw[normalizeKey(k)] = v;
    }
  } else if (lines.length >= 2 && first.length > 2) {
    const values = split(lines[1]);
    first.forEach((k, i) => { raw[k] = values[i]; });
  } else {
    for (const line of lines) {
      const [k, v] = split(line);
      if (k && v !== undefined) raw[normalizeKey(k)] = v;
    }
  }
  const metrics = {};
  const unrecognized = [];
  for (const [key, value] of Object.entries(raw)) {
    const canonical = Object.entries(METRIC_ALIASES)
      .find(([, aliases]) => aliases.includes(key))?.[0];
    const parsed = parseValue(value);
    if (canonical && Number.isFinite(parsed)) metrics[canonical] = parsed;
    else unrecognized.push(key);
  }
  if (!Object.keys(metrics).length) {
    throw new Error(`no recognized aggregate metrics in CSV. Recognized: ${Object.keys(METRIC_ALIASES).join(', ')} (aliases documented in docs/MEASUREMENT-SOURCES.md)`);
  }
  return { metrics, unrecognized };
}

function parseValue(value) {
  if (value === undefined || value === null) return NaN;
  const text = String(value).trim();
  const duration = text.match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);
  if (duration) {
    return duration[3] !== undefined
      ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
      : Number(duration[1]) * 60 + Number(duration[2]);
  }
  const percent = text.endsWith('%');
  const num = Number(text.replace('%', '').replace(/,/g, ''));
  if (!Number.isFinite(num)) return NaN;
  return percent ? num / 100 : num;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Fit sim knobs to aggregate metrics. Returns suggested overrides plus
// the reasoning per knob. Bounded so a noisy export cannot produce a
// caricature population.
export function fitToAggregates(metrics, current = {}) {
  const sim = {
    pagesPerSession: current.pagesPerSession ?? 4.6,
    sessionDurationSec: current.sessionDurationSec ?? 182,
    scrollDepth: current.scrollDepth ?? 0.47,
    singlePageShare: current.singlePageShare ?? 0.32,
  };
  const fit = { adjustments: {}, reasoning: [] };
  if (metrics.pagesPerSession) {
    const scale = clamp(metrics.pagesPerSession / sim.pagesPerSession, 0.4, 2.5);
    fit.adjustments.pageBudgetMultScale = round3(scale);
    fit.reasoning.push(`pages/session ${metrics.pagesPerSession} vs sim ${sim.pagesPerSession}: scale page budget x${round3(scale)}`);
  }
  const single = metrics.singlePageShare ?? metrics.bounceRate;
  if (single !== undefined) {
    fit.adjustments.bounceShare = round3(clamp(single, 0.02, 0.85));
    fit.reasoning.push(`single-page/bounce share ${single}: set bounceShare ${fit.adjustments.bounceShare} (note: GA4 bounce = not engaged, not exactly single-page)`);
  }
  if (metrics.sessionDurationSec) {
    const scale = clamp(metrics.sessionDurationSec / sim.sessionDurationSec, 0.4, 2.5);
    fit.adjustments.dwellMultScale = round3(scale);
    fit.reasoning.push(`session duration ${metrics.sessionDurationSec}s vs sim ${sim.sessionDurationSec}s: scale dwell x${round3(scale)}`);
  }
  if (metrics.scrollDepth !== undefined) {
    fit.adjustments.scrollDepthAdd = round3(clamp(metrics.scrollDepth - sim.scrollDepth, -0.3, 0.3));
    fit.reasoning.push(`scroll depth ${metrics.scrollDepth} vs sim ${sim.scrollDepth}: scrollDepthAdd ${fit.adjustments.scrollDepthAdd}`);
  }
  if (metrics.mobileShare !== undefined || metrics.desktopShare !== undefined) {
    const phone = metrics.mobileShare ?? 0.6;
    const desktop = metrics.desktopShare ?? Math.max(0.05, 1 - phone - (metrics.tabletShare ?? 0.02));
    const tablet = metrics.tabletShare ?? Math.max(0.005, 1 - phone - desktop);
    const sum = phone + desktop + tablet;
    fit.adjustments.deviceBase = {
      phone: round3(phone / sum), desktop: round3(desktop / sum), tablet: round3(tablet / sum),
    };
    fit.reasoning.push(`device shares: deviceBase ${JSON.stringify(fit.adjustments.deviceBase)}`);
  }
  if (metrics.humanShare !== undefined || metrics.botShare !== undefined
    || metrics.goodBotShare !== undefined || metrics.badBotShare !== undefined
    || metrics.aiAgentShare !== undefined) {
    const human = metrics.humanShare ?? (metrics.botShare !== undefined ? 1 - metrics.botShare : undefined);
    if (human !== undefined) {
      fit.adjustments.humanShare = round3(clamp(human, 0.05, 1));
      fit.reasoning.push(`human share ${fit.adjustments.humanShare}: scale mixture human ratio to this, keep bot-class proportions`);
    }
    // Kind-level labeled shares (own-site logs + defense labels) fit a
    // full mixture, not just the human ratio. Denominator is stated,
    // never assumed: request shares convert to session shares only
    // when requests-per-session per kind is supplied.
    const kindShares = {
      human, good_bot: metrics.goodBotShare,
      bad_bot: metrics.badBotShare, agent: metrics.aiAgentShare,
    };
    if (Object.values(kindShares).some((v) => v !== undefined)) {
      const requestsPerSession = {
        human: metrics.requestsPerHumanSession,
        good_bot: metrics.requestsPerGoodBotSession,
        bad_bot: metrics.requestsPerBadBotSession,
        agent: metrics.requestsPerAiAgentSession,
      };
      fit.adjustments.mixture = fitMixtureToLabeledShares(kindShares, {
        labeledCount: metrics.labeledSessions ?? metrics.sessions,
        requestsPerSession: Object.values(requestsPerSession).some((v) => v !== undefined)
          ? requestsPerSession : undefined,
        denominator: Object.values(requestsPerSession).some((v) => v !== undefined)
          ? 'requests' : 'sessions',
      });
      fit.reasoning.push(`labeled kind shares -> mixture ratios ${JSON.stringify(fit.adjustments.mixture.ratios)} (${fit.adjustments.mixture.evidence})`);
    }
  }
  if (metrics.rageClickRate !== undefined || metrics.deadClickRate !== undefined) {
    fit.reasoning.push('rage/dead click rates recorded as frustration cross-check; sim models misclick recovery, not site-specific broken elements, so no knob is fit to them');
    fit.adjustments.frustrationCrossCheck = {
      rageClickRate: metrics.rageClickRate ?? null,
      deadClickRate: metrics.deadClickRate ?? null,
    };
  }
  return fit;
}

function round3(v) { return Math.round(v * 1000) / 1000; }

// --- Mixture priors: from vendor range to own-site measurement -------
//
// No open labeled production bot-share dataset exists (vendor reports
// define the denominator differently: Imperva network traffic vs
// DataDome post-CDN customer requests vs Cloudflare HTML requests).
// The honest evidence upgrade is therefore not a better public prior
// but a self-measurement path: label sessions on a site you own (your
// defense's verdicts, honeypot/known-bot lists, manual audit sample),
// export kind shares, and fit the mixture to them here.
//
// Three denominator traps are handled explicitly, because each one
// silently corrupts a false-positive number:
//  1. Request share is not session share. Bots that crawl deep emit
//     many requests per session, so request-weighted human share
//     understates session human share. Conversion needs
//     requests-per-session per kind; without it the fit refuses to
//     pretend and labels the result request-weighted.
//  2. Small labeled samples are noisy. Kind shares get Dirichlet
//     shrinkage toward the realistic-web prior with a stated prior
//     strength (equivalent labeled sessions), plus binomial standard
//     errors, so 200 labeled sessions cannot swing the mixture like
//     200,000 can.
//  3. Within-kind class splits (crawler vs monitor vs API client...)
//     are not measured by kind shares; they stay at the base preset
//     proportions and are labeled as prior, not measurement.
export const MIXTURE_KINDS = ['human', 'good_bot', 'bad_bot', 'agent'];

export function kindSharesOf(ratios) {
  const out = Object.fromEntries(MIXTURE_KINDS.map((k) => [k, 0]));
  let sum = 0;
  for (const [cls, r] of Object.entries(ratios)) {
    const kind = ACTOR_CLASSES[cls]?.kind;
    if (!kind) throw new Error(`unknown actor class: ${cls}`);
    out[kind] += r; sum += r;
  }
  if (sum <= 0) throw new Error('mixture ratios must sum to a positive value');
  for (const k of MIXTURE_KINDS) out[k] = round4(out[k] / sum);
  return out;
}

function round4(v) { return Math.round(v * 10000) / 10000; }

export function fitMixtureToLabeledShares(kindShares, options = {}) {
  const {
    basePreset = 'realistic-web',
    labeledCount = null,
    priorStrength = 200,
    denominator = 'sessions',
    requestsPerSession = null,
  } = options;
  const base = MIXTURE_PRESETS[basePreset];
  if (!base) throw new Error(`unknown base preset: ${basePreset}. Valid: ${Object.keys(MIXTURE_PRESETS).join(', ')}`);
  if (!['sessions', 'requests', 'pageviews'].includes(denominator)) {
    throw new Error(`denominator must be sessions|requests|pageviews, got ${denominator}`);
  }
  const prior = kindSharesOf(base);
  const warnings = [];
  // Missing kinds inherit the prior share, then everything renormalizes;
  // a partial export (human share only) must not zero the other kinds.
  const measured = {};
  let measuredSum = 0;
  for (const k of MIXTURE_KINDS) {
    const v = kindShares[k];
    if (v === undefined || v === null) { measured[k] = null; continue; }
    if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error(`kind share ${k}=${v} outside [0,1]`);
    measured[k] = v; measuredSum += v;
  }
  if (!Object.values(measured).some((v) => v !== null)) {
    throw new Error('no kind shares supplied: pass at least one of human/good_bot/bad_bot/agent');
  }
  const missing = MIXTURE_KINDS.filter((k) => measured[k] === null);
  if (missing.length) {
    const priorMissing = missing.reduce((s, k) => s + prior[k], 0);
    const rest = Math.max(0, 1 - measuredSum);
    for (const k of missing) measured[k] = priorMissing > 0 ? rest * (prior[k] / priorMissing) : rest / missing.length;
    warnings.push(`kinds not measured (${missing.join(', ')}) filled from ${basePreset} prior proportions, scaled to the unmeasured remainder`);
  }
  const total = MIXTURE_KINDS.reduce((s, k) => s + measured[k], 0);
  if (total < 0.9 || total > 1.1) {
    throw new Error(`kind shares sum to ${round4(total)}, expected about 1 (pass shares, not percents or counts)`);
  }
  for (const k of MIXTURE_KINDS) measured[k] /= total;

  // Denominator conversion: sessionShare_k proportional to
  // requestShare_k / requestsPerSession_k.
  let sessionShares = { ...measured };
  let converted = false;
  if (denominator !== 'sessions') {
    if (requestsPerSession && MIXTURE_KINDS.every((k) => requestsPerSession[k] > 0)) {
      const raw = Object.fromEntries(MIXTURE_KINDS.map((k) => [k, measured[k] / requestsPerSession[k]]));
      const s = MIXTURE_KINDS.reduce((a, k) => a + raw[k], 0);
      sessionShares = Object.fromEntries(MIXTURE_KINDS.map((k) => [k, raw[k] / s]));
      converted = true;
    } else {
      warnings.push(`${denominator}-weighted shares used as session shares without requests-per-session conversion: deep-crawling kinds are overweighted; supply requestsPerSession per kind to convert`);
    }
  }

  // Dirichlet shrinkage toward the prior. Without a labeled count the
  // measurement is taken at face value but flagged unweighted.
  let posterior = { ...sessionShares };
  let priorWeight = 0;
  const standardErrors = {};
  if (labeledCount && labeledCount > 0) {
    priorWeight = priorStrength / (priorStrength + labeledCount);
    for (const k of MIXTURE_KINDS) {
      posterior[k] = (sessionShares[k] * labeledCount + prior[k] * priorStrength)
        / (labeledCount + priorStrength);
      // SE of the measured share in its own denominator; after a
      // request->session conversion it is a lower bound, not exact.
      standardErrors[k] = round4(Math.sqrt(measured[k] * (1 - measured[k]) / labeledCount));
    }
  } else {
    warnings.push('no labeledCount supplied: shares taken at face value, no shrinkage or standard errors; pass the number of labeled sessions');
    for (const k of MIXTURE_KINDS) standardErrors[k] = null;
  }

  // Within-kind class splits stay at base-preset proportions (prior).
  const ratios = {};
  for (const kind of MIXTURE_KINDS) {
    const classes = Object.keys(base).filter((cls) => ACTOR_CLASSES[cls].kind === kind);
    const baseKindTotal = classes.reduce((s, cls) => s + base[cls], 0);
    for (const cls of classes) {
      ratios[cls] = round4(posterior[kind] * (baseKindTotal > 0 ? base[cls] / baseKindTotal : 1 / classes.length));
    }
    if (!classes.length && posterior[kind] > 0) {
      warnings.push(`base preset ${basePreset} has no ${kind} class; its ${round4(posterior[kind])} share is dropped from ratios`);
    }
  }
  const ratioSum = Object.values(ratios).reduce((a, b) => a + b, 0);
  for (const cls of Object.keys(ratios)) ratios[cls] = round4(ratios[cls] / ratioSum);

  return {
    ratios,
    kindShares: Object.fromEntries(MIXTURE_KINDS.map((k) => [k, round4(posterior[k])])),
    measuredKindShares: Object.fromEntries(MIXTURE_KINDS.map((k) => [k, round4(measured[k])])),
    priorKindShares: prior,
    denominator, convertedToSessions: converted,
    labeledCount: labeledCount ?? null,
    priorStrength, priorWeight: round4(priorWeight),
    standardErrors, warnings,
    evidence: labeledCount
      ? `own-site labeled ${denominator} (n=${labeledCount}), Dirichlet-shrunk toward ${basePreset} prior (strength ${priorStrength}); within-kind class splits remain prior`
      : `labeled ${denominator} shares at face value (no count); within-kind class splits remain ${basePreset} prior`,
  };
}

// Chrome UX Report: free API key required (Google Cloud). Without a key
// we fail gracefully with instructions instead of crashing or faking.
export function parseCrUXResponse(json) {
  const record = json?.record;
  if (!record?.metrics) throw new Error('unexpected CrUX response shape: missing record.metrics');
  const out = { origin: record.key?.origin ?? null, formFactor: record.key?.formFactor ?? null, metrics: {} };
  for (const [name, metric] of Object.entries(record.metrics)) {
    out.metrics[name] = {
      p75: metric.percentiles?.p75 ?? null,
      histogram: (metric.histogram || []).map((bin) => ({
        start: bin.start, end: bin.end ?? null, density: bin.density,
      })),
    };
  }
  return out;
}

export async function fetchCrUX(origin, apiKey, formFactor = 'PHONE') {
  if (!apiKey) {
    throw new Error('CrUX API needs a free Google Cloud API key: create one at console.cloud.google.com (enable Chrome UX Report API), then pass --crux-key or set CRUX_API_KEY. No key, no data - this tool does not fake it. BigQuery public dataset chrome-ux-report is the bulk alternative (CC BY 4.0).');
  }
  const res = await fetch(`https://chromeuxreport.googleapis.com/v1/records:queryRecord?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ origin, formFactor }),
  });
  if (!res.ok) throw new Error(`CrUX API HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return parseCrUXResponse(await res.json());
}

// StatCounter snapshot (CC BY-SA 3.0, separate data file). Works offline,
// no key. Refresh by replacing data/statcounter-snapshot.json from
// gs.statcounter.com with attribution.
export function deviceFitFromSnapshot(snapshot) {
  const d = snapshot.devicePageViewShareGlobal;
  return {
    deviceBase: { phone: d.phone, desktop: d.desktop, tablet: d.tablet },
    browserShare: snapshot.browserPageViewShareGlobal,
    license: snapshot.license,
    attribution: snapshot.attribution,
  };
}
