# Data sources and calibration targets

Every layer was swept across four source classes before any "unmeasured"
label was allowed: (a) commercial benchmarks/aggregates, (b) public
measurement tools/APIs, (c) academic datasets, (d) self-measurement.
Raw data is bundled only where the license clearly allows it; otherwise
we ship derived aggregate statistics with attribution, or nothing.

| Source | Layer | Statistic used | License / terms | How used |
| --- | --- | --- | --- | --- |
| OTTO recsys dataset | session shape, funnel | visit-split (1800s gap) events/visit, single share, duration, cart/order visit shares; train head n=112405 sessions, test head n=518109 sessions / 958338 visits | CC BY 4.0 (official project/Kaggle metadata); mirror has no license field, raw mirror data not bundled | fit target (train head) + held-out-raw (test head) |
| Contentsquare Digital Experience Benchmarks 2026 | dwell, scroll, pages/session by archetype | industry rows: media 2.5 pages/145s/61.4% scroll, retail 5.1/178s/42.3%, software 4.2/184s/43.2%, travel 5.4/266s/55.1%, all 4.6/182s/46.8% (99B sessions, Q4 2025) | published aggregates, attribution; no raw data | measured-against-market fit target |
| Chartbeat engaged time | content dwell | 55% of pageviews under 15s engaged; median article 40% visitors under 15s | published research, attribution | measured-against-market cross-check |
| NN/g scrolling/attention research | scroll shape | viewing time concentrated in first screenfuls; scan vs read split | published research, attribution | prior shape |
| StatCounter GlobalStats | device/browser identity | Oct 2026 global page-view shares: phone 60.05%, desktop 38.35%, tablet 1.6%; Chrome 68.81%, Safari 16.6%, Edge 5.33%, Firefox 2.56% | CC BY-SA 3.0; snapshot kept in separate share-alike file data/statcounter-snapshot.json | measured-against-market |
| Cloudflare Radar | bot share, device | humans 47% of HTML requests Dec 2025 | CC BY-NC; cross-check only, not bundled beyond the cited aggregate | cross-check |
| Imperva/Thales Bad Bot Report | mixture priors | 2025: human 47%, good bot 13%, bad bot 40% of network traffic | published report, attribution | prior range |
| DataDome bot/agent report | mixture priors | Jul 2025-Jun 2026: human 73.4%, bad bot 15.4%, good bot 9.9%, AI agent 1.3% of customer requests | published report, attribution | prior range |
| Akamai / HUMAN Security reports | mixture priors | AI bot growth rates, API attack shares | published reports, attribution | prior context only (growth, not share) |
| Nemotron-Personas Vietnam/USA | persona population | age/sex/education marginals, n=3000 sampled each via datasets-server rows API | CC BY 4.0 per variant card (verified); synthetic census-grounded, not real people | cross-check |
| Nemotron-Personas France/Germany/Belgium | persona population (EU) | full-population age/sex statistics, pooled n=2216667, age mean 50.69, female 0.5175, via datasets-server statistics endpoint | CC BY 4.0 verified on each dataset card (YAML license + terms section); adults 18+ | cross-check, EU preset fit direction |
| Nemotron-Personas Singapore | persona population (SEA bound) | full-population n=148000, age mean 47.4, female 0.509 | CC BY 4.0 verified on dataset card | upper-bound cross-check only; high-income outlier, not fitted to sea preset |
| GA4 engagement benchmarks / Contentsquare definitions | session shape | GA4 engaged = over 10s or key event or 2+ views, retail engaged share about 0.54-0.61; Contentsquare session timeout 30 min after last event, retail single-page bounce 0.375-0.617 by channel, desktop/mobile session 5m07s vs 2m19s | published aggregates and vendor docs, attribution | segment model + device effect + both-clocks reporting |
| UCI Online Shoppers | commerce funnel | 12330 sessions, revenue share 0.155, pages median 20, duration median 680s | UCI API exposes no license field for id 468; DOI 10.24432/C5F88Q | offline cross-check only, nothing bundled |
| WebQAmGaze | reading dwell | multilingual eye-tracking-while-reading, 600 participants; repo LICENCE verified CC BY 4.0 | CC BY 4.0 (repo licence file) | fitted v0.4, see fixation subset row below |
| Dhakal et al. 2018 | typing | backspace share about 6.3%, WPM distribution | published research | literature-checked |
| Aalto 136M keystrokes | typing | IKI/hold/backspace/digraph distributions, 192-participant HTTP-range subset of the 1.57 GB archive, split 128 fit / 64 held-out typists | free for research and non-commercial use with attribution (project page); derived parameters shipped with attribution, commercial users should re-derive or seek permission | measured-against-academic fit + held-out (v0.3) |
| KLiCKe corpus (Tian et al. 2025) | typing correction ecology | essay composition keystroke logs, systematic sample 360 of 4992 writers range-fetched from official WritingTask.zip, split 242 fit / 118 held-out writers: backspace share fit 0.114 held-out 0.104, burst mean 4.21/3.90, burst>=5 21.5%/19.4%, pre/within/post pause medians 506/135/315ms | CC BY 4.0 per The Learning Agency datasets page; derived aggregates only in data/typing-correction-targets.json, no raw bundled | correction ecology fit + held-out validation; replaces Aalto transcription as correction target, Aalto kept as IKI/hold score provenance + cross-check |
| SapiMouse | motor | click-terminated segment MT/t_peak/path/submovements/hold, 120 users, split 80 fit / 40 held-out | code Apache-2.0; data page states no formal data license; nothing bundled or re-hosted, derived aggregates with attribution | measured-against-academic fit + held-out (v0.3) |
| Balabit Mouse Dynamics Challenge | motor | unguided RDP admin segments, 10 users | no license file in repo; README invites research use with citation; nothing bundled | cross-check only (v0.3) |
| Bogazici mouse dynamics | motor | 24 users, 2550 h free usage | CC BY 4.0 verified via Mendeley Data API (data_licence field, DOI 10.17632/w6cxr8yc7p.2); split-zip total 4.87 GB | documented; file download blocked by Cloudflare challenge from build network 2026-12-14, retry from another network is the path to break |
| CMU Killourhy-Maxion keystroke benchmark | typing | password IKI/hold/rollover, 51 subjects x 400 reps | no explicit license found on benchmark page; nothing bundled | cross-check only (v0.3) |
| BrainRun touch | touch | tap/swipe dynamics, 2218 users | CC0 per paper (Data 2019, DOI 10.5281/zenodo.2598135, gestures zip 265 MB) | FITTED 2026-12-14: gestures zip downloaded, 2192 users split 1461 fit / 731 held-out, tap contact + swipe duration/peak velocity in data/touch-targets.json, held-out touch sub-score 93.3 printed in trust detail |
| EB-NeRD | content engagement | news recommendation behavior | terms verified v0.4: research only, commercial results barred, gated | not used, see row below |
| Chrome UX Report (CrUX) | form factor, Core Web Vitals | per-origin p75 + histograms via API; BigQuery bulk | CC BY 4.0; API needs free Google Cloud key | importer implemented (fit --crux), graceful no-key failure; form-factor held-out not collected post-v0.5: BigQuery needs a Google Cloud project, API needs a key, neither in build environment |
| HTTP Archive | page composition | page weight/request composition | public dataset, attribution | documented in MEASUREMENT-SOURCES, not yet fitted |
| Similarweb / Semrush category data | category engagement | category traffic/engagement where publicly reported | vendor terms; public aggregates only with attribution | documented, not bundled |
| GA4 / Microsoft Clarity / Hotjar / FullStory aggregates | own-site fit | sessions, pages/session, duration, bounce, scroll depth, rage/dead clicks | operator's own data | aggregate CSV importer (fit --csv) |
| Adressa news dataset | content session shape, active dwell | fit day 2017-01-02: 117304 sessions, pages mean 2.79, single 0.442, duration mean 208s median 14s, activeTime under-15 0.368; held-out day 2017-01-05 first 500k events: 180529 sessions, pages 2.77, single 0.480 censored, duration mean 223.6s, active under-15 0.342 | CC BY-NC-SA 4.0 non-commercial (NTNU reclab page); derived aggregates only, raw not bundled; commercial redistribution needs own check | fit + held-out validation (v0.4) |
| MIND Microsoft News | content clicks/session, return gaps | MINDsmall train/dev 50000 users each; held-out clicks/session mean 1.631, single-impression share 0.938, return gap median 2.52h censored (train 16.83h) | Microsoft Research License Terms: research only, no distribution; derived aggregates only | cross-check + return-gap prior (v0.4) |
| WebQAmGaze fixation subset | reading dwell, fixated words | English 140 participants split 70/70; held-out fixated word share 0.435, TRT/word median 89ms | CC BY 4.0 repo LICENCE verified | measured-against-academic fit + held-out (v0.4) |
| EB-NeRD | content engagement | 1.1M users, 37M impressions, read terms only | Ekstra Bladet general license: research only, commercial exploitation including results violates, gated form | not used; path: written permission or research-only fork |
| Coveo SIGIR eCom | commerce sessions | 36M events, terms read only | research/educational, form-gated terms | not downloaded; path: form under research terms |
| RetailRocket / YOOCHOOSE / Diginetica | commerce sessions | license sweep only | CC BY-NC-SA / CC BY-NC-ND / no explicit license | validation-only candidates; OTTO CC BY covers commerce held-out |
| REES46 multi-category store | commerce session shape, funnel cross-check | Oct 2019 head interior sessions n=1239205: events mean 4.73 median 2 p90 11, single 0.339, duration median 69s, add-to-cart session share 0.062, purchase 0.068 | publisher free use with attribution (dataset page + REES46 Marketing Platform); Kaggle license field copyright-authors; derived aggregates only | validation-only cross-check v0.5, never fitted |
| GA4 engagement benchmarks (Siege Media / ConvRadar / Databox) | session shape GA4 gap | ecommerce engaged median 0.544 / 0.603 / 0.639; SaaS 0.466 | published aggregates, attribution | denominator cross-check v0.5, printed not fitted |
| Market funnel benchmarks (Dynamic Yield / Littledata / Baymard) | commerce funnel | session to add-to-cart 5-8%, checkout started 3-4.5%, order 1.4-2.9%, cart abandonment 70.22% | published aggregates, attribution | denominator cross-check v0.5 |
| Booking.com multi-destination trips | booking archetype | reservation sequences, at least 4 per trip | non-commercial terms | not usable for session shape, documented v0.5 |
| OpenEdition Digital Journeys | content/search sessions | Dec 2024/2025 session parquet, scholarly library | Etalab Open License 2.0 | future cross-check candidate, not fitted |
| OPeRA (Wang et al. 2025) | dwell, scroll | 692 Amazon shopping sessions, 51-54 users, 19217 scroll actions with scroll_detail position/distance + window size; user split fit 35 / held-out 18: scrolled per-user mean 0.737/0.815, bursts 6.11/5.66, gap median 1591/1357ms, delta median 0.341/0.315 viewport, up share 0.238/0.237, max depth median 1.92/1.89 screenfuls | CC BY 4.0 (NEU-HAI/OPeRA Hugging Face card, arXiv:2506.05606); derived aggregates only in data/scroll-device-targets.json, no raw bundled | scroll fit + held-out validation (post-v0.5 lane); desktop Chrome shopping only, no page height so screenful estimands |
| antiRea farm traces (example case study) | session shape regression | simulated personas on a record surface | operator's own data | example only; never a core calibration target, never in defaults |

## Definition caveats that change numbers

- Bot share: Imperva counts network traffic, DataDome counts customer
  requests after CDN filtering, Cloudflare Radar counts HTML requests.
  Human share 47% vs 73% is mostly definition, not disagreement about
  reality. Mixture presets are priors inside that range.
- Session: OTTO session ids can span weeks; we split at 1800s gaps into
  visits before comparing. UCI sessions are GA sessions on one store
  with far longer page counts. Contentsquare sessions are vendor-defined.
- Scroll rate (Contentsquare) vs sim depthFraction: similar intent,
  different instrumentation. Engaged time (Chartbeat) is active time,
  sim dwell includes passive reading.
- Page-view shares (StatCounter) vs sim session shares: heavy users
  generate more page views, so device mix differs by unit.
- Nemotron marginals describe the general adult population; the sim
  population is internet users and should skew younger.

## Limits, each with a path to break it

- Motor: measured against SapiMouse held-out users in v0.3; task is a
  guided icon-chase game, not web browsing. Path to break further:
  Bogazici CC BY free-usage download (blocked by Cloudflare challenge
  from the build network) or a consenting self-measurement panel on
  your own twin. Hard limit only for bundling raw data whose terms
  forbid redistribution.
- Keystroke: IKI/hold score measured against Aalto held-out typists
  in v0.3 under research/noncommercial terms (transcription task,
  self-selected volunteers; score provenance only). Correction
  ecology parameters now derive from KLiCKe CC BY 4.0 composition
  logs and digraphs from KeyRecs CC BY 4.0, so shipped typing
  parameters no longer rest on Aalto terms; commercial users should
  still run their own legal check on the whole package.
- Touch raw: BrainRun CC0; gestures zip downloaded and fitted
  2026-12-14 (tap contact, swipe duration/peak velocity; held-out
  users). Approach time and landing error are not in BrainRun and
  remain priors; a self-measurement panel on your own twin is the
  path for those.
- EU persona marginals fitted as cross-check in v0.3 (above). SEA
  remains a labeled prior: Singapore is an outlier for 11 countries.
  Path: Nemotron variants for more SEA countries as they appear, or
  census marginals per country with the same internet-skew caveat.
- CrUX numbers need a free API key or BigQuery project; the importer is
  implemented and fails gracefully without one.

## Motor sweep addendum (2026-12-14)

| Source | Layer | What | License / terms | Status |
| --- | --- | --- | --- | --- |
| AdSERP (Latifzadeh et al. SIGIR 2025) | motor | 47 participants, 2776 real Google SERP trials, mousemove/mousedown/mouseup CSVs, mouse-movement-data.zip 10.1 MB | CC BY 4.0 verified on Zenodo 15236546 record | fit 32 / held-out 15 participants, held-out score 85.1 (v0.4 motor addendum) |
| Behaviour Biometrics (Nnamoko et al. 2022) | motor | 88 users keyboard/mouse/touchscreen, raw JSON per user, Mendeley 10.17632/fnf8b85kr6.1 | CC BY 4.0 verified via Mendeley public API data_licence | metadata open, file download Cloudflare 403 from build network - same blocker as Bogazici |
| GUIDAETA (Lengauer et al. 2025) | motor | >250 users, 716 web IR tasks, 2.35M mouse events, Zenodo 23314867, 401.6 MB | paper CC BY but Zenodo record cc-by-nc-4.0 - discrepancy, treated as NC | swept, not fitted; path: author clarification or NC-only use |
| Attentive Cursor (Leiva & Arapakis 2020) | motor | 2909 subjects transactional search, 150ms mousemove polling, GitLab | paper CC BY; data license in repo not verified (GitLab API rate-limited on check) | swept, not fitted; coarse polling limits segment kinematics |
| BeCAPTCHA-Mouse / ReMouse | motor | 58 users / several hundred MTurk users guided trajectories | no explicit data license found / IEEE DataPort gated | swept, not fitted |
| BrainRun touch | touch | gestures zip 265 MB, Zenodo 2598135 | CC0 (cc-zero on record) | downloaded + fitted 2026-12-14 (scripts/calibrate-touch.py); approach time / landing error remain priors, not in BrainRun |
| Contentsquare 2026 benchmark | motor market | rage clicks 5.3% of retail sessions (secondary reporting) | vendor aggregate, cite with attribution | frustration aggregate only; no market source publishes mouse kinematics |
| Self-measurement panel | motor | consenting users on your own site/twin exporting AdSERP-format CSVs (timestamp,xpos,ypos,event,xpath per participant) | operator's own data, consent required | scorer ready: `calibrate-academic.py --adserp-zip` accepts the format unchanged |

## Persona/joint addendum (2026-12-14)

| Source | Layer | Statistic used | License / terms | How used |
| --- | --- | --- | --- | --- |
| UN DESA World Population Prospects 2024 | persona population | population by single age and sex, medium variant, 2024, VN/US/EU27/SEA-11/world/SG + FR/DE/BE/UK agreement | CC BY 3.0 IGO; derived aggregates in data/persona-joint-targets.json | population base for internet-user reweighting |
| Eurostat isoc_ci_ifp_iu 2024 | persona population | EU27 internet use last 3 months by age band and by education (Y25_64) | published aggregates, Eurostat CC BY reuse policy | measured EU gradient shape + education reweighting; shape transferred to other regions with penetration scaling |
| World Bank WDI IT.NET.USER.ZS/.FE/.MA 2024 | persona population | penetration levels VN 84.15, US 94.69, SEA pop-weighted 76.85, world 71.2; female/male use ratios | CC BY 4.0 (underlying ITU) | non-use scale k per region; female share adjustment |
| Nemotron-Personas full-population statistics | persona population | VN n=1000000, SG n=148000, FR n=916667, DE/UK/US n=1000000, BE n=300000 age/sex/education via datasets-server statistics | CC BY 4.0 per variant card; synthetic census-grounded | education marginals + held-out agreement vs WPP base; SEA has only SG+VN variants, no ID/TH/PH/MY |
| Pew Research 2023 / SingStat 2024 | persona validation | US internet use by age (97/98/96/88); SG residents use by age (18-39 97.84, 40-59 95.95, 60+ 77.28) | published aggregates | held-out shape-transfer validation only, never fitted |
| OPeRA filtered (NEU-HAI) | joint consistency | 527 sessions / 52 users real Amazon shopping, persona surveys + click/input actions; own user-disjoint split fit 34 users, held-out 18 users | CC BY 4.0 (HF card + arXiv:2506.05606); derived aggregates only | joint structure score (corr/slope/dispersion/action mix); dataset split overlaps users, not used for scoring |

## Saturation sweep addendum (2026-12-14)

Fresh four-class sweep for the final phase; full verdicts and
quantified attempts in docs/SATURATION.md. No source below was
fitted; rows record why.

| Source | Layer | Terms / access | Status |
| --- | --- | --- | --- |
| OpenEdition Digital Journeys (Dec 2024 + Dec 2025 sessions) | session, dwell, joint | Etalab Open License 2.0, Nakala parquet | best remaining validation candidate; scholarly-library shape, automated sessions pre-filtered, not a fit target |
| UserArena shopping trajectories (64729 sessions) | session, joint, dwell | non-commercial research, dataset planned | not usable for commercial-package parameters; scroll action share 38.3% cross-check only |
| Mintlify agent-traffic (Nov 2026) | mixture identity | MIT classifier + UA/header dataset | no traffic shares; actor identity realism candidate, not a prior |
| EyeMouseMap (2024) | motor | CC BY 4.0 Zenodo | lab visual-search task; would widen mixture-vs-task ceiling |
| BKSDA mobile keystroke (Dec 2026) | typing | deposit planned | fixed-text tablet password, not downloadable yet |
| AskFirstAI antifraud telemetry / Datoric traces / Comscore panel | mixture, joint, session | commercial (EUR 5500 archive; gated; USD 20-30k/country-year) | labeled production data exists, paywalled; breaks free-100% constraint |
| Constructor / Luigi's Box search usage | joint | published aggregates: searchers 24% of visitors / 16% of customers | used to reject OPeRA search-share chasing; sim all-session 21.5% |
| Imperva 2026 / DataDome 2026 / Cloudflare Radar Oct 2026 | mixture | published aggregates | shares unchanged (47/13/40; 73.4/9.9/15.4/1.3); Cloudflare human 36% HTML vs 60.5% all-HTTP denominator swing |
| UCI Online Shoppers license recheck | session, funnel | CC BY 4.0 now shown on archive-beta | validation outlier only (pages median 20), unchanged use |
| Bogazici / Behaviour Biometrics retry | motor | CC BY 4.0, Mendeley public-files | still Cloudflare 403 challenge from build network 2026-12-14 |
