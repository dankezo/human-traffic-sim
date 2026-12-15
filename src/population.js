// Population generation: mixture allocation, per-actor persona/identity,
// NAT assignment, circadian arrivals. Deterministic per seed; session i is
// forked by index so sharding/resume reproduce exactly.
//
// Scale (v0.7): the validated ceiling is 1,000,000 sessions. The in-memory
// generatePopulation() keeps the historical 100,000 cap because it returns
// the whole actor object graph; above that, preparePopulation() + actorAt()
// materialize one actor at a time from compact typed arrays (class codes +
// network assignment), which is what the streaming plan writer uses. Both
// paths produce identical actors for the same config - the RNG forks are
// per index, and the class shuffle / NAT assignment consume the same draws
// in the same order either way (pinned by test/streaming.test.js).

import { Rng } from './rng.js';
import { samplePersona, PRESETS } from './persona.js';
import { sampleIdentity, assignNetworksCompact, networkAt, sampleStartOffsetSec } from './identity.js';
import { ACTOR_CLASSES, allocateMixture, resolveMixture, sampleBotParams } from './actors.js';
import { resolveRegion, resolveSiteArchetype } from './presets.js';

export const MAX_SESSIONS = 1000000;
export const IN_MEMORY_MAX_SESSIONS = 100000;

export function normalizeConfig(config = {}) {
  const sessions = config.sessions ?? 100;
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > MAX_SESSIONS) {
    throw new Error(`sessions must be an integer in [1, ${MAX_SESSIONS}], got ${sessions}`);
  }
  const preset = resolveRegion(config.region ?? config.preset ?? 'global', Object.keys(PRESETS));
  const mixture = resolveMixture(config.mixture);
  return {
    seed: config.seed ?? 42,
    sessions,
    preset,
    mixtureName: mixture.name,
    mixture: mixture.ratios,
    detail: config.detail ?? 'summary',
    siteType: resolveSiteArchetype(config.site ?? config.siteType ?? 'commerce').name,
  };
}

// Class assignment as compact codes: exact mixture counts, then the same
// Fisher-Yates shuffle draws the original string-array version consumed,
// so actor class does not correlate with session index and the permutation
// is identical.
function classCodes(config, counts, root) {
  const classNames = Object.keys(counts);
  const codes = new Uint8Array(config.sessions);
  let offset = 0;
  classNames.forEach((cls, code) => {
    codes.fill(code, offset, offset + counts[cls]);
    offset += counts[cls];
  });
  const shuffleRng = root.fork('mixture-order');
  for (let i = codes.length - 1; i > 0; i--) {
    const j = Math.floor(shuffleRng.float() * (i + 1));
    const tmp = codes[i];
    codes[i] = codes[j];
    codes[j] = tmp;
  }
  return { classNames, codes };
}

function buildActor(config, root, preset, actorClass, index, network) {
  const rng = root.fork(`actor-${index}`);
  const persona = samplePersona(rng.fork('persona'), config.preset);
  const identity = sampleIdentity(rng.fork('identity'), persona);
  const isHuman = actorClass === 'human';
  // Bots also carry a persona-shaped identity shell (device segment), but
  // their behavior parameters come from the bot model, and the trace label
  // says exactly what they are.
  const startOffsetSec = isHuman || actorClass === 'ai_agent'
    ? sampleStartOffsetSec(rng.fork('arrival'), preset.peakHour, persona.digital.chronotypePhaseH)
    : Math.floor(rng.fork('arrival').range(0, 86400));
  const botParams = isHuman ? null : sampleBotParams(rng.fork('bot'), actorClass);
  return {
    index,
    actorClass,
    actorKind: ACTOR_CLASSES[actorClass].kind,
    groundTruth: actorClass,
    persona: isHuman || actorClass === 'ai_agent' || actorClass === 'adaptive_bot' ? persona : {
      preset: persona.preset,
      demographics: persona.demographics,
      stratum: 'bot_shell',
      digital: { deviceClass: persona.digital.deviceClass, connection: persona.digital.connection },
    },
    identity,
    botParams,
    declaredUserAgent: botParams?.userAgent || identity.userAgent,
    startOffsetSec,
    network,
  };
}

// Streaming population handle: O(sessions) compact state (about 15 bytes
// per session), actors built on demand. actorAt(i) is pure - calling it
// twice returns equal actors, in any order.
export function preparePopulation(configInput = {}) {
  const config = normalizeConfig(configInput);
  const root = new Rng(config.seed);
  const counts = allocateMixture(config.sessions, config.mixture);
  const { classNames, codes } = classCodes(config, counts, root);
  const networks = assignNetworksCompact(root.fork('nat'), config.sessions);
  const preset = PRESETS[config.preset];
  return {
    config,
    counts,
    actorAt(index) {
      if (!Number.isInteger(index) || index < 0 || index >= config.sessions) {
        throw new Error(`actor index out of range: ${index}`);
      }
      return buildActor(config, root, preset, classNames[codes[index]], index, networkAt(networks, index));
    },
  };
}

export function generatePopulation(configInput = {}) {
  const config = normalizeConfig(configInput);
  if (config.sessions > IN_MEMORY_MAX_SESSIONS) {
    throw new Error(
      `generatePopulation holds every actor in memory and is capped at ${IN_MEMORY_MAX_SESSIONS} sessions; `
      + `use preparePopulation()/streamPlanSessions() for ${config.sessions} (ceiling ${MAX_SESSIONS})`,
    );
  }
  const prepared = preparePopulation(config);
  const actors = Array.from({ length: config.sessions }, (_, index) => prepared.actorAt(index));
  return { config, counts: prepared.counts, actors };
}
