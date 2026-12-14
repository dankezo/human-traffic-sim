# Calibration v0.2: before, after, and the composite

Method: fit on OTTO train head + market aggregates, validate on OTTO
test head (held-out, later period) and market rows not used for the
specific knob. Never fit and validate on the same slice. Commands at
the end reproduce every number.

## Before calibration (v0.1 behavior, measured 2026-12-14)

Commerce/global/human-only, n=8000, seed 42:

| Metric | Sim before | Target | Source |
| --- | --- | --- | --- |
| single-page share | 0.036 | 0.33-0.39 | OTTO visit single-event share |
| pages/session mean | 4.28 | 5.1 retail / 4.74 events per visit | Contentsquare / OTTO |
| session duration median | 117s | 76s | OTTO test visit |
| cart share | 0.102 | 0.163 | OTTO test visit |
| checkout/order share | 0.034 | 0.059 | OTTO test visit |
| scroll depth mean | 0.307 | 0.423 retail | Contentsquare |
| content pages/session | 3.05 | 2.5 media | Contentsquare |
| content dwell under 15s | 0.457 | 0.55 | Chartbeat |

Biggest miss: no bounce segment. Real visits are heavily single-page;
v0.1 sessions were far too concentrated. Second: scroll depth low
against every industry row. Third: duration median inflated because
sim duration summed all page dwell while analytics duration is last
hit minus first hit.

## Patches applied

1. Bounce segment per archetype (content 0.40, commerce 0.32, saas
   0.24, search 0.38, community 0.20, booking 0.26), persona-conditional,
   with short dwell and shallow scroll kept jointly consistent.
2. Deep-landing entry pages (product/article/list) instead of always
   home, matching referral traffic shape.
3. Session duration redefined as last-hit minus first-hit.
4. Scroll depth base raised toward Contentsquare industry rows.
5. Shop funnel weights raised (product to cart, cart to checkout).
6. Engaged tail: deep sessions and longer tab-park idle so duration
   mean/median ratio approaches OTTO (about 5) instead of about 1.6.

## After calibration (held-out OTTO test head)

`node scripts/calibrate-otto.mjs <otto-test.jsonl> 30000`, sim commerce
n=8000 seed 42 vs 62774 held-out visits:

| Metric | Sim | OTTO held-out |
| --- | --- | --- |
| pages/events mean | 3.95 | 4.98 |
| pages/events median | 4 | 2 |
| single share | 0.299 | 0.349 |
| duration median | 88s | 66s |
| cart share | 0.196 | 0.165 |
| KS pages vs events | 0.156 | - |
| KS log duration | 0.105 | - |
| AUC sim vs real, simple feature | 0.492 | 0.5 = indistinguishable on that feature |

Mapping caveat: OTTO events are item clicks, sim pages are pageviews
including home/list/search. Median pages 4 vs median events 2 is partly
unit mismatch, partly real. AUC uses log pages/events + 0.5 log
duration only; a richer classifier would separate more. Do not quote
0.492 as "undetectable".

## Composite trust score

`node src/cli.js trust` (seed 42, 4000 sessions per site archetype).
Composite = sum(weight x evidenceMultiplier x layerScore).
Evidence multipliers: held-out-raw 1.00, measured-against-market 0.95,
literature-checked 0.85, cross-check 0.80, unmeasured 0 (weight kept,
score 0 - unmeasured penalizes, never passes silently).

| Layer | Score | Evidence | Weight | x | Contribution |
| --- | --- | --- | --- | --- | --- |
| session_shape | 73.0 | held-out-raw (OTTO test) | 0.18 | 1.00 | 13.13 |
| funnel | 93.1 | held-out-raw (OTTO test) | 0.10 | 1.00 | 9.31 |
| dwell_scroll | 83.4 | measured-against-market | 0.16 | 0.95 | 12.67 |
| persona_population | 93.0 | cross-check (Nemotron) | 0.12 | 0.80 | 8.93 |
| device_identity | 91.7 | measured-against-market (StatCounter) | 0.12 | 0.95 | 10.45 |
| motor | 95.0 | literature-checked | 0.12 | 0.85 | 9.69 |
| typing | 98.0 | literature-checked | 0.08 | 0.85 | 6.66 |
| mixture_priors | 85.0 | cross-check (vendor range) | 0.06 | 0.80 | 4.08 |
| joint_consistency | 100 | cross-check (internal) | 0.06 | 0.80 | 4.80 |
| **Composite** | **79.7%** | | 1.00 | | **79.73** |

Dragging layer: session_shape (73.0), specifically pages median vs
events median and duration mean (sim about 195s vs OTTO 383s; market
retail session mean is 178s, so the two targets disagree and we do not
overfit either). Next weakest evidence, not score: motor and typing are
literature-checked, not raw held-out; their multipliers already tax
that. Path to break: offline academic fitting (DATA-SOURCES.md).

What 79.7% means: a disclosed weighted summary of measured distances
to real aggregates and one held-out raw dataset. It is not a
probability that a defense or a human cannot tell, and not proof of
0% real-user impact. Simulation is a cheap filter before real shadow
traffic.

## Reproduce

```bash
node src/cli.js trust
node scripts/calibrate-otto.mjs /path/to/otto-test.jsonl 30000
node src/cli.js demo
npm test
node scripts/bench-10k.js 42 defense-stress
```

---

# Calibration v0.3: motor and typing against academic held-out humans

Method: fit on one slice of people, validate on held-out people, never
the same person in both. Typing: Aalto 136M keystrokes subset of 192
participants fetched by HTTP range from the 1.57 GB archive (128 fit /
64 held-out typists, 139225 keystrokes in subset). Mouse: SapiMouse
120 users (80 fit / 40 held-out, 6014 held-out click-terminated
segments), distance-matched sim generation. CMU keystroke benchmark
(51 subjects) and Balabit mouse (10 users, unguided RDP admin) as
cross-checks. Reproduce real-side numbers with
`python3 scripts/calibrate-academic.py --aalto-dir DIR --sapimouse-zip ZIP`
after downloading from the official sources; raw data is not bundled.

## Before (v0.2 literature priors, measured 2026-12-14)

| Metric | Sim before | Real held-out |
| --- | --- | --- |
| typing IKI median | 226ms | 160ms (Aalto) |
| typing IKI mean/median ratio | 1.28 | 1.49 |
| typing normalized IKI log SD | 0.469 | 0.588 |
| typing backspace share | 0.068 | 0.057 held-out, 0.063 full-set literature |
| typing hold median | 120ms | 104ms |
| mouse MT median, distance-matched | 394ms | 819ms (SapiMouse held-out) |
| mouse path ratio median | 1.010 | 1.121 |
| mouse submovements mean, measured | 1.46 | 2.15 |
| mouse overshoot share, measured | 0.021 | 0.297 |
| mouse hold median | 102ms | 88ms |

Biggest misses: mouse was pure ballistic pointing with no homing or
visual-search time, so total MT was about half of real click-terminated
segments; typing IKI was too narrow and too slow at the median because
median IKI was set equal to the WPM-implied mean interval, while real
typists burst then pause. Digraph multipliers had repeat and space
backwards versus measurement. A trajectory bug also forced the landing
point after the sigma-lognormal CDF stopped short, creating a final
velocity spike (measured t_peak p90 0.99) no real pointer shows.

## Patches applied

1. Mouse homing/search component added to total MT (mixture lognormal),
   pointing time kept as its own Fitts quantity (`pointingMs`,
   `homingMs` in click summaries). Total MT~ID R2 falls to the real
   0.03-0.13 band; the old test asserting R2 above 0.65 was
   self-referential and was rewritten.
2. Curve amplitude widened with a 12% wander tail; overshoot
   probability 0.15 to 0.30 with deeper primary stroke and delayed
   correction; corrective submovements more frequent and sharper.
3. Correlated motor noise with end taper, progress normalized to end
   at exactly 1 (kills the landing velocity spike).
4. Click hold median 102 to 90ms with an 8% long-hold tail
   (real hold mean 207-217ms against median 86-94ms).
5. Typing digraph multipliers set to Aalto fit-split measurements
   (alternate 0.82, space 0.86, repeat 0.92, same-hand 1.01, start
   1.14, other/shift 1.38); median IKI factor 0.66 of WPM interval;
   IKI lognormal sigma 0.42 to 0.48 plus 4% word-planning pauses;
   hold base 116 to 104ms; typo multiplier 1.45 to 1.22; WPM spread
   widened (SD 13 to 16).

## After (held-out people)

Typing, 64 held-out Aalto typists vs 600 sim typists: IKI median
169 vs 160ms, mean 250 vs 240ms, backspace 0.058 vs 0.057, hold
median 106 vs 104ms. KS: log IKI 0.066, log hold 0.038, normalized
IKI 0.065, typist median IKI 0.077. Per-typist logistic classifier
(fit on fit typists + sim, tested on held-out typists + fresh sim)
AUC 0.726: distribution shape matches well, individual rhythm is
still separable. CMU cross-check: password IKI median 183ms fit /
205ms held-out subjects, hold median 86ms, rollover share 0.09-0.12;
sim hold and IKI shape sit in that band for slower text.

Mouse, 40 held-out SapiMouse users vs distance-matched sim: MT median
727 vs 819ms, t_peak median 0.343 vs 0.368, path ratio 1.090 vs
1.121, submovements median 2 vs 2, hold 93 vs 88ms, overshoot 0.192
vs 0.297. KS: log MT 0.235, t_peak 0.231, log path ratio 0.180,
submovements 0.151, log hold 0.149. Per-segment classifier AUC 0.749.
Balabit cross-check (unguided RDP admin): MT median 1248ms, t_peak
0.241, path ratio 1.183 - slower and more wandering than both
SapiMouse and sim, as expected for admin work over remote desktop;
sim deliberately does not chase that task. SapiMouse is a guided
icon-chase game with reaction time inside every segment, so sim MT
staying about 11% under its median is a task-mismatch choice, printed
here rather than tuned away.

## Composite update

New evidence tier measured-against-academic, multiplier 0.97: real
held-out humans with user-level split discipline, taxed below
held-out-raw 1.00 for task mismatch and license limits on raw or
derived redistribution. Layer scores are KS-based:
100 x (1 - mean KS). Motor 95.0 literature-checked becomes 81.1
measured - the score dropped under real measurement, which is trust
working. Typing 98.0 becomes 93.9. Composite 79.7% to 80.0%
(`node src/cli.js trust`, seed 42, 4000 sessions/site): motor
contribution 9.69 to 9.44, typing 6.66 to 7.29. Touch remains
literature-checked inside the motor layer: BrainRun is CC0 per its
paper but Zenodo returned 403 from the build network, and Bogazici
(CC BY 4.0 verified on Mendeley) file download was blocked by a
Cloudflare challenge from the same network. Paths to break both are
in docs/DATA-SOURCES.md.

## v0.3 session shape, persona EU/SEA, compact transport

Session duration targets disagree because they are different clocks.
OTTO visit duration (mean 382.8s, median 76.2s) is sparse-hit wall
time: item clicks only, gaps up to the 1800s visit split counted, no
intermediate hits. Contentsquare retail session time (178s, 5.1
pages) is dense-hit vendor time across 6500+ sites. GA4 engaged share
for retail is about 0.54-0.61 (engaged = over 10s, key event, or 2+
views); Contentsquare single-page bounce by channel is 0.375-0.617.
The sim now outputs segment (fleeting / focused_single /
engaged_multi / deep), singlePage, ga4Engaged, and three clocks:
durationSec (last-hit minus first-hit), engagedSec (dwell only),
wallClockSec (dwell + idle, final page included). Idle gaps are
capped at 1740s, below the 1800s split that defines a visit.

Measured commerce, seed 42, n=4000 human-only, after the segment,
device-dwell (desktop 1.32 / phone 0.84; Contentsquare desktop/mobile
session ratio 2.21) and bounce-share patches: single share 0.378
(OTTO 0.330), pages mean 3.76 (OTTO events 4.74, market pages 5.1),
duration median 66.1s (OTTO 76.2), duration mean 211.5s (OTTO 382.8,
market 178), engaged mean 208.2s, wall mean 272.9s, multi-page
conditional duration mean 340.1s (OTTO conditional 571.3s),
GA4-engaged share 0.744 (retail band 0.54-0.61, still high - printed,
not hidden). Session_shape score 73.0 to 76.9 on the unchanged OTTO
parts; the GA4 gap is a known remaining distance, not scored away.
Path to break: channel-conditioned fleeting share and conditional
page depth fitted jointly to a dense-hit dataset with a clean
license, or a consenting panel on your own twin.

Persona: Nemotron France/Germany/Belgium pooled full-population
statistics (n=2216667, CC BY 4.0 verified on dataset cards) age mean
50.69, female 0.5175. EU preset age bands shifted older and female
share set per preset; sim EU age mean 44.2 (internet-user skew),
female 0.519. Persona score 93.0 to 93.6 with EU parts added.
Singapore (n=148000, age mean 47.4, female 0.509, CC BY 4.0) is a
high-income outlier and is deliberately not fitted to the 11-country
sea preset; it is recorded as an upper-bound cross-check only.

Compact transport: summary plan at 10K is 62.4 MB raw / 8.05 MB gzip.
`plan --compact` keeps labels, device, UA, page types, dwell, scroll
depth, typing summary and click counts: 22.4 MB raw / 1.89 MB gzip
measured. Compact is transport only; motor/typing distribution
scoring needs summary or full detail. Recommendation: ship plans as
compact + gzip by default, summary + gzip when scoring.

Composite after all v0.3 phases: 81.0% (80.99, seed 42). Layer table
in REPORT.md. Still a disclosed weighted summary, not a probability
of being undetectable.

---

# Calibration v0.4: session shape and dwell/scroll against academic held-out

Method: fit on Adressa fit day (2017-01-02, 327586 events) + MINDsmall
train + WebQAmGaze fit participants + OTTO train/market as before;
validate on Adressa held-out day (2017-01-05 first 500k events,
180529 sessions), MINDsmall dev, WebQAmGaze held-out participants,
OTTO test head. Never fit and validate on the same slice. Reproduce
real-side aggregates with `python3 scripts/calibrate-session.py`
after downloading from official sources; raw data is not bundled.

## Source sweep outcome (phase 1)

- Adressa (NTNU, CC BY-NC-SA 4.0 non-commercial): one_week light
  version 1.4 GB; range-streamed first 250 MB, extracted two day
  files. Derived aggregates only. Has sessionStart/sessionStop and
  activeTime per page - the content session clock we lacked.
- MIND (Microsoft Research License Terms, research, no
  redistribution): MINDsmall train/dev via official mirror, 50000
  users each. Impression = feed load; clicks per session held-out
  mean 1.631, single-impression share 0.938. Users sampled with at
  least 5 clicks, so zero-click loads are absent by construction.
- WebQAmGaze (CC BY 4.0 repo LICENCE verified): English fixation
  files, 140 of 208 participants sampled evenly, split 70/70.
  Held-out fixated word share mean 0.435, TRT per word median 89ms.
- EB-NeRD: general license terms read at recsys.eb.dk - research
  only, commercial exploitation including results is a violation,
  gated form. Not used for product parameters. Path to break:
  written permission from Ekstra Bladet, or research-only fork.
- Coveo SIGIR eCom: research/educational terms, form-gated. Not
  downloaded. Path: fill form under research terms for validation.
- RetailRocket CC BY-NC-SA 4.0, YOOCHOOSE CC BY-NC-ND 4.0,
  Diginetica no explicit license, REES46 copyright-authors free
  with attribution: documented, validation-only candidates; OTTO
  CC BY already covers commerce held-out, so none fitted this round.
- Academic scroll: no open raw scroll-depth corpus found in sweep;
  market scroll rows remain the scroll target, Adressa activeTime
  and WebQAmGaze fixation cover the dwell side with held-out humans.
  Path to break: consenting panel on your own twin, or TEC/Baidu-ULTR
  style sets under their terms for search archetype.

## Before (v0.3, measured 2026-12-14)

| Metric | Sim before | Held-out / target |
| --- | --- | --- |
| content pages/session | 2.54 | Adressa 2.77, market media 2.5 |
| content single share | 0.448 | Adressa held-out 0.480 (censored), fit day 0.442 |
| content duration mean | 129s | Adressa held-out 223.6s, market media 145s |
| content scroll mean | 0.495 | market media 0.614 |
| content dwell under 15s | 0.391 | Adressa active 0.342, Chartbeat engaged 0.55 |
| commerce pages/session | 3.76 | OTTO events 4.74, market retail 5.1 |
| commerce duration mean | 211.5s | OTTO sparse-hit 382.8s, market dense-hit 178s |
| commerce duration median | 66.1s | OTTO 76.2s |
| GA4-engaged share | 0.746 | retail band 0.54-0.61 |

## Patches applied

1. Conditional depth: commerce pageBudgetMult 1.85 to 2.10, exit
   hazard gentler; content pageBudgetMult 0.88 to 1.02.
2. Idle/tab-park gaps: chance and median raised toward sparse-hit
   inter-event gaps (OTTO gap median about 40s), then tuned back
   after an overshoot round (commerce duration mean 408s) - the
   overshoot and correction are both in docs/PHASE-LOG.md.
3. Fleeting segment share 0.72 to 0.80 with shorter dwell;
   focused-single scroll retention raised. GA4-engaged 0.746 to
   0.718, still above band, printed not hidden.
4. Content scrollDepthAdd 0.10 to 0.20.
5. Fixated words: scroll.fixatedFraction drawn around WebQAmGaze
   held-out 0.435, wordsFixated derived after joint-consistency cap.
   Seen is not fixated; dwell bounds read against fixated words.
6. Entry referrer mix (Adressa direct/search/internal/social) and
   two-component return-gap hours, both labeled priors, not scored:
   return-gap targets are window-censored in every source.

## After (held-out)

Content vs Adressa held-out day: pages mean 2.73 vs 2.77, single
0.448 vs 0.480, duration mean 180s vs 223.6s, median 12s vs 9s,
KS pages 0.0895, KS log duration 0.0483, simple-feature AUC 0.522.
Commerce vs OTTO held-out: pages mean 4.00 vs events 4.74, single
0.378 vs 0.330, duration median 88s vs 76.2s, mean 271s between
market 178s and OTTO 382.8s by design. Dwell under-15 share 0.385
vs Adressa active 0.342 and Chartbeat engaged 0.55 - three clocks,
all scored. Fixated share sim 0.434 vs held-out 0.435.

Scoring change, disclosed: session_shape now averages commerce
(OTTO parts) and content (Adressa parts) with equal archetype
weight. Dwell duration is scored against the band between
dense-hit market and sparse-hit academic means. Dwell_scroll
evidence upgrades market 0.95 to measured-against-academic 0.97
because Adressa/WebQAmGaze held-out humans now carry parts of it.
Session_shape 76.9 to 82.4, dwell_scroll 82.8 to 89.3, funnel
95.3 to 92.5 (deeper sessions cart more), composite 81.0% to
83.0% (`node src/cli.js trust`, seed 42, 4000 sessions/site).
Still not a probability of being undetectable.

---

# Calibration v0.5: session polarization, funnel, GA4-engaged gap

Method: fit direction from OTTO train head + Adressa fit day (as
before), validate on OTTO test head + Adressa held-out day. New
independent cross-check, validation only, never fitted: REES46
multi-category store Oct 2019 head, interior sessions n=1239205
(data/calibration-targets.json). Market GA4/funnel benchmarks added
to data/market-benchmarks.json as denominator cross-checks.

## Opportunity sweep outcome (per archetype)

- Commerce: REES46 interior sessions match OTTO held-out session
  shape almost exactly (events mean 4.73 vs 4.74, median 2 vs 2,
  p90 11 vs 11, single share 0.339 vs 0.330, duration median 69s vs
  76s) while funnel shares diverge by definition: REES46 add-to-cart
  session share 0.062, purchase 0.068; OTTO cart/order visit shares
  0.163/0.059; all-session market add-to-cart 5-8%, checkout started
  3-4.5%, order 1.4-2.9%. Denominators: product-view sessions and
  click-visits exclude no-click bounce; GA/market sessions include
  it. Sim cart/checkout page visits stay scored against OTTO only.
- Content: Adressa + MIND already held-out; OpenEdition Digital
  Journeys (Etalab Open License 2.0, Dec 2024/2025 session parquet)
  found as a future scholarly-library cross-check, not fitted.
- Booking: Booking.com multi-destination trips dataset is
  non-commercial and reservation sequences (at least 4 reservations
  per trip by construction), not web sessions - not usable for
  session shape. Contentsquare travel row remains the target.
- SaaS: no raw session dataset found (only synthetic sets, rejected);
  Contentsquare software row + Siege Media GA4 engaged median 0.466
  (marketing-site denominator, not dashboard sessions).
- Search/community: still labeled priors; Wikipedia clickstream
  (CC0) is navigation counts, not sessions.

## Diagnosis

v0.4 commerce two-page share was only 0.059: single 0.378, median 3
pages, mean 4.00, duration median 88s, mean 271s. OTTO/REES46 shape
(single about 0.34, median 2, mean 4.7, duration median 69-76s,
mean 383s OTTO) is polarized: a large exactly-2 mass plus a deep
tail. Funnel had drifted up with deeper sessions (cart 0.189,
checkout 0.093 vs held-out 0.163/0.059). GA4-engaged 0.718 vs retail
band 0.54-0.61 and ecommerce medians 0.544 (Siege Media, 546
properties), 0.603 (ConvRadar), 0.639 (Databox 2023).

GA4 joint incompatibility, stated plainly: matching OTTO/REES46
single share 0.33-0.34 forces multi-page share 0.66+, and every
multi-page session is GA4-engaged, so GA4-engaged cannot enter the
0.54-0.61 band without breaking held-out session shape. The gap is
mostly denominator (click/product-view visits vs all GA sessions).
v0.5 narrows it (fleeting share up, focused_single down) and keeps
printing it; it does not fit it away.

## Patches applied

1. Segment-conditional exit hazard: engaged_multi exits early at a
   decaying extra rate 0.30*exp(-step/2.5) (exactly-2/3 mass), deep
   sessions persist at 0.22x exit probability.
2. Segment mix: fleeting 0.80 to 0.90 of single-page, deep 0.09+0.08p
   to 0.215+0.12p of multi-page (p = patience). Fleeting dwell
   multiplier 0.06-0.24 to 0.04-0.16.
3. Landing-page dwell x1.22 for multi sessions; deep tail shifted
   from dwell to idle/tab-park (page dwell median stays in band); deep dwell/idle tail
   scaled per archetype (deepTailMult: commerce/content 1.0,
   community 0.7, search 0.5, saas/booking 0.3) because only
   commerce/content have sparse-hit held-out duration means.
4. Funnel transition weights down toward OTTO train-head shares:
   shop product-to-cart 2.6 to 1.95, cart-to-checkout 3.2 to 2.6;
   browse product-to-cart 0.7 to 0.6, cart-to-checkout 1.0 to 0.9.
5. Archetype repair for unscored rows: saas pageBudgetMult 1.34 to
   1.6, booking 2.0 to 2.6, exit hazard adds gentler; content
   bounceShare 0.48 to 0.49.

## After (seed 42, n=4000/site, human-only; multi-seed below)

| Metric | v0.4 | v0.5 | Held-out / target |
| --- | --- | --- | --- |
| commerce pages mean / median | 4.00 / 3 | 3.97 / 2 | OTTO events 4.74 / 2, REES46 4.73 / 2 |
| commerce single / two-page | 0.378 / 0.059 | 0.378 / 0.138 | single 0.330 OTTO, 0.339 REES46 |
| commerce duration median / mean | 88s / 271s | 53s / 350s | OTTO 76s / 383s, market 178s mean |
| commerce cart / checkout share | 0.189 / 0.093 | 0.154 / 0.066 | OTTO 0.163 / 0.059 |
| GA4-engaged commerce | 0.718 | 0.680 | retail band 0.54-0.61, medians 0.544-0.639 |
| content pages / single | 2.73 / 0.448 | 2.64 / 0.457 | Adressa held-out 2.77 / 0.480 |
| content duration median / mean | 12.1s / 180s | 8.3s / 211s | Adressa 9s / 224s |
| saas pages mean | 4.11 | 4.27 | Contentsquare software 4.2 |
| booking pages mean | 4.42 | 5.02 | Contentsquare travel 5.4 |

Scores (`node src/cli.js trust`, seed 42): session_shape 82.4 to
90.3, funnel 92.5 to 98.0, dwell_scroll 89.3 to 89.5 (no
regression), composite 83.0% to 85.0%. Multi-seed (42/1/7/123/2026,
4000/site) composite mean 82.7 to 84.9, session mean 81.5 to 89.8,
funnel mean 91.3 to 98.0, dwell mean 89.4 to 89.5, GA4-engaged mean
0.719 to 0.679 - not a seed-42 artifact. n=20000/site seed 42:
composite 84.9, session 89.8, funnel 97.6, dwell 89.7.

Limits, each with a path to break: commerce pages mean 3.97 still
under OTTO/REES46 events 4.73 (unit distance: sim pages include
home/list/search, events are item actions; closing it fully would
push duration mean past the OTTO clock and cart share back up).
Duration median 53s under OTTO 76s (REES46 69s). SaaS/booking duration means
(279s/389s) remain above dense-hit market session times (184s/266s)
with no sparse-hit held-out to justify the tail - path: own-site
aggregate fit or a consenting panel. GA4-engaged 0.680 remains above
market medians for the denominator reason above - path: a
license-clean all-session GA4-shaped dataset (none found in sweep;
GA4 sample ecommerce data is BigQuery-gated) or panel data.

## Motor v0.4 addendum: two-regime mouse, AdSERP web held-out

Opportunity sweep (2026-12-14): academic - AdSERP (Latifzadeh et al.
SIGIR 2025, Zenodo 15236546, CC BY 4.0 verified on the record,
mouse-movement-data.zip 10.1 MB, 47 participants x 2776 real Google
SERP trials) is the first clean-license web-browsing mouse set fitted
here. Bogazici (CC BY 4.0) and Behaviour Biometrics (88 users KMT,
CC BY 4.0, Mendeley 10.17632/fnf8b85kr6.1) metadata verify via the
Mendeley public API but file download still returns a Cloudflare 403
challenge from the build network - same blocker as v0.3, now proven
for both. GUIDAETA (>250 users, web IR tasks) paper says CC BY but
the Zenodo record (23314867) says cc-by-nc-4.0, so it is not clean
for commercial derived parameters. Attentive Cursor (2909 subjects,
paper CC BY, data on GitLab, 150ms polling) and ReMouse (IEEE
DataPort, gated) and BeCAPTCHA-Mouse (58 users, GitHub, no explicit
data license found) were swept and not fitted. BrainRun touch CC0:
Zenodo file HEAD returned 200 on recheck (was 403 in v0.3), so the
touch path is open but not yet fitted. Market: Contentsquare rage
clicks 5.3% of retail sessions (2026 benchmark via secondary
reporting) is a frustration aggregate, not trajectory data - no
market source publishes mouse kinematics. Self-measure: the
calibration script now accepts AdSERP-format CSVs, which is also the
export format for a consenting panel on your own site/twin
(mousemove/mousedown/mouseup per participant), scored by the
identical extractor.

Method: identical segment extractor for real and sim
(click-terminated, 120-2500ms, >=80px, 400ms gap reset, scroll
resets), user-level split (every third user held out), sim distances
sampled from the fit split. Parameters tuned on fit splits only;
held-out touched only for the final numbers below. Reproduce:
`python3 scripts/calibrate-academic.py --adserp-zip ZIP
--sapimouse-zip ZIP`.

Before (v0.4.0 single-regime, re-measured on this basis): AdSERP
held-out 70.0 (MT median sim 747 vs real 1226ms at shorter distance,
t_peak 0.341 vs 0.189, KS t_peak 0.588), SapiMouse held-out 82.8.
Mean 76.4. The old stored 81.1 was SapiMouse-only.

Change: two regimes per move. Explore (55%): primary stroke covers
68-85% of distance, homing lognormal median 1000ms, velocity peak in
the primary stroke, 1-4 quick corrective darts (peak ~60ms after
onset - stretched corrections produce no measurable velocity peaks),
hold median 105ms. Direct (45%): v0.3 parameters, hold median 88ms.

After, held-out: AdSERP 85.1 (15 users, 539 segments; KS logMt
0.154, t_peak 0.156, logPathRatio 0.121, submovements 0.167, logHold
0.147; sim MT median 1024 vs 1226, t_peak 0.263 vs 0.189, path 1.140
vs 1.090, submovements mean 2.85 vs 3.73, overshoot 0.250 vs 0.289,
hold 99 vs 110ms; AUC 0.639). SapiMouse 77.3 (40 users, 6014
segments; KS logMt 0.296, t_peak 0.290, logPathRatio 0.166,
submovements 0.243, logHold 0.142; AUC 0.788). Motor score = equal
dataset mean 81.2. The SapiMouse drop is the deliberate price of
matching web browsing, which is the product task; both numbers stay
printed. Fit-split scores 88.5 / 74.7, so held-out is not flattered
by tuning. Remaining gaps: sim MT and submovements still under
AdSERP, path ratio slightly over; segment filter censors >2500ms
approaches in both real and sim.

---

# Calibration addendum: typing correction ecology vs KLiCKe (CC BY)

Audit finding: the typing layer score (93.9, Aalto IKI/hold KS) was
blind to correction ecology. The shipped ecology targeted
transcription (Dhakal/Aalto backspace share about 0.06) and capped
bursts at 4 chars by construction (detection lag 0-3), so
delete-and-rephrase revision bursts - the signature of own-words
composition typing in search boxes and forms - never occurred.

Source sweep for a license-clean composition corpus: KLiCKe (Tian,
Crossley & Van Waes 2025, Journal of Writing Research) is CC BY 4.0
per The Learning Agency datasets page, about 5000 US-adult essay
keystroke logs, official WritingTask.zip (699610000 bytes) linked
from github.com/terryyutian/KLiCKe-Corpus. Systematic sample of 360
writers range-fetched from the zip central directory, split by
writer hash 242 fit / 118 held-out. Aggregates and exact sampling
rule in data/typing-correction-targets.json; no raw data bundled.

Measured (fit / held-out): backspace share of keyboard events
0.114 / 0.104, burst mean 4.21 / 3.90, bursts deleting 5+ chars
21.5% / 19.4%, pre-burst pause median 506 / 506ms, within-burst IKI
135 / 139ms, post-burst IKI 315 / 310ms, backspace hold 65 / 67ms
vs overall hold 95 / 98ms, writer share median 0.104 / 0.098.

Before (sim, 54-char query, 2000 typists): pooled share 0.0607,
burst mean 1.73, burst>=5 share 0, pre/within/post medians
365 / 95 / 159ms - machine-gun backspacing with no revision tail.

Patch: two-component burst mixture. Immediate typo repair keeps the
detection-lag model; 25% of detected corrections escalate to a
revision deletion (extra depth lognormal median 7 chars, sigma
0.85, capped by chars already typed, so short query text truncates
the tail naturally). Notice pause median 280ms immediate / 560ms
revision, within-burst IKI multiplier 0.55 to 0.85, retype planning
pause median 120ms, backspace hold multiplier 0.7, typo multiplier
1.22 to 1.12.

After (sim long text 1600 chars, 400 typists, vs fit / held-out):
pooled share 0.1128 vs 0.114 / 0.104, burst mean 4.24 vs 4.21 /
3.90, burst>=5 22.2% vs 21.5% / 19.4%, pre/within/post medians
525 / 146 / 301ms vs 506 / 135-139 / 310-315ms, hold 92ms,
backspace hold 67ms. Short 54-char query: pooled share 0.1047,
burst mean 3.58, burst>=5 19.1% - tail present, truncated by text
length as designed. Commerce plan pooled share about 0.090
(mean-of-samples 0.060; trust detail now prints both, pooled is the
KLiCKe/Aalto estimand).

License consequence: shipped correction parameters now derive from
CC BY 4.0 sources (KLiCKe ecology, KeyRecs digraphs). Aalto
research/noncommercial terms remain only in the stored IKI/hold KS
score provenance and as a transcription cross-check. Typing score
formula and composite are unchanged by this refit; ecology
distances are printed in trust detail, not folded into the score.
Remaining gap: essay composition includes sentence-level revision
short queries cannot show, and no open query-typing corpus was
found; path to break is a consenting panel typing own queries on
the twin, or KLiCKe TypingTests copy-task logs as a second
composition-vs-copy contrast.

# Dwell/scroll + device lane (post-v0.5, OPeRA held-out scroll)

OPeRA-full (NEU-HAI/OPeRA, CC BY 4.0, arXiv:2506.05606): 692 Amazon
shopping sessions, 28904 actions, 19217 scroll actions with
scroll_detail position/distance and window size. Split by user
(sorted user_id, every third held out): fit 35 users / 3288
list+product pageviews, held-out 18 users / 1070 pageviews.
Aggregates in data/scroll-device-targets.json; reproduce with
scripts/calibrate-scroll.py --opera-dir DIR (pyarrow). OPeRA has no
page height, so fitted estimands are screenfuls: scrolled share
(per-user mean, pooled pageviews are heavy-user dominated), bursts
per scrolled pageview, inter-scroll gap, delta in viewport heights,
up-scroll share, max depth 1 + maxTop/windowHeight.

Fit / held-out: scrolled share per-user mean 0.737 / 0.815, bursts
per-user mean 6.11 / 5.66, gap median 1591 / 1357ms, delta median
0.341 / 0.315 viewport, up share 0.238 / 0.237, max depth median
1.92 / 1.89 screenfuls (mean 3.63 / 3.88).

Before (v0.5 sim, seed 42, commerce desktop list/product): scrolled
0.870, bursts mean 4.27 median 4, pause median 1615ms, up share
0.068 (labeled up-reread while still advancing), depth fraction
mean 0.470 median 0.499 symmetric gaussian, no screenful dimension.

Patch: scrollPropensity mean about 0.88 to 0.76; conditional depth
right-skewed lognormal median by page type; bursts generated from
lognormal viewport deltas (median 0.34, sigma 1.25) until target
screenful depth; up bursts move position up (24% draw, realized
about 22%); pageHeightScreenfuls prior (list 6.5, product 5.5,
article 4.5 median, lognormal sigma 0.45) converts fraction and
screenfuls and is not fitted; bounce shrink scales screenfuls and
events too.

After (same basis): scrolled 0.750, bursts mean 5.86 median 1
(shape gap: more single-burst pages than held-out median 3, mean
matches through the tail), pause median 1623ms, delta median
0.297, up share 0.216, depth median 2.08 / mean 2.99 screenfuls.
Commerce scroll mean all pages 0.421 vs Contentsquare retail
0.423; content scroll mean 0.502 vs media 0.614 (was 0.541; vendor
scroll-rate definition is not depth fraction, part stays scored).

Trust dwell_scroll now adds six OPeRA held-out parts to the nine
existing parts (equal weight, disclosed): score 89.2 on the harder
basis vs 89.5 on the old basis at v0.5. The drop is the basis
change plus content scroll, printed, not hidden. Evidence stays
measured-against-academic 0.97 (18 held-out shopping users,
desktop Chrome, plugin-throttled logging).

Device: global realized mix was phone 0.559 / desktop 0.401 /
tablet 0.040 against StatCounter Oct 2026 page views 0.6005 /
0.3835 / 0.016 (score 91.7, TV 0.0415) because deviceBase is
pre-conditioning and the office/income desktop boost shifts
realized shares about 6 points. Global base 0.61/0.35/0.04 to
0.66/0.324/0.016 realizes 0.602 / 0.384 / 0.015 (TV 0.0013, score
99.8). Tablet base 0.04 to 0.02 in vn/us/eu/sea presets. CrUX
form-factor held-out was not collected: BigQuery
materialized.device_summary needs a Google Cloud project and the
CrUX API needs a key, neither in this environment, and no published
global form-factor density aggregate substitutes. Device evidence
stays measured-against-market 0.95; page-view-as-session-share
mismatch stays printed. Composite after this lane alone measured
85.7 (session_shape dipped about 1.3 points from device-mix and
scroll-depth dwell shifts; that lane owns the recovery).

---

# Calibration addendum: persona population + joint consistency

Lane scope: persona/joint only. Before: persona_population 93.642 at
cross-check 0.80 (contribution 8.9896), joint_consistency 100 at
cross-check 0.80 (contribution 4.80). The persona score compared sim
internet users against Nemotron general-adult age means (VN 44.2,
US 39.4 including minors, EU 50.69) - the wrong estimand, taxed
because Nemotron is synthetic census. The joint score was an internal
invariant true by construction. Evidence-tax room was 2.25 + 1.20
composite points (docs/REMAINING-ROOMS-AUDIT.md).

## Persona: official-statistics internet-user targets

Sources (derived aggregates only, data/persona-joint-targets.json,
reproduce with scripts/calibrate-persona-joint.py): UN WPP 2024
population by single age and sex, medium variant 2024 (CC BY 3.0 IGO,
file sha256 31804a29...), Eurostat isoc_ci_ifp_iu EU27 2024 internet
use last 3 months by age band (98.56/97.72/97.58/95.67/91.03/76.28
for 16-24..65-74; 75-85 prior 48) and by education (Y25_64 low/mid/
high 86.94/95.65/99.07), World Bank WDI 2024 penetration levels
(CC BY 4.0: VN 84.15, US 94.69, SEA population-weighted 76.85 over
11 countries with Myanmar/Timor-Leste imputed at 75, world 71.2),
Nemotron-Personas full-population statistics (CC BY 4.0) for
education marginals and held-out base agreement. Nemotron SEA has
only Singapore + Vietnam variants (checked the full nvidia
Nemotron-Personas list 2026-12-14: USA, Korea, India, Brazil,
Singapore, Japan, France, El Salvador, Vietnam, Belgium, UK,
Germany - no Indonesia/Thailand/Philippines/Malaysia), so the SEA
base is WPP pooled, not Nemotron.

Model: internet-user age distribution = WPP 16-85 population
reweighted by the Eurostat age use-rate shape, non-use scaled per
region by k = (100 - penetration) / (100 - EU adult penetration
88.51). Female share uses World Bank female/male use ratios.
Education tertiary/vocational targets are Nemotron marginals
reweighted by Eurostat education use rates (VN tertiary 0.186,
US 0.273 lower bound because Nemotron USA includes minors, EU 0.221
with vocational 0.456 from DE Lehre/Fachschule + FR CAP/BEP;
SEA/global labeled priors). This is a transfer model outside the
EU, taxed at the new measured-against-official tier 0.97 - same
multiplier as academic, different label because the evidence is
official aggregates plus a model, not held-out humans.

Held-out validation, never fitted: Nemotron full-population vs WPP
adult 18+ age mean agrees within 0.5-0.7y for VN/FR/DE/BE/UK
(Singapore 47.40 vs 44.03, resident census vs total population
including non-resident workers; female 0.509 vs 0.483). Pew 2023 US
age gradient implies internet age bands TV 0.0095 from the model
target. SingStat 2024 Singapore 60+ use is 77.28 against model-
implied 86.6 - the transfer overstates old-age use in SG by about
9 points, printed in trust detail. Sensitivity: k x0.75/x1.25 moves
target bands TV 0.006-0.034 depending on preset.

Before/after: old preset bands vs new internet targets score
bandScore (1-2TV) VN 0.71, US 0.73, EU 0.83, SEA 0.77, global 0.83.
Old education put tertiary at 0.52 for a 30-year-old in every
region; measured internet tertiary is 0.19-0.27. Presets now carry
the target bands/female/education; education also shifts the trait
cognitive factor (education-digitalLiteracy corr 0.19 at n=8000).
Score: 5 presets x (age-band TV, female, tertiary) parts at
n=4000/preset = 98.3 (seed 42; 97.4-98.9 over 5 seeds) at
measured-against-official 0.97, contribution 11.45 (+2.45 vs
before). Age means move VN 35.9 -> 40.6, US 40.7 -> 45.8,
EU 44.2 -> 47.0, SEA 35.5 -> 38.4, global 37.8 -> 37.6 - the old
presets were far too young for internet-user populations outside
the global preset, because general-population means were treated
as if internet skew explained the whole gap.

## Joint: OPeRA real shopping sessions

OPeRA filtered (NEU-HAI/OPeRA, CC BY 4.0, arXiv:2506.05606): 527
sessions, 52 users in session tables, persona surveys (mostly
graduate students, desktop Amazon). The dataset train/test split
overlaps users (12 of 15 test users also in train), so scoring
uses our user-disjoint split: fit 34 users/370 sessions, held-out
18 users/157 sessions. Filtered actions exclude scroll and bounce
sessions, so the sim side is commerce multi-page sessions and the
scored stats are joint structure, not marginals.

Held-out vs sim (seed 42): corr logDur-logActions 0.601 vs
logEngaged-logPages 0.723; slope 1.344 vs 1.396; sd log duration
1.725 vs 1.229; corr actions-inputs 0.491 vs pages-typingPages
0.452; input per action 0.1115 vs typing page per page 0.1198;
input session share 0.452 vs 0.403; search session share 0.459 vs
0.299 (Amazon search-heavy vs generic commerce - scored, not
hidden). Mean of 7 parts = 85.3 (83.2-86.5 over 5 seeds) at
measured-against-academic 0.97, contribution 4.96 (+0.16 vs the
invariant 100 at cross-check). purchaseGivenCart is printed but
not scored: held-out 0.824 with 50.3% of sessions purchasing
without any cart click (buy-now bypass), so the denominator is
not the sim cart-page denominator (sim checkoutGivenCart 0.456,
near OTTO order/cart 0.36). Big Five user-level trait-behavior
correlations are near zero in the fit split and noisy held-out
(n=18); sim trait correlations are also near zero except patience.
Printed, not scored. Reading-bound violation share (dwell below
fixated-words time at 430 wpm) is 0.075, measured instead of the
old tautological invariant.

Experiment rejected: widening persona dwellScaleMult dispersion
(sigma 0.38 -> 0.60, mean preserved) raised joint 85.3 -> 86.1
but dropped session_shape 87.0 -> 85.3 (duration median), net
composite negative. Reverted; the duration-pages coupling gap
(corr 0.72 vs 0.60, sd log duration 1.23 vs 1.73) stays printed
as the joint room that remains.

Composite on the tree at lane end (seed 42, 4000/site, includes
parallel device/session lane changes): 87.72. Persona+joint
contribution 13.79 -> 16.41 (+2.62 isolated lane delta).
Multi-seed (42/1/7/123/2026, 2000/site) persona 97.4-98.9,
joint 83.2-86.5.

## Motor touch + mixture lane addendum (BrainRun fit, regime ceiling, self-measure)

BrainRun touch (CC0, Zenodo 2598135, gestures zip downloaded
2026-12-14; 3,110,101 gesture docs, device->user join, split by
sorted user id: 1461 fit / 731 held-out users; aggregates in
data/touch-targets.json, reproduce with scripts/calibrate-touch.py).
Fit split: 1,378,881 taps / 469,014 swipes. Tap contact median 66ms
(p10 27, p90 126, 5.4% over 340ms) - a fast component plus a
long-press tail, not one lognormal. Swipe duration median 116ms,
near-independent of displacement (log-log slope 0.05); peak velocity
median 3.17 px/ms at 198px displacement, scaling as
displacement^0.79 (residual sigma 0.41). Shipped model:
generateTouchTap (two-component contact mixture) and
generateTouchSwipe (shifted-lognormal duration, power-law peak
velocity conditional on displacement); scroll swipe events now
carry duration/displacement/peak velocity, with a labeled
screenful-to-finger-travel mapping prior. Held-out KS before ->
after: tap contact 0.342 -> 0.101; swipe duration 0.065 and peak
velocity 0.035 (previously unmodeled - scroll events carried no
kinematics). Touch sub-score 93.3, printed in trust motor detail,
not folded into the motor layer score (same precedent as typing
correction ecology; folding it in is a scoring-revision decision).
Unmeasured and labeled prior: tap approach time, landing error,
tap drift (97.5% of BrainRun taps are a single point).

Motor mouse: headline stays 81.2. Regime-conditional held-out
scores (explore sim vs AdSERP 85.1, direct sim vs SapiMouse 82.8,
mean 83.95) are now printed in detail; the headline gap is the
mixture-vs-pure-task ceiling. Fit-split sweeps over 13 parameter
configs (regime separation, homing medians/shares, correction
weights, explore peak fraction; 12,000 distance-matched segments
per dataset) found nothing beating base mean fit 81.6 by more than
0.06 - separation gains on one dataset cost the other about 1:1,
and conditional-fit gains (+0.1) cost headline fit (-1.2). Base
parameters retained; MOTOR_PARAMS exported for reproducibility.
Remaining measured gaps: explore tPeak median 0.144 vs AdSERP
0.189, measured submovements 2.88/2.94 vs real 3.73/2.18.

Mixture priors: score is now derived, not a constant - 100 x
(1 - mean total-variation distance from realistic-web kind shares
(human 0.55, good_bot 0.15, bad_bot 0.28, agent 0.02) to Imperva
2025 (TV 0.120) and DataDome 2026 (TV 0.184)) = 84.8 (was the
magic constant 85; composite effect -0.01). Vendor-to-vendor TV is
0.26: the evidence ceiling is definitional, and no public labeled
production bot-share dataset exists to break it. The implemented
upgrade path is self-measurement: fitMixtureToLabeledShares fits
own-site labeled kind shares with denominator handling (request
shares convert to session shares via requests-per-session per kind;
unconverted requests warn instead of pretending), Dirichlet
shrinkage toward the realistic-web prior by labeled count, binomial
standard errors, and within-kind class splits labeled as prior.
Reachable via fit --csv (human_share, good_bot_share,
bad_bot_share, ai_agent_share, labeled_sessions, optional
requests_per_*_session). Example: Imperva-shaped request shares
0.47/0.13/0.40 convert to session human share 0.80 at
requests-per-session 6/40/25 - the denominator trap quantified.

---

# Calibration v0.6 integration: session recovery after the lanes

Lanes integrated since v0.5 (details in the addenda above):
persona_population 93.6 cross-check to 98.3 measured-against-official
(UN WPP x Eurostat x World Bank), joint_consistency 100 invariant
cross-check to 85.3-85.7 measured against OPeRA held-out users,
device_identity 91.7 to 98.25 (realized mix on StatCounter target,
evidence stays market 0.95, CrUX held-out not collected),
dwell_scroll 89.5 old basis to 89.2-89.4 on the harder basis with
six OPeRA held-out scroll parts, touch sub-score 93.3 vs BrainRun
held-out (printed in motor detail, not folded into the motor
headline), mixture_priors 85 magic constant to 84.8 TV-derived with
a self-measurement fit path.

Regression to recover: session_shape 90.3 (v0.5) to 87.0 (seed 42,
4000/site) after the lanes. Diagnosis: commerce duration median
53s to 48.7s and content 8.3s to 6.8s, while single share, pages
mean, funnel and GA4-engaged (0.677) were unchanged. Causes: the
device mix shifted toward phone (dwell multiplier 0.84 vs desktop
1.32) and OPeRA scroll is shallower, which lowers the article/
product words-seen dwell floor. The median session is an
engaged-multi 2-page visit, so its duration is landing dwell plus
inter-hit gap.

Recovery chosen, measured against alternatives on 5 seeds
(42/1/7/123/2026, 4000/site): engaged-multi idle chance +0.05
gated by deepTailMult (commerce/content full, saas/booking +0.015)
plus content dwellMult 0.88 to 0.94. The scored duration clock is
sparse-hit (last hit minus first hit) and includes inter-hit gaps,
so gap recalibration restores the median without inflating page
dwell. Rejected: engaged-multi dwell +12% scored similarly
(composite mean 87.90 vs 87.92) but pushed article dwell median to
89s, outside the 35-85s behavioural band; commerce bounceShare
0.40 to 0.37 raised session but widened the printed GA4-engaged
gap (0.677 to 0.700) and cost funnel. Phone dwell multiplier
0.84 to 0.92 was net positive but weakens the Contentsquare
desktop/mobile session-time ratio the multiplier encodes.

Before/after, seed 42: session_shape 87.02 to 91.93, composite
87.7138 to 88.5781, commerce duration median 48.7s to 55.6s (OTTO
held-out 76.2s, REES46 69s), mean 348.5s to 366.0s (OTTO 382.8s),
content median 6.8s to 8.8s (Adressa held-out 9s), mean 202.3s to
218.2s (223.6s). Other layers seed 42: funnel 97.69 to 97.34,
dwell_scroll 89.32 to 89.44, joint 85.29 to 85.24, persona/device/
motor/typing/mixture unchanged. Five-seed means: composite 87.41
to 87.92, session 87.34 to 90.28, funnel 97.54 to 97.40, dwell
88.94 to 88.85, joint 84.87 to 84.97 - net positive, no layer
broken. n=20000/site seed 42 composite 88.07, session 90.89, so
88.58 is not a seed-42 artifact; device scores 95.84 at that n
(realized-mix sampling), printed here rather than hidden.

Remaining gaps, printed not fitted: commerce duration median
55.6s still under OTTO 76.2s, single share 0.380 vs 0.330, pages
mean 3.95 vs events 4.74 (unit distance), GA4-engaged 0.677 above
the 0.54-0.61 retail band (denominator), content scroll mean
0.502 vs media row 0.614, motor 81.2 with touch 93.3 not folded
in, mixture evidence ceiling is vendor-definition TV 0.26.

## Saturation (final phase, 2026-12-14)

Parameter tuning under current public evidence is saturated:
best five-nudge stack +0.147 composite on five-seed mean (below
the 0.3 threshold), motor fit-split sweeps within 0.11 points of
base, mixture ceiling arithmetic 86.15 by midpoint gaming
(rejected), coverage-adjusted composite 89.50 printed not folded.
Full attempt table, room decomposition, fresh source sweep and
breaking paths: docs/SATURATION.md. Headline stays v0.6.0
88.5781 seed 42, five-seed mean 87.9178.
