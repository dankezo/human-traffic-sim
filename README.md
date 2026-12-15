# human-traffic-sim

<p align="center"><img src="assets/icon.svg" width="160" alt="human-traffic-sim icon: colored dots in orbit arcs, one dot per simulated session, color by actor class"></p>

![version](https://img.shields.io/badge/version-0.7.0-informational)
![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)
![license](https://img.shields.io/badge/license-MIT-blue)
![composite trust](https://img.shields.io/badge/composite%20trust-88.6%25-green)
![dependencies](https://img.shields.io/badge/core%20deps-0-brightgreen)

Synthetic human + bot traffic for testing sites you own, usable
anywhere in the world.

Showcase page (single self-contained HTML, identity sandbox, 6 languages,
English by default): https://dankezo.github.io/human-traffic-sim/showcase/
(source: `showcase/index.html`). Runnable examples: `examples/`.

Generate a seeded population of simulated visitors - human personas
with correlated traits, good bots, scrapers, adaptive harvesters, herd
crews, form-abuse patterns and AI-agent browsers - run them against a
bundled local target twin or your own site, and get a per-class report:
human false positives, good-bot pass rate, bad-bot recall and yield,
and the tradeoff curve as defense thresholds move. Every actor carries
a ground-truth label.

The point is the tradeoff. A defense that wins by blocking everything
fails the human and good-bot columns in the same report.

<p align="center"><img src="assets/tradeoff.svg" width="720" alt="Measured tradeoff, defense-stress mixture: human false positives 0%, bad-bot recall 84.8%, remaining bad-bot yield 32.5%, good bots through 100%"></p>

## Quickstart (under 5 minutes)

Requires Node 20+. Core is zero-dependency. Browser mode uses the
optional `playwright-core` dependency plus a Chromium build.

```bash
node src/cli.js demo     # plan -> bundled twin run -> report -> trust score
npm test                 # behavioural test suite (94 tests, 1 browser skip)
node src/cli.js trust    # composite trust score with per-layer table
```

## Site archetypes and regions

```bash
node src/cli.js plan --sessions 10000 --seed 42 --site commerce --region global --mixture defense-stress --gzip --out out/plan.json.gz
node src/cli.js plan --config config/sites/content.json --out out/content-plan.json
node src/cli.js run --mode browser --sessions 24 --seed 42 --site saas --region us --out out/run.json
node src/cli.js report --sessions 10000 --seed 42 --mixture defense-stress --out out/report.json
node src/cli.js plan --sessions 1000000 --seed 42 --gzip --out out/plan-1m.json.gz  # streaming, flat memory
node src/cli.js report --sessions 1000000 --seed 42 --out out/report-1m.json        # streaming scorer
node src/cli.js twin --port 4173
npm run bench:10k
```

## Scale: 10,000 by default, 1,000,000 streaming

The validated ceiling is **1,000,000 sessions**. Plan generation, JSON
writing (including `--gzip`) and scoring all stream chunk by chunk: session objects are never held whole, and
the only per-session state kept is compact typed arrays (class codes +
NAT assignment, about 15 bytes per session) plus scorer columns that
grow slowly with N - peak heap at 1M was 1,160 MB on the bench VM,
not flat, but far from the old in-memory plan that ran out of heap
before 500K. Streamed
output is byte-identical to the in-memory plan at any size where both
run, because every session forks its RNG by index - chunk boundaries
never change content. The in-memory API (`generatePlan`) keeps its
100,000 cap and points at the streaming API above it:
`streamPlanSessions()`, `writePlanJson()`, `createScoreAccumulator()`.

Measured on a shared 1.5-core VM (slower than a typical laptop),
defense-stress mixture, summary detail, generate + score + serialize +
gzip in one pass (`npm run bench:stream`):

| Sessions | Wall time | Raw JSON | Gzip | Peak heap |
|---|---|---|---|---|
| 100,000 | 47 s | 678 MB | 90 MB | 238 MB |
| 1,000,000 | 452.5 s | 6,796 MB | 901 MB | 1,160 MB |

Honest limits: bigger N mostly tightens confidence intervals and
populates rare classes (form abuse is 1% of defense-stress: 100 samples
at 10K, 10,000 at 1M). It does not make the simulation more human -
composite trust is unchanged by scale, and herd correlation means
effective sample size is smaller than the session count.

Site archetypes: `content` (news/media), `commerce`, `saas`
(dashboard), `search`, `community` (forum), `booking` (travel). Each
has its own intent mix, page flow, bounce share, dwell and scroll
parameters, labeled by source and confidence in `src/presets.js`.
Example configs live in `config/sites/`.

Regions: `global`, `vietnam`, `us`, `eu`, `sea`, each with honest
per-region data limits in `src/persona.js`. Age/sex/education are
internet-user targets from UN WPP 2024 population (CC BY 3.0 IGO)
reweighted by Eurostat age/education internet-use rates and World
Bank penetration, with Nemotron-Personas education marginals
(CC BY 4.0); SEA base is WPP pooled 11 countries because Nemotron
has only Singapore+Vietnam SEA variants.

Mixtures: `human-only`, `realistic-web`, `defense-stress`, `bot-only`,
or a custom `{actorClass: ratio}` object. Bot-share priors sit inside
the vendor-reported range (Imperva human 47% of network traffic vs
DataDome 73% of customer requests - definitions differ, see
`docs/DATA-SOURCES.md`). The v0.1 name `antirea-stress` still works as
a deprecated alias.

## Calibration and trust score

v0.6 is calibrated against real data, not just literature: OTTO
e-commerce sessions (CC BY 4.0, held-out test slice), Contentsquare
2026 industry benchmarks, Chartbeat engaged time, StatCounter device
shares (CC BY-SA snapshot), Nemotron-Personas marginals, UN WPP + Eurostat + World Bank
persona targets, OPeRA real shopping joint structure, vendor
bot-share reports, Aalto 136M keystrokes held-out typists,
SapiMouse + AdSERP held-out mouse users, BrainRun touch gestures
(CC0 held-out users), OPeRA scroll screenfuls, and KLiCKe composition
keystroke logs for typing correction ecology (academic sets,
derived parameters only, raw data not bundled). Full source table with licenses and definition
caveats: `docs/DATA-SOURCES.md`. Before/after numbers, KS distances
and classifier AUC: `docs/CALIBRATION.md`.

Composite trust score: **88.6%** (seed 42, 4000 sessions/site), a
disclosed weighted composite of nine per-layer measured scores with
evidence-tier multipliers (held-out-raw 1.00,
measured-against-academic 0.97, measured-against-official 0.97,
measured-against-market 0.95, literature-checked 0.85, cross-check
0.80, unmeasured 0 with weight retained). The layer
table always prints next to the composite (`node src/cli.js trust`).
Weakest layers: motor (81.2, two-dataset academic held-out:
AdSERP web browsing 85.1 + SapiMouse guided 77.3),
mixture_priors (84.8, TV-derived vendor cross-check) and
joint_consistency (85.2 vs OPeRA held-out users).
Persona_population is 98.3 at measured-against-official tier,
device_identity 98.3 realized mix vs StatCounter, session_shape
91.9 and funnel 97.3 against OTTO/Adressa held-out; touch is a
93.3 sub-score inside motor detail, not folded into the headline. It is not a
probability of being undetectable and not proof of 0% real-user
impact; simulation is a cheap filter before real shadow traffic.

## Measuring other sites, fitting your own

Public tools measure other sites in aggregate: CrUX (form factor, Core
Web Vitals, free API key), Cloudflare Radar, StatCounter, HTTP
Archive, category benchmarks. Raw mouse/scroll/keystroke traces are
visible only to a site's owner. See `docs/MEASUREMENT-SOURCES.md`.

```bash
node src/cli.js fit --crux https://example.com --crux-key $CRUX_API_KEY
node src/cli.js fit --csv my-aggregates.csv --site commerce
node src/cli.js sources
```

The CSV importer accepts GA4 / Clarity / Hotjar-style aggregate exports
(metric,value rows; percents and durations parse) and returns bounded
fit adjustments with reasoning. Aggregates only: suppress small cells,
never export per-user identifiers or fingerprints.

## What is modeled

- Persona: demographics, correlated traits (factor model), digital
  layer, motor/typing/reading parameters drawn per person. No
  fleet-wide constants.
- Identity: coherent device/OS/browser/screen/viewport profiles with
  structural zeros; deep surfaces (canvas/WebGL/fonts/TLS) are host
  truth, disclosed, never faked with JS patches. NAT cohorts labeled.
- Behavior: intent, semi-Markov page flow with back-stack, bounce
  segment, deep-landing entry, Weibull dwell jointly consistent with
  words seen, pause-jump scroll, sigma-lognormal mouse with Fitts
  timing, touch tap, keyboard-only, typing typo/backspace ecology,
  misclick recovery, form abandonment, tab-park idle.
- Bots: declared crawler, uptime monitor, API client, naive scraper,
  headless scraper, adaptive humanlike bot, herd crew, form-abuse
  pattern, AI-agent browser. Labeled, rate-capped, no captcha solving,
  no stealth, no fingerprint spoofing, no credential material.
- Scorer: reference defense tradeoff, realism flags, robotic negative
  controls, mutation checks, optional trace-export comparison.

## Guardrails

Localhost by default. Non-localhost targets require
`--i-own-this-target` and stay rate-capped. Test only sites you own or
are authorized to test.

## FAQ

**Is this a bot tool for attacking sites?** No. It is a labeled test
population for your own site or twin, with rate caps and an ownership
gate. Bot classes exist so defenses can be measured per class.

**How realistic is it?** 88.6% composite with the construction above.
Session shape and funnel are measured against held-out real sessions;
dwell/scroll/device against market aggregates; motor/typing against
held-out academic humans (typing KS log-IKI 0.066, mouse two-dataset KS in docs/CALIBRATION.md;
segment/typist classifier AUC 0.64-0.79/0.73, printed not hidden). Anyone claiming 95-100% for a
pure simulator is marketing.

**Can it prove my defense has 0% false positives on real users?**
No. It is a cheap, repeatable filter before real shadow traffic.

**Why no LLM agents at runtime?** Cost and determinism: 10,000 seeded
sessions generate in about 1 second with byte-identical plans per
seed. LLM-per-action does not scale to that and is not reproducible.

Docs: `docs/DATA-SOURCES.md`, `docs/MEASUREMENT-SOURCES.md`,
`docs/CALIBRATION.md`, `docs/SATURATION.md`, `docs/REFERENCES.md`.

## License and limits

Code is MIT. The StatCounter snapshot file is CC BY-SA 3.0 with
attribution inside it, and stays in its separate share-alike file.
Calibration uses derived parameters and aggregates only; no raw
third-party dataset is bundled. Some calibration sources are
non-commercial or research-only (for example Aalto keystroke
parameters, Adressa aggregates under CC BY-NC-SA, MIND aggregates
under Microsoft Research terms): commercial redistribution of
derived parameters from those sources needs your own legal review
before use. Full per-source license table: `docs/DATA-SOURCES.md`.

Known limits, printed not hidden: composite 88.6% is saturated
under current public evidence (further tuning is overfitting, see
`docs/SATURATION.md`); motor/typing classifiers still separate sim
from held-out humans better than chance (AUC 0.64-0.79); GA4-engaged
share sits above the retail band; no real Windows/Edge measurement
yet. This is a cheap filter before real shadow traffic, not proof
of 0% real-user impact.

## Repository layout

```
src/         core library + CLI (zero-dependency ESM)
config/      example site configs
examples/    runnable zero-dependency examples
showcase/    single-file showcase page (identity sandbox)
docs/        calibration, data sources, saturation, references
test/        behavioural test suite
scripts/     calibration and benchmark scripts
CHANGELOG.md version history with measured numbers
CONTRIBUTING.md ground rules and calibration discipline
```
