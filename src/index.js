export { Rng } from './rng.js';
export { generatePlan, compactPlan, VERSION } from './plan.js';
export { generatePopulation, normalizeConfig } from './population.js';
export { samplePersona, PRESETS, TRAIT_NAMES } from './persona.js';
export { sampleIdentity, validateIdentity } from './identity.js';
export { ACTOR_CLASSES, MIXTURE_PRESETS, allocateMixture } from './actors.js';
export { generateSession, generateMouseMove, generateTyping, generateScroll, MOTOR_PARAMS, TOUCH_PARAMS, generateTouchTap, generateTouchSwipe } from './behavior.js';
export { createTwin } from './twin.js';
export { runHttp, runBrowser, assertTargetAllowed, RateCap } from './runner.js';
export {
  scorePlan, sessionFeatures, defenseScore, realismFlags,
  makeNegativeControls, scoreNegativeControls, mutationCheck, compareToTraceEvents,
} from './scorer.js';
export { SITE_ARCHETYPES, resolveSiteArchetype, resolveRegion } from './presets.js';
export { computeTrust, LAYER_WEIGHTS, EVIDENCE_MULTIPLIER } from './trust.js';
export { parseAggregateCsv, fitToAggregates, parseCrUXResponse, fetchCrUX, deviceFitFromSnapshot, fitMixtureToLabeledShares, kindSharesOf, MIXTURE_KINDS } from './importers.js';
