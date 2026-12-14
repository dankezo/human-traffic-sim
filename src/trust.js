// Composite trust score (v0.2 Phase D).
//
// One overall percentage ONLY as a disclosed weighted composite of
// per-layer measured scores. Evidence tiers carry a multiplier so weaker
// evidence cannot silently count as a pass:
//   held-out-raw 1.00, measured-against-academic 0.97 (real held-out
//   humans, taxed for task mismatch and license limits),
//   measured-against-official 0.97 (official statistics aggregates -
//   UN WPP/Eurostat/World Bank - taxed because the internet-user
//   distribution is a transfer model, not a direct measurement),
//   measured-against-market 0.95, literature-checked 0.85,
//   cross-check/prior 0.80, unmeasured 0.
// Unmeasured layers keep their weight and score 0 - the composite is
// penalized, never flattered. Weights and formulas are published here
// and in docs/CALIBRATION.md; every report prints the layer table next
// to the composite.

import fs from 'node:fs';
import { generatePlan } from './plan.js';
import { MIXTURE_PRESETS } from './actors.js';
import { kindSharesOf } from './importers.js';
import { correlation, mean, quantile, round4, sd } from './stats.js';
import { generatePopulation } from './population.js';

const data = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));

export const EVIDENCE_MULTIPLIER = {
  'held-out-raw': 1.0,
  'measured-against-academic': 0.97,
  'measured-against-official': 0.97,
  'measured-against-market': 0.95,
  'literature-checked': 0.85,
  'cross-check': 0.8,
  unmeasured: 0,
};

export const LAYER_WEIGHTS = {
  session_shape: 0.18,
  funnel: 0.10,
  dwell_scroll: 0.16,
  persona_population: 0.12,
  device_identity: 0.12,
  motor: 0.12,
  typing: 0.08,
  mixture_priors: 0.06,
  joint_consistency: 0.06,
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const relErrScore = (sim, target) => clamp01(1 - Math.abs(sim - target) / Math.max(Math.abs(target), 1e-9));
const shareScore = (sim, target) => clamp01(1 - Math.abs(sim - target) * 2.5);

function humans(plan) { return plan.sessions.filter((s) => s.actorClass === 'human'); }
function sorted(xs) { return [...xs].sort((a, b) => a - b); }

export function computeTrust({ seed = 42, sessionsPerSite = 4000 } = {}) {
  const targets = data('calibration-targets.json');
  const market = data('market-benchmarks.json');
  const statcounter = data('statcounter-snapshot.json');
  const commerce = humans(generatePlan({ seed, sessions: sessionsPerSite, site: 'commerce', region: 'global', mixture: 'human-only' }));
  const content = humans(generatePlan({ seed, sessions: sessionsPerSite, site: 'content', region: 'global', mixture: 'human-only' }));
  const vn = humans(generatePlan({ seed, sessions: 2000, site: 'commerce', region: 'vietnam', mixture: 'human-only' }));
  const us = humans(generatePlan({ seed, sessions: 2000, site: 'commerce', region: 'us', mixture: 'human-only' }));
  const eu = humans(generatePlan({ seed, sessions: 2000, site: 'commerce', region: 'eu', mixture: 'human-only' }));
  const layers = [];

  // 1. Session shape vs held-out raw: commerce vs OTTO test head
  // (visit-split) and content vs Adressa held-out day. Two archetypes,
  // two clocks, parts averaged with equal archetype weight disclosed.
  {
    const t = targets.otto.testHeadHeldOut;
    const pages = commerce.map((s) => s.session.pageCount);
    const dur = sorted(commerce.map((s) => s.session.durationSec));
    const single = pages.filter((p) => p === 1).length / pages.length;
    const commerceParts = {
      singleShare: shareScore(single, t.singleEventShare),
      pagesMedianVsEventsMedian: shareScore(quantile(sorted(pages), 0.5) / 10, t.eventsPerVisitMedian / 10),
      pagesMeanVsEventsMean: relErrScore(mean(pages), t.eventsPerVisitMean),
      durationMedian: relErrScore(quantile(dur, 0.5), t.visitDurationMedianSec),
      durationMean: relErrScore(mean(dur), t.visitDurationMeanSec),
    };
    const a = targets.adressa.heldOutDay;
    const cPages = content.map((s) => s.session.pageCount);
    const cDur = sorted(content.map((s) => s.session.durationSec));
    const cSingle = cPages.filter((p) => p === 1).length / cPages.length;
    const contentParts = {
      singleShare: shareScore(cSingle, a.singleShare),
      pagesMean: relErrScore(mean(cPages), a.pagesMean),
      durationMedian: relErrScore(quantile(cDur, 0.5), a.durationMedianSec),
      durationMean: relErrScore(mean(cDur), a.durationMeanSec),
    };
    const parts = { commerce: commerceParts, content: contentParts };
    layers.push({
      layer: 'session_shape', evidence: 'held-out-raw',
      source: 'OTTO test head 958338 visits (CC BY 4.0) + Adressa held-out day 180529 sessions (CC BY-NC-SA, derived aggregates)',
      score: round4(mean([mean(Object.values(commerceParts)), mean(Object.values(contentParts))]) * 100),
      detail: {
        simSingleShare: round4(single), targetSingleShare: t.singleEventShare,
        simPagesMean: round4(mean(pages)), targetEventsMean: t.eventsPerVisitMean,
        simDurationMedianSec: round4(quantile(dur, 0.5)), targetDurationMedianSec: t.visitDurationMedianSec,
        simDurationMeanSec: round4(mean(dur)), targetDurationMeanSec: t.visitDurationMeanSec,
        contentSimSingleShare: round4(cSingle), contentTargetSingleShare: a.singleShare,
        contentSimPagesMean: round4(mean(cPages)), contentTargetPagesMean: a.pagesMean,
        contentSimDurationMedianSec: round4(quantile(cDur, 0.5)), contentTargetDurationMedianSec: a.durationMedianSec,
        contentSimDurationMeanSec: round4(mean(cDur)), contentTargetDurationMeanSec: a.durationMeanSec,
        adressaKsPages: a.ksPagesVsSim, adressaKsLogDuration: a.ksLogDurationVsSim,
        adressaAucSimpleFeature: a.aucSimpleFeature,
        mindClicksPerSessionHeldOut: targets.mind.devHeldOut.clicksPerSessionMean,
        // Both clocks reported (v0.3): OTTO sparse-hit wall time vs
        // Contentsquare dense-hit retail session time are different
        // estimands; neither is hidden when the other is scored.
        simEngagedMeanSec: round4(mean(commerce.map((x) => x.session.engagedSec))),
        simWallClockMeanSec: round4(mean(commerce.map((x) => x.session.wallClockSec))),
        marketRetailSessionSec: market.contentsquare2026.rows.commerce.sessionSec,
        simGa4EngagedShare: round4(commerce.filter((x) => x.session.ga4Engaged).length / commerce.length),
        ga4RetailEngagedBand: [0.54, 0.61],
        simMultiPageDurationMeanSec: round4(mean(commerce.filter((x) => x.session.pageCount > 1).map((x) => x.session.durationSec))),
        ottoMultiEventDurationMeanSec: round4(t.visitDurationMeanSec / (1 - t.singleEventShare)),
        segmentShares: Object.fromEntries(['fleeting', 'focused_single', 'engaged_multi', 'deep']
          .map((k) => [k, round4(commerce.filter((x) => x.session.segment === k).length / commerce.length)])),
        parts,
      },
      caveat: `${targets.otto.mappingCaveat} OTTO mean 382.8s is sparse-hit wall time (item clicks only, gaps to 1800s); Contentsquare retail 178s is dense-hit vendor session time; sim commerce duration mean sits between the two clocks by design, not fitted to either. Adressa held-out window censors session starts, inflating single share. GA4-engaged share remains above the retail band - a known gap, printed in detail.`,
    });
  }

  // 2. Funnel vs OTTO held-out.
  {
    const t = targets.otto.testHeadHeldOut;
    const cart = commerce.filter((s) => s.session.pages.some((p) => p.type === 'cart')).length / commerce.length;
    const checkout = commerce.filter((s) => s.session.pages.some((p) => p.type === 'checkout')).length / commerce.length;
    layers.push({
      layer: 'funnel', evidence: 'held-out-raw',
      source: 'OTTO test head cart/order visit shares (CC BY 4.0)',
      score: round4(mean([shareScore(cart, t.cartVisitShare), shareScore(checkout, t.orderVisitShare)]) * 100),
      detail: { simCartShare: round4(cart), targetCartShare: t.cartVisitShare, simCheckoutShare: round4(checkout), targetOrderShare: t.orderVisitShare },
      caveat: 'Checkout page visit is not a completed order; UCI revenue share 0.155 is a different session definition, cross-check only.',
    });
  }

  // 3. Dwell/scroll vs market rows + academic held-out (Adressa
  // activeTime, WebQAmGaze fixated share). Duration is scored against
  // the band between dense-hit market and sparse-hit academic clocks:
  // inside the band is agreement with at least one real definition,
  // outside decays by relative distance to the nearer edge.
  {
    const rows = market.contentsquare2026.rows;
    const plans = { content, commerce };
    const bandScore = (sim, lo, hi) => sim >= lo && sim <= hi ? 1
      : clamp01(1 - Math.abs(sim - (sim < lo ? lo : hi)) / (sim < lo ? lo : hi));
    const durationBand = {
      content: [rows.content.sessionSec, targets.adressa.heldOutDay.durationMeanSec],
      commerce: [rows.commerce.sessionSec, targets.otto.testHeadHeldOut.visitDurationMeanSec],
    };
    const parts = {};
    for (const site of ['content', 'commerce']) {
      const h = plans[site];
      const pagesMean = mean(h.map((s) => s.session.pageCount));
      const durMean = mean(h.map((s) => s.session.durationSec));
      const scrollMean = mean(h.flatMap((s) => s.session.pages.map((p) => p.scroll.depthFraction)));
      parts[site] = {
        pages: relErrScore(pagesMean, rows[site].pagesPerSession),
        durationBand: bandScore(durMean, ...durationBand[site]),
        scroll: relErrScore(scrollMean, rows[site].scrollRate),
        sim: { pagesMean: round4(pagesMean), durationMeanSec: round4(durMean), scrollMean: round4(scrollMean) },
        target: rows[site],
        durationBandSec: durationBand[site],
      };
    }
    const dwells = content.flatMap((s) => s.session.pages.map((p) => p.dwellSec));
    const under15 = dwells.filter((d) => d < 15).length / dwells.length;
    parts.chartbeatUnder15 = shareScore(under15, market.chartbeat.pageviewsUnder15sEngaged);
    parts.adressaActiveUnder15 = shareScore(under15, targets.adressa.heldOutDay.activeTimeUnder15Share);
    const fixated = mean(content.flatMap((s) => s.session.pages.map((p) => p.scroll.fixatedFraction ?? 0.43)));
    parts.webQAmGazeFixatedShare = shareScore(fixated, targets.webQAmGaze.heldOut.fixatedWordShareMean);
    // OPeRA held-out scroll (CC BY 4.0, 18 held-out users, Amazon
    // desktop list/product pageviews; fit split drove parameters,
    // held-out split is scored). Screenful estimands because OPeRA
    // records no page height; sim page-height prior is in detail.
    const opera = data('scroll-device-targets.json').opera.heldOut;
    // Full-detail plan so pooled event estimands (gap, delta, up
    // share) use the identical extractor as the OPeRA side; summary
    // per-page medians would be a median-of-medians mismatch.
    // Scrolled share and bursts use per-session means to match the
    // per-user OPeRA estimand (pooled pageviews are heavy-user
    // dominated on the real side).
    const deskSessions = humans(generatePlan({
      seed, sessions: 2000, site: 'commerce', region: 'global',
      mixture: 'human-only', detail: 'full',
    })).filter((s) => s.identity.deviceClass === 'desktop')
      .map((s) => s.session.pages.filter((pg) => ['list', 'product'].includes(pg.type)))
      .filter((pages) => pages.length);
    const deskPages = deskSessions.flat();
    const deskScrolled = deskPages.filter((pg) => pg.scroll.scrolled);
    const deskEvents = deskScrolled.flatMap((pg) => pg.scroll.events ?? []);
    const operaSim = {
      scrolledShare: mean(deskSessions.map((pages) => pages.filter((pg) => pg.scroll.scrolled).length / pages.length)),
      burstsMean: mean(deskSessions
        .map((pages) => pages.filter((pg) => pg.scroll.scrolled))
        .filter((pages) => pages.length)
        .map((pages) => mean(pages.map((pg) => pg.scroll.bursts)))),
      pauseMedianMs: quantile(sorted(deskEvents.map((e) => e.pauseBeforeMs)), 0.5),
      deltaViewportMedian: quantile(sorted(deskEvents.map((e) => Math.abs(e.deltaScreenfuls ?? 0))), 0.5),
      upShare: deskEvents.filter((e) => e.direction === 'up-reread').length / Math.max(1, deskEvents.length),
      depthScreenfulsMedian: quantile(sorted(deskScrolled.map((pg) => pg.scroll.depthScreenfuls ?? 0)), 0.5),
      pages: deskPages.length,
      sessions: deskSessions.length,
    };
    parts.operaHeldOut = {
      scrolledShare: shareScore(operaSim.scrolledShare, opera.scrolledSharePerUserMean),
      burstsMean: relErrScore(operaSim.burstsMean, opera.burstsMeanPerUserMean),
      gapMedian: relErrScore(operaSim.pauseMedianMs, opera.gapMedianMs),
      deltaMedian: relErrScore(operaSim.deltaViewportMedian, opera.deltaViewportMedian),
      upShare: shareScore(operaSim.upShare, opera.upShare),
      depthScreenfulsMedian: relErrScore(operaSim.depthScreenfulsMedian, opera.maxDepthScreenfulsMedian),
      sim: Object.fromEntries(Object.entries(operaSim).map(([k, v]) => [k, round4(v)])),
      target: opera,
    };
    const scores = [
      ...['content', 'commerce'].flatMap((s) => [parts[s].pages, parts[s].durationBand, parts[s].scroll]),
      parts.chartbeatUnder15, parts.adressaActiveUnder15, parts.webQAmGazeFixatedShare,
      ...['scrolledShare', 'burstsMean', 'gapMedian', 'deltaMedian', 'upShare', 'depthScreenfulsMedian']
        .map((k) => parts.operaHeldOut[k]),
    ];
    layers.push({
      layer: 'dwell_scroll', evidence: 'measured-against-academic',
      source: 'Contentsquare 2026 rows + Chartbeat + Adressa held-out activeTime (CC BY-NC-SA aggregates) + WebQAmGaze held-out participants (CC BY 4.0) + OPeRA held-out users scroll screenfuls (CC BY 4.0, Amazon desktop shopping)',
      score: round4(mean(scores) * 100),
      detail: { ...parts, simContentDwellUnder15Share: round4(under15), chartbeatTarget: market.chartbeat.pageviewsUnder15sEngaged, adressaTarget: targets.adressa.heldOutDay.activeTimeUnder15Share, simFixatedWordShare: round4(fixated), webQAmGazeTarget: targets.webQAmGaze.heldOut.fixatedWordShareMean },
      caveat: 'Vendor aggregates with vendor definitions; Chartbeat engaged time, Adressa activeTime and sim dwell are three related but different clocks, all scored and printed. Scroll rate is not identical to sim depth fraction. WebQAmGaze fixated share includes webcam tracker loss and skipping. OPeRA is 18 held-out US shopping users on desktop Chrome with plugin-throttled scroll logging and no page height: screenful fit inherits the sim page-height prior (list 6.5, product 5.5 screenfuls median), and sim pause/delta/up are pooled events from a full-detail plan while scrolled share/bursts are per-session means matching the per-user real estimand.',
    });
  }

  // 4. Persona population vs official-statistics internet-user targets.
  // Targets (data/persona-joint-targets.json, scripts/calibrate-persona-joint.py):
  // UN WPP 2024 single-age population (CC BY 3.0 IGO) reweighted by
  // Eurostat EU2024 age internet-use rates, non-use scaled per region by
  // World Bank 2024 penetration (CC BY 4.0); education from Nemotron-
  // Personas full-population marginals (CC BY 4.0) reweighted by
  // Eurostat education use rates. SEA has only Singapore+Vietnam
  // Nemotron variants, so the SEA base is WPP pooled 11 countries.
  // Held-out checks printed in detail, not fitted: Nemotron full-pop
  // vs WPP adult base (VN/SG/FR/DE/BE/UK), Pew 2023 US age gradient
  // (band TV 0.0095 vs model target), SingStat 2024 SG 60+ use
  // (model 86.6 vs actual 77.3 - transfer overstates old-age use).
  // Before this lane the score compared sim internet users against
  // Nemotron general-adult means (VN 44.2/US 39.4 incl. minors/EU 50.69)
  // at cross-check 0.80; old preset bands vs the new targets score
  // bandScore 0.71-0.83 (mean 0.77), printed per preset as oldBandScore.
  {
    const pj = data('persona-joint-targets.json');
    const bandEdges = pj.bands;
    const perPreset = {};
    const partScores = [];
    for (const preset of ['vn', 'us', 'eu', 'sea', 'global']) {
      const { actors } = generatePopulation({
        seed: `${seed}-persona-${preset}`, sessions: 4000, preset, mixture: 'human-only',
      });
      const ages = actors.map((a) => a.persona.demographics.age);
      const simBands = bandEdges.map(([lo, hi]) =>
        ages.filter((a) => a >= lo && a <= hi).length / ages.length);
      const target = pj.presets[preset].internet;
      const tv = 0.5 * simBands.reduce((sum, b, i) => sum + Math.abs(b - target.bands[i]), 0);
      const female = actors.filter((a) => a.persona.demographics.sex === 'female').length / actors.length;
      const tertiary = actors.filter((a) => ['bachelor', 'postgrad']
        .includes(a.persona.demographics.education)).length / actors.length;
      const parts = {
        ageBands: clamp01(1 - 2 * tv),
        femaleShare: shareScore(female, target.femaleShare),
        tertiaryShare: shareScore(tertiary, pj.education[preset].internetTertiary),
      };
      partScores.push(...Object.values(parts));
      perPreset[preset] = {
        simBands: simBands.map(round4), targetBands: target.bands,
        tv: round4(tv), simAgeMean: round4(mean(ages)), targetAgeMean: target.ageMean,
        simFemaleShare: round4(female), targetFemaleShare: target.femaleShare,
        simTertiaryShare: round4(tertiary),
        targetTertiaryShare: pj.education[preset].internetTertiary,
        oldBandScore: pj.presets[preset].oldBandScore,
        sensitivityTV: pj.presets[preset].sensitivityTV,
        parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round4(v)])),
      };
    }
    layers.push({
      layer: 'persona_population', evidence: 'measured-against-official',
      source: 'UN WPP 2024 single-age population (CC BY 3.0 IGO) x Eurostat EU2024 age use rates, World Bank 2024 penetration scaling (CC BY 4.0), Nemotron-Personas full-population education marginals (CC BY 4.0); 5 presets x age-band TV + female + tertiary parts, n=4000/preset',
      score: round4(mean(partScores) * 100),
      detail: {
        perPreset,
        simEuAgeMean: perPreset.eu.simAgeMean, targetEuAgeMean: perPreset.eu.targetAgeMean,
        simEuFemaleShare: perPreset.eu.simFemaleShare, targetEuFemaleShare: perPreset.eu.targetFemaleShare,
        heldOutAgreementNemotronVsWpp: pj.heldOutAgreementNemotronVsWpp,
        validation: pj.validation,
        oldScoreBasis: '93.642 cross-check 0.80 vs Nemotron general-adult age means; old bands vs new internet targets bandScore mean 0.77',
      },
      caveat: 'Internet-user distribution is a transfer model (EU gradient shape scaled by penetration), not a direct measurement outside the EU; SingStat shows it overstates SG 60+ use by about 9 points. Within-band age is uniform. Trait correlations remain priors, bounded by the OPeRA joint layer. SEA/global education targets are labeled priors (no Nemotron variant for most SEA countries).',
    });
  }

  // 5. Device identity vs StatCounter snapshot.
  {
    const globalPlan = commerce;
    const share = (fn) => globalPlan.filter(fn).length / globalPlan.length;
    const simDevice = {
      phone: share((s) => s.identity.deviceClass === 'phone'),
      desktop: share((s) => s.identity.deviceClass === 'desktop'),
      tablet: share((s) => s.identity.deviceClass === 'tablet'),
    };
    const target = statcounter.devicePageViewShareGlobal;
    const tv = 0.5 * Object.keys(target).reduce((sum, k) => sum + Math.abs(simDevice[k] - target[k]), 0);
    layers.push({
      layer: 'device_identity', evidence: 'measured-against-market',
      source: 'StatCounter GlobalStats Oct 2026 page-view shares (CC BY-SA 3.0 snapshot)',
      score: round4(clamp01(1 - tv * 2) * 100),
      detail: {
        simDevice, targetDevice: target, totalVariation: round4(tv),
        regionalRealized: Object.fromEntries([['vietnam', vn], ['us', us], ['eu', eu]].map(([name, plan]) => [
          name, Object.fromEntries(['phone', 'desktop', 'tablet'].map((k) => [
            k, round4(plan.filter((s) => s.identity.deviceClass === k).length / plan.length),
          ])),
        ])),
        cruxHeldOut: 'not collected: CrUX BigQuery/API need a Google Cloud project or API key not in this environment; see data/scroll-device-targets.json. No evidence-tier upgrade claimed.',
      },
      caveat: 'Page-view shares fitted as session shares (phone sessions may view fewer pages, so true session phone share may sit higher); deep fingerprint surfaces are host truth, not claimed.',
    });
  }

  // 6-7. Motor and typing: measured against academic held-out humans
  // (v0.3). Scores are KS-based, computed offline from full-detail sim
  // generation against user-level held-out splits and stored with full
  // provenance in data/motor-typing-targets.json; live plan summaries
  // are cross-checked here so a behavior regression cannot hide behind
  // the stored score.
  const academic = data('motor-typing-targets.json');
  {
    const clicks = commerce.flatMap((s) => s.session.pages.flatMap((p) => p.clicks))
      .filter((c) => c.input === 'mouse');
    const mtMedian = quantile(sorted(clicks.map((c) => c.mtMs)), 0.5);
    const holdMedian = quantile(sorted(clicks.map((c) => c.clickHoldMs)), 0.5);
    layers.push({
      layer: 'motor', evidence: 'measured-against-academic',
      source: 'Mean of AdSERP held-out participants (15, real SERP browsing, CC BY 4.0) and SapiMouse held-out users (40, guided icon task) KS scores, equal dataset weight; Balabit cross-check; Bogazici/Behaviour Biometrics CC BY file download Cloudflare-403 - see DATA-SOURCES',
      score: academic.motor.score,
      detail: {
        heldOut: academic.motor.heldOut, simOffline: academic.motor.sim,
        ks: academic.motor.ks, aucPerSegmentClassifier: academic.motor.aucPerSegmentClassifier,
        datasets: academic.motor.datasets,
        beforeTwoDatasetBasis: academic.motor.beforeTwoDatasetBasis,
        regimeConditional: academic.motor.regimeConditional,
        // Touch sub-layer measured on BrainRun held-out users
        // (CC0, 731 held-out): printed, not folded into the layer
        // score, same precedent as typing correction ecology.
        touch: (() => { const t = data('touch-targets.json'); return {
          score: t.score, ks: t.ks, heldOut: t.heldOut, sim: t.sim, before: t.before,
        }; })(),
        livePlanMtMedianMs: round4(mtMedian), livePlanHoldMedianMs: round4(holdMedian),
        mouseClicks: clicks.length,
      },
      caveat: 'Two-regime model (55% explore browse-then-click, 45% direct) fit on fit-split users only. AdSERP held-out score 85.1 (was 70.0 single-regime), SapiMouse 77.3 (was 82.8): the trade is deliberate, web browsing is the product task and icon-chase is not. Regime-conditional held-out scores are 85.1 explore/AdSERP and 82.8 direct/SapiMouse (mean 83.95); the headline gap is the mixture-vs-pure-task ceiling and fit-split sweeps found no parameter set beating base by more than noise. Segment extractor filters 120-2500ms and >=80px for real and sim alike. Touch is BrainRun-fitted (CC0, held-out tap KS 0.101 vs 0.342 before, swipe duration/peak KS 0.065/0.035, sub-score 93.3 printed in detail, not folded in); tap approach time and landing error remain priors. AUC 0.639 AdSERP / 0.788 SapiMouse: a segment classifier still separates sim from real better than chance.',
    });
  }
  {
    const typing = commerce.flatMap((s) => s.session.pages.map((p) => p.typing).filter(Boolean));
    const backspace = mean(typing.map((t) => t.backspaceShare));
    // Pooled share (total backspaces / total keystrokes) is the
    // estimand KLiCKe/Aalto report; mean-of-samples understates it
    // because short texts truncate revision bursts. Both printed.
    const pooledBackspace = typing.reduce((a, t) => a + t.backspaces, 0)
      / Math.max(1, typing.reduce((a, t) => a + t.keystrokes, 0));
    const correction = data('typing-correction-targets.json');
    layers.push({
      layer: 'typing', evidence: 'measured-against-academic',
      source: 'Aalto 136M keystrokes held-out typists (64) IKI/hold KS score (research/noncommercial, score provenance only); correction ecology fit on KLiCKe composition logs (CC BY 4.0, 242 fit / 118 held-out writers), KeyRecs CC BY digraphs, CMU cross-check',
      score: academic.typing.score,
      detail: {
        heldOut: academic.typing.heldOut, simOffline: academic.typing.sim,
        ks: academic.typing.ks, aucPerTypistClassifier: academic.typing.aucPerTypistClassifier,
        livePlanBackspaceShare: round4(backspace),
        livePlanPooledBackspaceShare: round4(pooledBackspace), typingSamples: typing.length,
        correctionEcology: {
          klickeFit: correction.fit, klickeHeldOut: correction.heldOut,
          simLongText: correction.simAfterLongText, simShortQuery: correction.simAfterShortQuery,
        },
      },
      caveat: 'IKI/hold score is transcription typing by self-selected typing-test volunteers; correction ecology is essay composition (KLiCKe), closer to own-words search/form typing but with sentence-level revision short queries cannot show, so realized short-text share truncates below the essay share. AUC 0.726 per typist: distribution shape matches well, individual rhythm still separable. Typing score formula unchanged by the ecology refit; ecology distances are printed in detail, not folded into the score.',
    });
  }

  // 8. Mixture priors vs vendor bot-share reports. Score is derived,
  // not a constant: 100 x (1 - mean total-variation distance between
  // realistic-web kind shares and each vendor's kind shares).
  // Vendors disagree with each other (TV 0.26 between Imperva and
  // DataDome) because denominators differ - network traffic vs
  // post-CDN customer requests - so the preset sitting between them
  // scores in the mid-80s by construction of the evidence, and the
  // distances are printed. The evidence upgrade path is own-site
  // labeled shares via fitMixtureToLabeledShares (importers.js),
  // which converts request shares to session shares and shrinks
  // small labeled samples toward this prior.
  {
    const simKinds = kindSharesOf(MIXTURE_PRESETS['realistic-web']);
    const vendors = {
      imperva2025: { human: market.botSharePriors.imperva2025.human, good_bot: market.botSharePriors.imperva2025.goodBot, bad_bot: market.botSharePriors.imperva2025.badBot, agent: 0 },
      datadome2026: { human: market.botSharePriors.datadome2026.human, good_bot: market.botSharePriors.datadome2026.goodBot, bad_bot: market.botSharePriors.datadome2026.badBot, agent: market.botSharePriors.datadome2026.aiAgent },
    };
    const tv = (a, b) => 0.5 * Object.keys(a).reduce((s, k) => s + Math.abs(a[k] - b[k]), 0);
    const distances = Object.fromEntries(
      Object.entries(vendors).map(([name, v]) => [name, round4(tv(simKinds, v))]),
    );
    layers.push({
      layer: 'mixture_priors', evidence: 'cross-check',
      source: 'Imperva/Thales 2025, DataDome 2026, Cloudflare Radar bot-share reports (definitions differ)',
      score: round4(100 * (1 - mean(Object.values(distances)))),
      detail: {
        realisticWebKindShares: simKinds,
        vendorKindShares: vendors,
        totalVariationToVendor: distances,
        vendorToVendorTv: round4(tv(vendors.imperva2025, vendors.datadome2026)),
        realisticWebHumanShare: simKinds.human,
        vendorHumanRange: [vendors.imperva2025.human, vendors.datadome2026.human],
        selfMeasurePath: 'fitMixtureToLabeledShares(kindShares, {labeledCount, denominator, requestsPerSession}) or fit --csv with human_share/good_bot_share/bad_bot_share/ai_agent_share/labeled_sessions',
      },
      caveat: 'Request shares on vendor networks, not session shares on your site. Priors only until replaced by own-site labeled shares; within-kind class splits remain prior even then.',
    });
  }

  // 9. Joint consistency vs OPeRA real shopping sessions (CC BY 4.0).
  // OPeRA filtered sessions are engaged Amazon shopping (no bounce
  // denominator, desktop, mostly graduate students), so the sim side
  // is commerce multi-page sessions and the scored stats are joint
  // structure (correlations, slope, dispersion, action mix), not
  // marginals already scored by session/funnel layers. Dataset
  // train/test overlaps users (12/15), so targets are our user-
  // disjoint held-out split (18 users, 157 sessions); fit-split and
  // dataset-split stats are printed in detail. purchaseGivenCart is
  // printed but NOT scored: 50.3% of held-out sessions purchase
  // without any cart click (buy-now bypass), so its denominator is
  // not the sim cart-page denominator. The old score was an internal
  // invariant that was true by construction (100 cross-check).
  {
    const pj = data('persona-joint-targets.json');
    const held = pj.operaJoint.heldOutUsers;
    const multi = commerce.filter((x) => x.session.pageCount >= 2);
    const pages = multi.map((x) => x.session.pageCount);
    const logDur = multi.map((x) => Math.log1p(x.session.engagedSec));
    const logPages = pages.map((n) => Math.log(n));
    const corrDurPages = correlation(logDur, logPages);
    const slope = corrDurPages * sd(logDur) / sd(logPages);
    const typingPages = multi.map((x) => x.session.pages.filter((pg) => pg.typing).length);
    const sim = {
      sessions: multi.length,
      corrLogDurLogPages: round4(corrDurPages),
      slopeLogDurLogPages: round4(slope),
      sdLogDuration: round4(sd(logDur)),
      corrPagesTypingPages: round4(correlation(pages, typingPages)),
      inputPerPage: round4(mean(typingPages) / mean(pages)),
      inputSessionShare: round4(mean(typingPages.map((n) => (n > 0 ? 1 : 0)))),
      searchSessionShare: round4(mean(multi.map((x) =>
        (x.session.pages.some((pg) => pg.type === 'search') ? 1 : 0)))),
      checkoutGivenCart: round4(mean(multi
        .filter((x) => x.session.pages.some((pg) => pg.type === 'cart'))
        .map((x) => (x.session.pages.some((pg) => pg.type === 'checkout') ? 1 : 0)))),
      agePagesCorr: round4(correlation(
        multi.map((x) => x.persona.demographics.age), pages)),
    };
    const parts = {
      corrLogDur: clamp01(1 - Math.abs(sim.corrLogDurLogPages - held.corrLogDurLogActions)),
      slopeLogDur: relErrScore(sim.slopeLogDurLogPages, held.slopeLogDurLogActions),
      sdLogDuration: relErrScore(sim.sdLogDuration, held.sdLogDuration),
      corrActionsInputs: clamp01(1 - Math.abs(sim.corrPagesTypingPages - held.corrActionsInputs)),
      inputPerAction: shareScore(sim.inputPerPage, held.inputPerAction),
      inputSessionShare: shareScore(sim.inputSessionShare, held.inputSessionShare),
      searchSessionShare: shareScore(sim.searchSessionShare, held.searchSessionShare),
    };
    // Physical plausibility, honestly measured: share of pages whose
    // dwell is below the time to fixate the seen words at the fastest
    // reader bound (430 wpm x WebQAmGaze held-out fixated share 0.435).
    let checked = 0; let boundViolations = 0; let scrollRangeOk = 0;
    for (const x of [...commerce, ...content]) {
      for (const pg of x.session.pages) {
        checked++;
        const wordsSeen = pg.scroll.wordsSeen ?? Math.round(pg.words * (pg.scroll.depthFraction ?? 0));
        if (pg.dwellSec + 0.01 < (wordsSeen * 0.435 / 430) * 60) boundViolations++;
        if (pg.scroll.depthFraction >= 0 && pg.scroll.depthFraction <= 1) scrollRangeOk++;
      }
    }
    layers.push({
      layer: 'joint_consistency', evidence: 'measured-against-academic',
      source: 'OPeRA filtered held-out users (18 users, 157 sessions, CC BY 4.0) joint structure vs sim commerce multi-page sessions; fit-split stats in detail',
      score: round4(mean(Object.values(parts)) * 100),
      detail: {
        sim, heldOutUsers: held, fitUsers: pj.operaJoint.fitUsers,
        datasetTrain: pj.operaJoint.datasetTrain, datasetTest: pj.operaJoint.datasetTest,
        traitUserLevelFit: pj.operaJoint.traitUserLevelFit,
        traitUserLevelHeldOut: pj.operaJoint.traitUserLevelHeldOut,
        operaPersonaSample: pj.operaJoint.personaSample,
        parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round4(v)])),
        pagesChecked: checked,
        readingBoundViolationShare: round4(boundViolations / checked),
        scrollRangeOkShare: round4(scrollRangeOk / checked),
        oldScoreBasis: '100 cross-check 0.80 internal invariant, true by construction',
      },
      caveat: 'OPeRA is 51 mostly-graduate-student Amazon shoppers on desktop; filtered actions exclude scroll and bounce sessions, hence multi-page conditioning on the sim side. Pages are not actions (sim typing page vs OPeRA input action). Search share gap (sim generic commerce vs Amazon search-heavy) is scored, not hidden. Trait-behavior correlations are near zero on both sides at user level and printed, not scored (n=18 held-out users is too noisy for single-trait parts).',
    });
  }

  let composite = 0;
  for (const layer of layers) {
    layer.weight = LAYER_WEIGHTS[layer.layer];
    layer.evidenceMultiplier = EVIDENCE_MULTIPLIER[layer.evidence];
    layer.contribution = round4(layer.weight * layer.evidenceMultiplier * layer.score);
    composite += layer.contribution;
  }
  return {
    compositePercent: round4(composite),
    construction: 'sum(weight x evidenceMultiplier x layerScore). Weights and multipliers published in src/trust.js and docs/CALIBRATION.md. Unmeasured layers score 0 with weight retained.',
    weights: LAYER_WEIGHTS,
    evidenceMultipliers: EVIDENCE_MULTIPLIER,
    layers,
    honesty: 'Composite is a disclosed summary of measured distances, not a probability that a defense or a human cannot tell. Simulation remains a cheap filter before real shadow traffic.',
  };
}
