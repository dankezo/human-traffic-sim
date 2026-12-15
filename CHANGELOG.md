# Changelog

All notable changes. Versions are local until first public release.

## 0.7.0 - 2026-12-15

- Streaming scale: validated ceiling raised from 10,000 (positioning) /
  100,000 (code) to **1,000,000 sessions**. Plan generation, JSON/gzip
  writing and scoring stream chunk by chunk; compact
  typed-array population state (class codes + NAT assignment) replaces
  the per-actor object graph on the streaming path.
- Byte-identical guarantee: streamed output equals the in-memory plan
  byte for byte at any size where both run, and 10,000-session output
  is unchanged from v0.6.0 except the version string (hash-verified).
  The in-memory API keeps its 100,000 cap with a pointer to streaming.
- New API: `streamPlanSessions()`, `writePlanJson()`,
  `preparePopulation()`, `createScoreAccumulator()`, `MAX_SESSIONS`.
  CLI `plan` and `report` stream by default (`--chunk-size` to tune).
- Brand icon: orbit-arcs dot mark (one dot per session, color by actor
  class) in `assets/`, README logo, showcase favicon + og:image,
  1280x640 social preview.
- Measured 1M end-to-end (generate + score + serialize + gzip) on a
  shared 1.5-core VM: 452.5 s, raw JSON 6,796 MB, gzip 901 MB, peak
  heap 1,160 MB (scorer columns grow slowly with N, not flat),
  recall@50 0.8457, human FP 0.
- Tests: 93 pass, 1 skip (8 new streaming tests, incl. network
  assignment equivalence against the pre-v0.7 algorithm).

## 0.6.0 - 2026-12-14

- Composite trust 88.58% (seed 42), five-seed mean 87.92%.
- Persona population measured against UN WPP x Eurostat x World Bank
  official targets (98.3); device identity 98.2 vs StatCounter.
- Joint consistency measured against OPeRA held-out users (85.2),
  replacing the previous tautological 100.
- Touch gestures fit on BrainRun CC0 held-out users (93.3 sub-score).
- Saturation reached for parameter tuning under current public
  evidence; see `docs/SATURATION.md`. No 0.7 bump for overfit gains.
- Showcase page in `showcase/index.html`, examples in `examples/`.

## 0.5.0 - 2026-12-14

- Composite 85.0%. Session shape 90.3 and funnel 98.0 via REES46
  cross-validation against OTTO.
- Motor scored on two academic datasets (AdSERP + SapiMouse).
- Typing correction ecology refit on KLiCKe (CC BY).

## 0.4.0 - 2026-12-14

- Composite 83.0%. Session shape and dwell/scroll pushed per archetype
  with held-out data (Adressa, WebQAmGaze).
- Typing refit on KeyRecs (CC BY 4.0); Aalto demoted to cross-check.

## 0.3.0 - 2026-12-14

- Composite 81.0%. Motor and typing measured against academic
  held-out humans instead of literature checks.

## 0.2.0 - 2026-12-14

- Composite 79.7% with published weights and evidence multipliers.
- Six site archetypes, five region presets, aggregate importers.

## 0.1.0 - 2026-12-14

- First local build: seeded population, human + bot mixture with
  ground-truth labels, scorer with per-class FP/recall/yield.
