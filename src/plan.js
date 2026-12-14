// Plan generation: population + per-actor session plans.
// Byte-identical per seed: no wall-clock, no Math.random, stable key order
// by construction. Detail levels: summary (default, scales to 10K) keeps
// per-click/per-typing aggregates; full adds mouse points and keystroke
// events for smaller runs and distribution work.

import { Rng } from './rng.js';
import { generatePopulation, normalizeConfig } from './population.js';
import { generateSession } from './behavior.js';
import { resolveSiteArchetype } from './presets.js';

export const VERSION = '0.3.0';

export function generatePlan(configInput = {}) {
  const config = normalizeConfig(configInput);
  const { counts, actors } = generatePopulation(config);
  const root = new Rng(config.seed);
  const sessions = actors.map((actor) => {
    const session = generateSession(root.fork(`session-${actor.index}`), actor, config.detail, resolveSiteArchetype(config.siteType));
    if (config.detail === 'full') return { ...actor, session };
    // Summary detail keeps the audit-relevant persona fields and drops the
    // full trait vector, so a 10K plan stays a file people can actually
    // move around. Full detail retains everything.
    const { traits, ...personaRest } = actor.persona;
    return { ...actor, persona: personaRest, session };
  });
  return {
    meta: {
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
    },
    sessions,
  };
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
export function compactPlan(plan) {
  return {
    meta: { ...plan.meta, detail: 'compact', compactNote: 'Transport form. Motor/typing distribution scoring needs summary or full detail.' },
    sessions: plan.sessions.map((s) => ({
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
    })),
  };
}
