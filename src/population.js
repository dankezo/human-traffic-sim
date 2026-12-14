// Population generation: mixture allocation, per-actor persona/identity,
// NAT assignment, circadian arrivals. Deterministic per seed; session i is
// forked by index so sharding/resume reproduce exactly.

import { Rng } from './rng.js';
import { samplePersona, PRESETS } from './persona.js';
import { sampleIdentity, assignNetworks, sampleStartOffsetSec } from './identity.js';
import { ACTOR_CLASSES, allocateMixture, resolveMixture, sampleBotParams } from './actors.js';
import { resolveRegion, resolveSiteArchetype } from './presets.js';

export function normalizeConfig(config = {}) {
  const sessions = config.sessions ?? 100;
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 100000) {
    throw new Error(`sessions must be an integer in [1, 100000], got ${sessions}`);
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

export function generatePopulation(configInput = {}) {
  const config = normalizeConfig(configInput);
  const root = new Rng(config.seed);
  const counts = allocateMixture(config.sessions, config.mixture);

  // Build the class list, then interleave deterministically so actor class
  // does not correlate with session index (a class-ordered plan would leak
  // ground truth through ordering alone).
  const classList = [];
  for (const [cls, count] of Object.entries(counts)) {
    for (let i = 0; i < count; i++) classList.push(cls);
  }
  const shuffleRng = root.fork('mixture-order');
  for (let i = classList.length - 1; i > 0; i--) {
    const j = Math.floor(shuffleRng.float() * (i + 1));
    [classList[i], classList[j]] = [classList[j], classList[i]];
  }

  const preset = PRESETS[config.preset];
  const actors = classList.map((actorClass, index) => {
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
      botParams: isHuman ? null : sampleBotParams(rng.fork('bot'), actorClass),
      declaredUserAgent: null,
      startOffsetSec,
      network: null,
    };
  });

  for (const actor of actors) {
    actor.declaredUserAgent = actor.botParams?.userAgent || actor.identity.userAgent;
  }
  assignNetworks(root.fork('nat'), actors);
  return { config, counts, actors };
}
