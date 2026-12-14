# Measuring other sites: what public tools can and cannot see

Short answer: yes, there are tools to measure other sites, but they
measure aggregates. Nobody outside a site's owner can see that site's
raw mouse, scroll or keystroke traces; those exist only in the owner's
own analytics (GA4, Clarity, Hotjar, FullStory). Public tools give
form factor, performance distributions, device/browser shares and
category engagement. That is exactly what this simulator fits to.

## Public measurement sources anyone can use

| Tool | What it measures on other sites | Access | Terms |
| --- | --- | --- | --- |
| Chrome UX Report (CrUX) API | per-origin Core Web Vitals p75 + histograms, by form factor (PHONE/DESKTOP) | free Google Cloud API key | CC BY 4.0 |
| CrUX BigQuery dataset | same, bulk, monthly, all origins | Google Cloud project | CC BY 4.0 |
| Cloudflare Radar | traffic/device/bot aggregates, country and category cuts | public web + API | CC BY-NC, cross-check |
| StatCounter GlobalStats | device/browser/OS page-view shares by country | public web, CSV download | CC BY-SA 3.0 |
| HTTP Archive | page composition: weight, requests, tech usage | BigQuery public dataset | attribution |
| Similarweb / Semrush | category traffic and engagement estimates where publicly reported | public pages limited; full data paid | vendor terms, cite aggregates only |
| Contentsquare / Hotjar / FullStory benchmarks | industry scroll, rage/dead clicks, session duration, pages/session | published reports | cite aggregates with attribution |
| Imperva / DataDome / Akamai / HUMAN reports | bot-share and attack-mix aggregates | published reports | cite aggregates with attribution |

Implemented here:

```bash
# CrUX for any origin (needs your free key; fails gracefully without)
node src/cli.js fit --crux https://example.com --crux-key $CRUX_API_KEY

# StatCounter snapshot ships in data/statcounter-snapshot.json (CC BY-SA)
node src/cli.js sources   # prints docs/DATA-SOURCES.md
```

## Fitting to your own site aggregates

Export aggregates from GA4, Microsoft Clarity, Hotjar or FullStory and
reshape to a CSV. Two shapes work: metric,value rows, or one header row
plus one data row. Percents ("42%") and durations ("3:02") parse.

```csv
metric,value
sessions,12000
pages_per_session,5.1
average_session_duration,3:02
bounce_rate,42%
scroll_depth,0.55
mobile_share,63%
rage_click_rate,0.04
```

```bash
node src/cli.js fit --csv my-aggregates.csv --site commerce
```

Recognized metrics (aliases in src/importers.js): sessions,
pagesPerSession, sessionDurationSec, bounceRate, singlePageShare,
scrollDepth, conversionRate, cartRate, rageClickRate, deadClickRate,
mobileShare, desktopShare, tabletShare, humanShare, botShare,
goodBotShare, badBotShare, aiAgentShare, labeledSessions,
requestsPerHumanSession, requestsPerGoodBotSession,
requestsPerBadBotSession, requestsPerAiAgentSession.

## Fitting the bot mixture to your own labeled traffic

No public labeled production bot-share dataset exists: vendor
reports (Imperva network traffic, DataDome post-CDN requests,
Cloudflare HTML requests) define the denominator differently and
disagree with each other by total-variation 0.26. The realistic-web
preset is therefore a prior between them, scored by its measured
distance to each. To replace the prior with your site's evidence,
label sessions on a site you own (defense verdicts, known-bot
lists, manual audit sample) and export kind shares:

```csv
metric,value
human_share,70%
good_bot_share,10%
bad_bot_share,18%
ai_agent_share,2%
labeled_sessions,5000
```

`fit --csv` then returns a full mixture (`adjustments.mixture`):
kind shares shrunk toward the realistic-web prior by labeled count
(Dirichlet, prior strength 200 equivalent sessions), binomial
standard errors per kind, and within-kind class splits kept at
preset proportions and labeled as prior. If your shares are
request-weighted, add requests_per_human_session /
requests_per_good_bot_session / requests_per_bad_bot_session /
requests_per_ai_agent_session and they convert to session shares
(session share is proportional to request share divided by
requests per session); without them the fit warns that
deep-crawling kinds are overweighted instead of silently treating
requests as sessions. Programmatic entry:
`fitMixtureToLabeledShares(kindShares, { labeledCount, denominator,
requestsPerSession })`.

The fit returns bounded adjustments (page budget scale, bounce share,
dwell scale, scroll depth delta, device base, human share) with the
reasoning per knob. Rage/dead click rates are recorded as a frustration
cross-check; the sim models misclick recovery, not your site's broken
elements, so no knob is fit to them.

Privacy rules for your export: aggregates only, suppress small cells
(under about 20 sessions), never export per-user identifiers or
fingerprints. The importer neither needs nor accepts them.

## What public tools cannot measure

- Raw mouse paths, scroll kinematics, keystroke timing on someone
  else's site: owner-only via their analytics. Academic datasets and
  literature parameters are the public substitute (docs/DATA-SOURCES.md).
- True human/bot split on a specific site: vendor reports give ranges
  under different definitions; your own logs plus a defense's labels
  are the only site-specific answer, and both are biased.
- Intent and persona traits: inferred, never directly measured at
  population scale. Treat persona layers as priors with cross-checks.
