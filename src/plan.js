// Plan generation: population + per-actor session plans.
// Byte-identical per seed: no wall-clock, no Math.random, stable key order
// by construction. Detail levels: summary (default) keeps per-click and
// per-typing aggregates; full adds mouse points and keystroke events for
// smaller runs and distribution work.
//
// Scale (v0.7): generatePlan() is the in-memory form, capped at 100,000
// sessions. streamPlanSessions() / writePlanJson() generate and serialize
// chunk by chunk up to the 1,000,000 ceiling with flat memory: the only
// O(sessions) state is compact typed arrays (class codes + NAT assignment,
// about 15 bytes per session). Streamed JSON is byte-identical to
// JSON.stringify(generatePlan(config)) at any size where both run - chunk
// boundaries never touch the RNG, because every session forks by index.

import { Rng } from './rng.js';
import { generatePopulation, preparePopulation, normalizeConfig } from './population.js';
import { generateSession } from './behavior.js';
import { resolveSiteArchetype } from './presets.js';

export const VERSION = '0.7.0';
export const DEFAULT_CHUNK_SIZE = 1000;

export function planMeta(config, counts) {
  return {
    tool: 'human-traffic-sim',
    version: VERSION,
    kind: 'plan',
    seed: config.seed,
    sessions: config.sessions,
    preset: config.preset,
    region: config.preset,
    mixture: config.mixtureName,
    detail: config.detail,
    siteType: config.siteType,
    counts,
    honesty: 'Synthetic traffic for testing sites you own. Deep fingerprint surfaces are host truth, not claimed. Sim passing is a cheap filter before real shadow traffic, not proof of 0% real-user impact.',
  };
}

function buildSession(config, root, archetype, actor) {
  const session = generateSession(root.fork(`session-${actor.index}`), actor, config.detail, archetype);
  if (config.detail === 'full') return { ...actor, session };
  // Summary detail keeps the audit-relevant persona fields and drops the
  // full trait vector, so a plan stays a file people can actually move
  // around. Full detail retains everything.
  const { traits, ...personaRest } = actor.persona;
  return { ...actor, persona: personaRest, session };
}

export function generatePlan(configInput = {}) {
  const config = normalizeConfig(configInput);
  const { counts, actors } = generatePopulation(config);
  const root = new Rng(config.seed);
  const archetype = resolveSiteArchetype(config.siteType);
  const sessions = actors.map((actor) => buildSession(config, root, archetype, actor));
  return { meta: planMeta(config, counts), sessions };
}

export function planToJson(plan) {
  return JSON.stringify(plan);
}

// Compact transport form (v0.3): a 10K summary plan is about 60 MB raw
// JSON, 7.4 MB gzipped. Compact keeps what a runner/scorer-lite needs
// (actor label, device, UA, page types, dwell, scroll depth, typing
// summary, click counts by input) and drops per-click motor detail,
// persona digital vector and identity detail. It is a transport form,
// not a scoring form: motor/typing distribution checks need summary or
// full detail. Measured sizes are in docs/CALIBRATION.md.
export function compactSession(s) {
  return {
    index: s.index,
    actorClass: s.actorClass,
    groundTruth: s.groundTruth,
    startOffsetSec: s.startOffsetSec,
    deviceClass: s.identity?.deviceClass,
    userAgent: s.declaredUserAgent || s.identity?.userAgent,
    stratum: s.persona?.stratum,
    session: {
      intent: s.session.intent,
      pageCount: s.session.pageCount,
      recordsViewed: s.session.recordsViewed,
      durationSec: s.session.durationSec,
      engagedSec: s.session.engagedSec,
      wallClockSec: s.session.wallClockSec,
      idleSec: s.session.idleSec,
      pages: s.session.pages.map((p) => ({
        type: p.type,
        path: p.path,
        dwellSec: p.dwellSec,
        idleSec: p.idleSec,
        scrollDepth: p.scroll?.depthFraction ?? 0,
        clicks: (p.clicks || []).length,
        clickInputs: (p.clicks || []).map((c) => c.input),
        typing: p.typing ? {
          text: p.typing.text, keystrokes: p.typing.keystrokes,
          backspaces: p.typing.backspaces, meanIkiMs: p.typing.meanIkiMs,
        } : null,
      })),
    },
  };
}

export function compactMeta(meta) {
  return { ...meta, detail: 'compact', compactNote: 'Transport form. Motor/typing distribution scoring needs summary or full detail.' };
}

export function compactPlan(plan) {
  return {
    meta: compactMeta(plan.meta),
    sessions: plan.sessions.map(compactSession),
  };
}

// Streaming session generator: yields arrays of at most chunkSize session
// objects, in index order, identical to generatePlan(config).sessions.
// With { compact: true } each session is the compact transport form.
export function* streamPlanSessions(configInput = {}, { chunkSize = DEFAULT_CHUNK_SIZE, compact = false } = {}) {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new Error(`chunkSize must be a positive integer, got ${chunkSize}`);
  }
  const prepared = preparePopulation(configInput);
  const { config } = prepared;
  const root = new Rng(config.seed);
  const archetype = resolveSiteArchetype(config.siteType);
  let chunk = [];
  for (let index = 0; index < config.sessions; index++) {
    const session = buildSession(config, root, archetype, prepared.actorAt(index));
    chunk.push(compact ? compactSession(session) : session);
    if (chunk.length === chunkSize) {
      yield chunk;
      chunk = [];
    }
  }
  if (chunk.length) yield chunk;
}

// Meta for a streamed plan without generating any session.
export function streamPlanMeta(configInput = {}, { compact = false } = {}) {
  const prepared = preparePopulation(configInput);
  const meta = planMeta(prepared.config, prepared.counts);
  return compact ? compactMeta(meta) : meta;
}

function writeChunk(writable, text) {
  return new Promise((resolve, reject) => {
    const onError = (err) => { cleanup(); reject(err); };
    const onDrain = () => { cleanup(); resolve(); };
    const cleanup = () => {
      writable.off?.('error', onError);
      writable.off?.('drain', onDrain);
    };
    writable.once?.('error', onError);
    if (writable.write(text)) {
      cleanup();
      resolve();
    } else {
      writable.once('drain', onDrain);
    }
  });
}

// Stream a full plan JSON document to a writable (file, gzip transform,
// socket, counting sink). Never builds the whole document string, so the
// V8 string-length ceiling and the in-memory session graph both stop
// mattering. Output bytes equal JSON.stringify(generatePlan(config))
// (or the compact form with { compact: true }). The writable is NOT
// ended here; the caller owns its lifecycle. Returns byte/session counts.
export async function writePlanJson(configInput, writable, { chunkSize = DEFAULT_CHUNK_SIZE, compact = false, onChunk = null } = {}) {
  const prepared = preparePopulation(configInput);
  const { config } = prepared;
  const root = new Rng(config.seed);
  const archetype = resolveSiteArchetype(config.siteType);
  const meta = planMeta(config, prepared.counts);
  const outMeta = compact ? compactMeta(meta) : meta;
  let bytes = 0;
  const emit = async (text) => {
    bytes += Buffer.byteLength(text);
    await writeChunk(writable, text);
  };
  await emit(`{"meta":${JSON.stringify(outMeta)},"sessions":[`);
  let written = 0;
  for (let start = 0; start < config.sessions; start += chunkSize) {
    const end = Math.min(config.sessions, start + chunkSize);
    const parts = [];
    for (let index = start; index < end; index++) {
      const session = buildSession(config, root, archetype, prepared.actorAt(index));
      parts.push(JSON.stringify(compact ? compactSession(session) : session));
    }
    await emit((written ? ',' : '') + parts.join(','));
    written = end;
    if (onChunk) onChunk(written, config.sessions);
  }
  await emit(']}');
  return { meta: outMeta, sessions: written, bytes };
}
