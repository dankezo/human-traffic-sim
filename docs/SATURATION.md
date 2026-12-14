# Saturation report (final phase, 2026-12-14)

Verdict: SATURATED on the frozen v0.6 scoring basis. Composite stays
88.5781 (seed 42, 4000 sessions/site; five-seed mean 87.9178). No
v0.7.0 bump, no new zip: every behavioral gain found in this phase is
below the 0.3 composite meaningfulness threshold on multi-seed mean,
and the larger numbers available are scoring redefinitions or
tradeoffs against printed-but-unscored gaps, which this project does
not count as gains. The v0.6.0 zip is unchanged
(sha256 90a5635857ad20ceb6ff2a60c077f3e166d2b5d748db27836071cdd6c22df29a,
227899 bytes); this report and the DATA-SOURCES sweep rows are tree
documentation ahead of that zip, behavior identical.

## Remaining rooms, decomposed

Room = weight x (100 - evidenceMultiplier x score), split into score
gap weight x (100 - score) plus evidence tax
weight x score x (1 - multiplier). Composite points.

| Layer | Score | Weight | Evidence | Room | Score gap | Evidence tax |
| --- | --- | --- | --- | --- | --- | --- |
| motor | 81.2 | 0.12 | academic 0.97 | 2.548 | 2.256 | 0.292 |
| dwell_scroll | 89.4385 | 0.16 | academic 0.97 | 2.119 | 1.690 | 0.429 |
| mixture_priors | 84.8 | 0.06 | cross-check 0.80 | 1.930 | 0.912 | 1.018 |
| session_shape | 91.9297 | 0.18 | held-out-raw 1.00 | 1.453 | 1.453 | 0 |
| joint_consistency | 85.2421 | 0.06 | academic 0.97 | 1.039 | 0.885 | 0.153 |
| typing | 93.9 | 0.08 | academic 0.97 | 0.713 | 0.488 | 0.225 |

Total room across all nine layers is 11.42 points; the six rooms
above hold 9.80 of it. The rest is persona/device/funnel evidence
tax and small score gaps. Collecting room now requires either new
evidence (better datasets, own-site labels) or chasing held-out
noise. Parameter tuning inside the current evidence is exhausted,
as measured below.

## Attempts this phase, each quantified

Multi-seed protocol for behavior sweeps: seeds 42/1/7/123/2026,
4000 sessions/site, scratch copies, base five-seed composite mean
87.9178 (session 90.28, funnel 97.40, dwell 88.85, joint 84.97).
Deltas are five-seed mean composite unless stated.

### Dwell / session / joint parameter sweeps

| Attempt | Delta | Reading |
| --- | --- | --- |
| content scrollDepthAdd 0.34 to 0.44 | +0.012 | content scroll mean 0.504 to 0.512 vs media row 0.614; bounce fleeting pages dominate the mean and barely respond |
| same + content dwellMult 0.94 to 0.90 | -0.035 | dwell part gains, content duration median falls 7.13s to 6.84s (five-seed) away from Adressa; compensation overshoots |
| content scrollDepthAdd 0.52 + dwellMult 0.86 | -0.091 | same trade, worse |
| fleeting bounce scrollKeep 0.03-0.10 to 0.10-0.30 | +0.030 | content scroll 0.504 to 0.516, commerce scroll stays in band; prior-only justification, no direct fleeting-scroll dataset |
| commerce exitHazardAdd 0 to -0.02 | +0.032 | pages 4.03 to 4.16 toward OTTO events 4.74 / market 5.1, joint +0.45, funnel -0.34 |
| commerce exitHazardAdd 0 to -0.04 | -0.181 | pages 4.29, funnel -1.06 eats the session/joint gain |
| content exitHazardAdd 0.06 to 0.03 | +0.012 | content pages 2.65 to 2.72 toward Adressa fit 2.79 / held-out 2.77; session +0.40, dwell -0.40 (market pages 2.5) - a wash between two targets |
| content exitHazardAdd 0.06 to 0 | -0.238 | content pages 2.80, dwell pages part collapses |
| commerce search_task weight 1.1 to 1.3 | +0.058 | joint 84.97 to 85.85; multi-page search share 0.286 to 0.305 vs OPeRA Amazon 0.459 |
| commerce search_task weight 1.1 to 1.6 | +0.096 | joint 87.18, funnel -0.39; all-session search share already 0.215 at base (seed 42) vs market search usage 16% (Luigi's Box, 4000 stores) to 24% of visitors (Constructor, 113 retail sites) - raising it chases Amazon-marketplace shape against generic-retail evidence, rejected on evidence, not on score |
| persona dwellScaleMult sigma 0.38 to 0.50 | -0.101 | joint +0.40 (duration dispersion toward OPeRA sd log duration), session -0.52; same wall as the v0.6 sigma 0.60 experiment |
| commerce bounceShare 0.40 to 0.37 | +0.162 | largest single gain, rejected: single share 0.379 to 0.352 toward OTTO test 0.33 but GA4-engaged 0.677 to 0.700, further above the retail band 0.54-0.61, and OTTO train single share is 0.39 - this trades a printed unscored gap and the fit split for held-out score. Previously rejected in v0.6 for the same reason; re-measured, same verdict |
| best stack (content scroll 0.44 + fleeting keep + commerce exit -0.02 + search 1.3 + content exit 0.03) | +0.147 mean, +0.318 seed 42 | below the 0.3 threshold on the multi-seed mean; five prior nudges each selected on the scored held-out composite is multiple-comparisons overfitting at exactly the noise scale (seed-42 alone overstates the gain 2.2x). Not shipped |

Structural dwell ceilings, arithmetic not opinion: the two under-15s
parts score sim 0.3819 against Chartbeat 0.55 (part 0.580) and
Adressa activeTime 0.342 (part 0.900). Moving sim to the midpoint
0.446 scores 0.740 + 0.740 = the same sum; the definitions disagree
and no dwell distribution collects both. That pair alone caps dwell
0.435 composite points below perfect. Commerce pages (0.775 part,
0.232 room) is capped by OTTO events-vs-pages unit distance and the
funnel cost measured above. OPeRA gap median part 0.823: sim pause
median 1598ms matches the OPeRA fit split 1591ms; held-out is
1357ms (18 users). Tuning to the held-out number would be
contamination, so the 0.183 room stays.

Session ceiling: OTTO train head single share 0.39 / duration median
47.3s vs test head 0.33 / 76.2s. Sim sits at 0.379 / 55.2s
(five-seed), between the two heads. The heads disagree more than
sim disagrees with either; chasing the test head is chasing
head-of-file nonstationarity. REES46 validation (single 0.339,
median 69s) agrees sim is slightly bounce-heavy and fast, which is
why bounceShare 0.37 scores - and why its GA4 cost matters.

Joint ceiling: search share part 0.600 is the largest drag and is
dataset shape (Amazon marketplace, desktop, graduate students), not
generic commerce; market evidence above says base sim is already at
or above generic search usage. Duration-pages corr 0.723 vs OPeRA
0.601 and sd log duration 1.229 vs 1.725 need duration dispersion
that session_shape punishes (sigma experiments, twice negative).

### Motor sweeps (fit split first, held-out second)

Cached AdSERP/SapiMouse segments, identical extractor, 8000
distance-matched sim segments per dataset. Base rerun: fit mean
81.51, held-out mean 81.07 (stored headline 81.2 at larger n).

| Attempt | Fit mean | Held-out mean | Reading |
| --- | --- | --- | --- |
| base | 81.51 | 81.07 | - |
| peak homing frac up (explore 0.05 to 0.12, direct 0.35 to 0.45) | 81.19 | 80.95 | tPeak medians move toward real, KS shape worsens |
| exploreShare 0.45 | 81.00 | 80.52 | SapiMouse gains, AdSERP loses more |
| exploreShare 0.65 | 81.18 | 81.03 | mirror image; mixture-vs-pure-task ceiling confirmed again |
| explore corrections up | 81.36 | 81.39 | held-out +0.32 with fit -0.15: selecting on held-out, not shipped |
| homing medians down (1000/450 to 850/380) | 81.62 | 81.14 | only fit-positive config, +0.11 fit / +0.07 held-out, inside rerun noise (base stored vs rerun differs 0.13) |
| homing medians up | 81.13 | 80.86 | - |
| peak frac + corrections | 81.05 | 81.04 | - |

No config beats base fit by more than 0.11 motor points (0.013
composite). Motor mouse is saturated under mixture scoring: the
regime-conditional held-out mean is 83.95, so about 2.75 motor
points of the gap is the price of one mixture serving two tasks,
not parameter error. Bogazici and Behaviour Biometrics (both
CC BY 4.0) file downloads retried this phase: still Cloudflare 403
challenge from the build network (Mendeley public-files URL, range
request). That blocker, not modeling, gates a third motor dataset.

### Mixture preset optimization (rejected as gaming)

Score is 100 x (1 - mean TV to Imperva and DataDome kind shares).
Current preset (human 0.55, good 0.15, bad 0.28, agent 0.02) scores
84.8. The TV-minimizing midpoint preset (0.602 / 0.1145 / 0.277 /
0.0065) scores 86.15, the arithmetic ceiling given vendor-to-vendor
TV 0.277. That is +1.35 mixture points, +0.065 composite, for
moving the prior to the exact midpoint of two request-share
denominators - while the preset is a session-share prior and
denominator conversion pushes human share up, not to the midpoint.
Rejected. Fresh vendor numbers do not move the evidence: Imperva
2026 Bad Bot Report (2025 data) is again human 47 / good 13 /
bad 40; DataDome 2026 is again 73.4 / 9.9 / 15.4 / agent 1.3.
Cloudflare Radar human share is 47% of HTML requests (Dec 2025)
but 36% HTML vs 60.5% all-HTTP in Oct 2026 - a 24-point denominator
swing inside one vendor, which is the mixture ceiling in one line.
Evidence tax 1.018 of the 1.930 room is uncollectable from public
priors; the self-measurement importer remains the only upgrade.

### Scoring-revision candidates (measured, not folded)

Two sub-scores are measured on held-out users but printed outside
the headline: BrainRun touch 93.3 (731 held-out users, CC0) and
KLiCKe correction ecology. Folding them in by coverage would raise
the composite without any behavior change in this phase, so the
headline basis stays frozen for version comparability and the
coverage-adjusted number is printed here instead:

- Motor coverage-adjusted: touch weight = StatCounter phone+tablet
  share 0.6165, mouse 0.3835. Score 0.3835 x 81.2 + 0.6165 x 93.3
  = 88.66 (sim realized touch click share 0.624 commerce / 0.622
  content, seed 42, consistent). Delta +0.868 composite.
- Typing ecology sub-score, same share/relErr part formulas as
  other layers, sim long-text vs KLiCKe held-out writers:
  backspace share 0.979, burst mean 0.915, burst>=5 0.931,
  pre-pause 0.962, within-burst IKI 0.950, post-pause 0.971,
  backspace hold 1.000, burst-distribution 1-TV 0.920 (TV 0.080).
  Mean 95.36. Fit-split-vs-held-out ceiling under the same formula
  is 96.45, so the formula is lenient relative to the KS-based
  typing headline 93.9; equal-half fold gives 94.63, delta +0.057
  composite.
- Coverage-adjusted composite: 88.5781 + 0.868 + 0.057 = 89.50.

89.50 is the honest number if the question is "how well are the
measured surfaces covered"; 88.58 remains the headline because
changing the ruler in the final phase, in the direction that
raises the score, is exactly the move the frozen basis exists to
prevent. A future major version may adopt the coverage basis with
both numbers printed for one release.

## Fresh opportunity sweep (2026-12-14)

Four source classes per room, as before. New since v0.6 sweeps:

| Source | Room | Terms / access | Verdict |
| --- | --- | --- | --- |
| OpenEdition Digital Journeys (Dec 2024 + Dec 2025 sessions, parquet) | session, dwell, joint | Etalab Open License 2.0 | Real and open, but scholarly-library navigation with automated-session heuristics already applied; a third content archetype check, not a fit target for commerce/content rows. Best remaining session validation candidate |
| UserArena (Alibaba et al., 64729 shopping trajectories, scroll 38.3% of actions) | session, joint, dwell | non-commercial research only, dataset still marked planned | License bars commercial-package parameters; scroll action share is a useful printed cross-check only |
| Mintlify agent-traffic (Nov 2026) | mixture | MIT classifier + UA/header dataset | No traffic shares; improves agent identity realism, not mixture priors. Candidate for actor UA realism in a future version |
| EyeMouseMap (2024, 55 lab + 30 remote, visual search) | motor | CC BY 4.0 (Zenodo) | Lab point-target search on maps; third task shape, would widen the mixture-vs-task ceiling rather than raise the score honestly |
| BKSDA mobile keystroke (Dec 2026, 50 users, tablet, fixed password) | typing | DOI deposit planned, not yet downloadable | Fixed-text tablet password; mobile free-text typing remains unmeasured |
| IKDD / EmoSury / Buffalow keystroke sets | typing | mixed, small (39-124 users) | Below KeyRecs/KLiCKe/Aalto scale already fitted; no new estimand |
| UCI Online Shoppers | session, funnel | license now shown CC BY 4.0 on archive-beta (was unexposed) | Single-store sessions, pages median 20 - validation outlier, already cross-checked; license upgrade noted |
| AskFirstAI antifraud telemetry (605915 labeled sessions) | mixture, joint | commercial, EUR 5500 archive / EUR 800-4500 per month | Real labeled production data exists but is paywalled; breaks the free-100% constraint |
| Datoric computer-use traces (250k traces) | motor, joint, typing | commercial license, gated sample | Same paywall verdict |
| Comscore panel via Princeton Accelerator | session, persona, dwell | consortium, USD 20-30k per country-year | Same paywall verdict; the definitive panel source if budget ever exists |
| Constructor / Luigi's Box search usage | joint | published aggregates | Used above to reject search-share chasing: 24% of visitors (Constructor) / 16% of customers (Luigi's Box) vs sim 21.5% all-session |
| Imperva 2026 / DataDome 2026 / Cloudflare Radar Oct 2026 | mixture | published aggregates | Shares unchanged or denominator-swung; ceiling confirmed |

No fresh source is both license-clean for a commercial MIT package
and measured on the product task at a scale that beats the fitted
splits. That sentence, with the table above, is the saturation
evidence; it is a statement about the public-data frontier in
Dec 2026, not about the sim being indistinguishable (motor AUC
0.64-0.79 and typing AUC 0.726 still separate sim from real).

## Limits and breaking paths, per room

- Motor (2.548 room): structural mixture-vs-task ceiling about
  2.75 score points; Bogazici/Behaviour Biometrics downloads
  Cloudflare-blocked from this network. Break: download from a
  network Mendeley accepts, or a consenting panel on your own twin
  exporting AdSERP-format CSVs (scorer already accepts the format).
  Touch approach time / landing error need a target-aware touch
  dataset; BrainRun has neither.
- Dwell (2.119): definition conflicts (Chartbeat vs Adressa
  under-15, Contentsquare scroll rate vs depth fraction, market
  pages vs OTTO events) cap roughly 0.85 composite points of the
  room arithmetically. Break: own-site scroll/dwell aggregates via
  the fit importer, or OpenEdition as a third content clock.
- Mixture (1.930, mostly evidence tax): no open labeled production
  bot-share dataset; vendor denominators disagree by TV 0.277.
  Break: own-site labeled kind shares (importer shipped), or paid
  labeled telemetry (AskFirstAI-class) if the free constraint lifts.
- Session (1.453): OTTO head nonstationarity + events-vs-pages unit
  distance + GA4 denominator gap. Break: own-site GA4/Clarity
  aggregates, or OpenEdition/UserArena-class session data under
  usable terms.
- Joint (1.039): OPeRA is 51 mostly-graduate Amazon desktop
  shoppers; search share and duration dispersion are its shape,
  not generic commerce. Break: a joint persona+behavior dataset
  beyond one marketplace (Comscore-class panel, paywalled), or
  own-site session exports joined to persona surveys.
- Typing (0.713): IKI/hold headline rests on Aalto transcription
  provenance (research/noncommercial); ecology and digraphs are
  CC BY. Mobile free-text typing unmeasured. Break: Aalto ITE
  mobile subset (CC BY, 7.3 GB, HTTP-range method already proven),
  or BKSDA once deposited - fixed text only.

## Self-doubt

The saturation claim is bounded by the frozen scoring basis and
the public-data frontier; it does not prove composed sessions pass
a real defense or a human judge. The five-seed composite mean
87.92 vs seed-42 88.58 shows about 0.66 points of seed selection
headroom in the headline itself - future reports should lead with
the multi-seed mean. The best rejected stack (+0.147 mean) might
contain one or two genuinely better priors (fleeting scroll depth,
commerce exit hazard) that this phase cannot distinguish from
held-out noise without a fresh validation set; shipping them on
this evidence would be indistinguishable from overfitting, so they
are recorded here for the next evidence-backed version instead.
