# Remaining rooms audit (v0.4.0 baseline, 2026-12-14)

Composite at audit start: 82.9985 (`computeTrust`, seed 42,
4000 sessions/site). Room per layer in composite points:
weight x (100 - evidenceMultiplier x score), decomposed into
score gap weight x (100 - score) plus evidence tax
weight x score x (1 - multiplier). Ranked by total room.

| Rank | Layer | Weight | Score | Evidence | Room (pts) | of which evidence tax | Held-out source to break it |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | session_shape | 0.18 | 82.4 | held-out-raw 1.00 | 3.16 | 0 | session lane (in flight at audit time) |
| 2 | persona_population | 0.12 | 93.6 | cross-check 0.80 | 3.01 | 2.25 | ITU DataHub internet use by age/sex (real internet users, but CC BY-NC-SA IGO) reweighting UN WPP population (CC BY); more Nemotron SEA countries as they appear. Tax is the room: Nemotron is synthetic census, not measured internet users, and the real source is non-commercial. |
| 3 | motor | 0.12 | 81.1 | academic 0.97 | 2.56 | 0.29 | motor lane (in flight at audit time) |
| 4 | dwell_scroll | 0.16 | 89.3 | academic 0.97 | 2.14 | 0.43 | OPeRA (CC BY 4.0, 692 shopping sessions, 51 users, scroll_detail with position/distance) for raw scroll; Baidu-ULTR SERP scroll/dwell after terms check. Chartbeat backtracking raw data is not public. |
| 5 | mixture_priors | 0.06 | 85.0 | cross-check 0.80 | 1.92 | 1.02 | No open labeled production bot-share dataset found: vendor reports define the denominator differently, Cloudflare Radar is CC BY-NC, Web Bot Detection (CC BY-NC-SA) is balanced lab sessions, not a share. Honest upgrade is own-site labeled logs via the importer, not a public prior. |
| 6 | device_identity | 0.12 | 91.7 | market 0.95 | 1.55 | 0.55 | CrUX form_factors (CC BY 4.0, BigQuery country tables + device_summary): Chrome page-load device mix per origin, held-out origins possible; still Chrome-only and load-weighted, not session share. |
| 7 | joint_consistency | 0.06 | 100 | cross-check 0.80 | 1.20 | 1.20 | Pure evidence tax: internal invariants only. OPeRA (CC BY 4.0) joins persona + scroll + click + input in real shopping sessions; small (51 users) and shopping-only, but it is a real joint check. |
| 8 | funnel | 0.10 | 92.5 | held-out-raw 1.00 | 0.75 | 0 | REES46 / RetailRocket validation-only cross-checks (session lane). |
| 9 | typing | 0.08 | 93.9 | academic 0.97 | 0.71 | 0.23 | KLiCKe CC BY 4.0 composition logs for correction ecology (done, see below); Aalto ITE mobile typing (CC BY, 7.3 GB) still open for the mobile sub-layer. |

## Why typing was implemented first despite rank 9

Printed room understates typing twice. First, the 93.9 score is an
IKI/hold KS distance and was blind to correction ecology: shipped
bursts were capped at 4 chars by construction, burst>=5 share was
0 against a real composition value near 20%, and within-burst
backspacing ran at machine-gun pace (95ms vs real 135-139ms).
Second, correction parameters rested on Aalto research/
noncommercial terms, a license blocker for commercial
redistribution that no composite point measures. It was also the
top fix not overlapping the motor/session lanes.

Implemented: KLiCKe fit/held-out correction ecology (242/118
writers), two-component burst mixture with revision deletions,
pause structure and backspace hold refit, pooled-share estimand in
trust detail. Numbers in docs/CALIBRATION.md addendum and
data/typing-correction-targets.json. Typing score formula and
composite contribution deliberately unchanged (7.2866): ecology
distances are printed, not folded into the score, until a scoring
revision is decided with the other lanes.

## Self-doubt

Ranking is only as honest as the weights and multipliers, which are
disclosed judgments, not measurements. Evidence-tax room (persona,
joint, mixture) cannot be collected by parameter tuning; it needs
better evidence or a scoring-model decision, and upgrading a tier
without the data to back it would be inflation. Persona and
mixture sources above carry non-commercial terms, so their room
may be legally uncollectable for a commercial package; the path
that breaks them cleanly is consenting own-site/panel data.
