// Independent scorer. Reads traces and target responses only - never
// generator internals, persona traits, or bot parameters. Ground-truth
// labels are used solely to group outcomes per class, the way a labeled
// benchmark corpus is scored. Thresholds below come from the design
// research distributions, frozen for v0.1.
//
// There is deliberately no single human-likeness score. Per-layer evidence
// with misses stated is the product; one number would be marketing.

import { auc, countBy, ksDistance, linregress, mean, round4, sd, summarize } from './stats.js';

export function sessionFeatures(actor) {
  const session = actor.session;
  const pages = session.pages;
  const dwells = pages.map((p) => p.dwellSec);
  const clicks = pages.flatMap((p) => p.clicks || []);
  const mouseClicks = clicks.filter((c) => c.input === 'mouse');
  const typings = pages.map((p) => p.typing).filter(Boolean);
  const keystrokes = typings.reduce((a, t) => a + t.keystrokes, 0);
  const backspaces = typings.reduce((a, t) => a + t.backspaces, 0);
  const ids = pages
    .map((p) => Number(new URL(p.path, 'http://twin.invalid').searchParams.get('id')))
    .filter((x) => Number.isFinite(x) && x > 0);
  let sequentialPairs = 0;
  for (let i = 1; i < ids.length; i++) if (ids[i] > ids[i - 1]) sequentialPairs++;
  return {
    index: actor.index,
    actorClass: actor.actorClass,
    actorKind: actor.actorKind,
    pages: session.pageCount,
    records: session.recordsViewed,
    durationSec: session.durationSec,
    meanDwellSec: round4(mean(dwells)),
    dwellCv: round4(mean(dwells) ? sd(dwells) / mean(dwells) : 0),
    recordsPerMinute: round4(session.recordsViewed / Math.max(0.05, session.durationSec / 60)),
    teleportShare: round4(clicks.length ? clicks.filter((c) => c.input === 'teleport').length / clicks.length : 0),
    exactCentreShare: round4(clicks.length ? clicks.filter((c) => c.landingOffsetPx === 0).length / clicks.length : 0),
    mouseClicks: mouseClicks.length,
    meanMtMs: round4(mean(mouseClicks.map((c) => c.mtMs))),
    tPeakMean: round4(mean(mouseClicks.map((c) => c.tPeakRatio).filter((x) => x !== null))),
    backspaceShare: round4(keystrokes ? backspaces / keystrokes : 0),
    typedSessions: typings.length > 0,
    scrollRate: round4(pages.length ? pages.filter((p) => p.scroll?.scrolled).length / pages.length : 0),
    startHour: Math.floor(actor.startOffsetSec / 3600),
    ipCohortSize: actor.network?.cohortSize ?? 1,
    publicIpId: actor.network?.publicIpId ?? `ip-${actor.index}`,
    sequentialIdShare: round4(ids.length > 1 ? sequentialPairs / (ids.length - 1) : 0),
    declaredBot: /bot|crawler|monitor|apiclient/i.test(actor.declaredUserAgent || ''),
    formPageShare: round4(pages.length ? pages.filter((p) => ['login', 'form', 'checkout', 'search', 'cart'].includes(p.type)).length / pages.length : 0),
    meanTypingIkiMs: round4(typings.length ? mean(typings.map((t) => t.meanIkiMs)) : 0),
  };
}

// A transparent reference defense score from trace features only. This is
// the yardstick for tradeoff curves, not a claim about any real vendor.
export function defenseScore(f) {
  let score = 0;
  if (f.recordsPerMinute > 6) score += 34;
  else if (f.recordsPerMinute > 2.5) score += 20;
  else if (f.recordsPerMinute > 1.2) score += 9;
  if (f.records >= 18) score += 22;
  else if (f.records >= 10) score += 12;
  if (f.teleportShare > 0.5) score += 26;
  if (f.meanDwellSec < 1.2 && f.pages >= 8) score += 20;
  else if (f.meanDwellSec < 3 && f.pages >= 8) score += 10;
  if (f.scrollRate === 0 && f.pages >= 10) score += 12;
  if (f.sequentialIdShare > 0.85 && f.records >= 10) score += 14;
  if (f.exactCentreShare > 0.6 && f.pages >= 6) score += 10;
  if (f.formPageShare > 0.6 && f.pages >= 6) score += 30;
  if (f.meanTypingIkiMs > 0 && f.meanTypingIkiMs < 20) score += 25;
  // Declared bots are allowlisted by real defenses after verification
  // (reverse DNS / signed agents); the yardstick models that as a large
  // credit, stated as an assumption in the report.
  if (f.declaredBot) score -= 52;
  return Math.max(0, Math.min(100, score));
}

function perClassReport(features, runByIndex) {
  const classes = {};
  for (const f of features) {
    const group = classes[f.actorClass] ||= [];
    group.push(f);
  }
  const report = {};
  for (const [cls, group] of Object.entries(classes)) {
    const scores = group.map(defenseScore);
    const runGroup = group.map((f) => runByIndex.get(f.index)).filter(Boolean);
    const responses = runGroup.flatMap((r) => r.responses);
    report[cls] = {
      sessions: group.length,
      kind: group[0].actorKind,
      pagesP50: summarize(group.map((f) => f.pages)).p50,
      recordsP50: summarize(group.map((f) => f.records)).p50,
      recordsMean: round4(mean(group.map((f) => f.records))),
      durationP50Sec: summarize(group.map((f) => f.durationSec)).p50,
      defenseScoreMean: round4(mean(scores)),
      flaggedAt50: round4(scores.filter((s) => s >= 50).length / group.length),
      ...(responses.length ? {
        targetResponses: responses.length,
        targetBlockRate: round4(responses.filter((r) => r.defense === 'block' || r.status === 429).length / responses.length),
        targetChallengeRate: round4(responses.filter((r) => r.defense === 'challenge').length / responses.length),
        targetErrorRate: round4(responses.filter((r) => r.error).length / responses.length),
      } : {}),
    };
  }
  return report;
}

function tradeoffCurve(features) {
  const humans = features.filter((f) => f.actorKind === 'human');
  const good = features.filter((f) => f.actorKind === 'good_bot');
  const bad = features.filter((f) => f.actorKind === 'bad_bot');
  const totalBadYield = bad.reduce((a, f) => a + f.records, 0);
  return [20, 30, 40, 50, 60, 70, 80].map((threshold) => {
    const containedYield = bad.reduce((a, f) => {
      // Model assumption, stated in the report: a flagged session is
      // contained after yielding a quarter of its records.
      return a + (defenseScore(f) >= threshold ? f.records * 0.25 : f.records);
    }, 0);
    return {
      threshold,
      humanFalsePositiveRate: round4(humans.length ? humans.filter((f) => defenseScore(f) >= threshold).length / humans.length : 0),
      goodBotPassRate: round4(good.length ? good.filter((f) => defenseScore(f) < threshold).length / good.length : 1),
      badBotRecall: round4(bad.length ? bad.filter((f) => defenseScore(f) >= threshold).length / bad.length : 0),
      badBotYieldRemainingShare: round4(totalBadYield ? containedYield / totalBadYield : 0),
    };
  });
}

// Realism flags over the human cohort. Each check names the synthetic tell
// it hunts; a clean human cohort should trip none of them, and every
// robotic negative control must trip at least one.
export function realismFlags(sessions) {
  const features = sessions.map(sessionFeatures);
  const humans = features.filter((f) => f.actorKind === 'human');
  const cohort = humans.length >= 20 ? humans : features;
  const flags = [];
  const humanSessions = sessions.filter((s) => s.actorKind === 'human');
  const clickSource = humanSessions.length >= 20 ? humanSessions : sessions;
  const clicks = clickSource.flatMap((s) => s.session.pages.flatMap((p) => p.clicks || []));
  const mouseClicks = clicks.filter((c) => c.input === 'mouse');

  const teleportShare = clicks.length ? clicks.filter((c) => c.input === 'teleport').length / clicks.length : 0;
  if (cohort === humans && teleportShare > 0.02) {
    flags.push({ check: 'teleport-clicks-in-human-cohort', evidence: round4(teleportShare) });
  }
  const dwells = sessions.flatMap((s) => s.session.pages.map((p) => p.dwellSec));
  const dwellCv = mean(dwells) ? sd(dwells) / mean(dwells) : 0;
  if (dwellCv < 0.35) flags.push({ check: 'constant-dwell', evidence: round4(dwellCv) });
  const hourCounts = countBy(cohort, (f) => f.startHour);
  const nightShare = cohort.length
    ? cohort.filter((f) => f.startHour >= 2 && f.startHour <= 5).length / cohort.length : 0;
  if (cohort.length >= 200 && nightShare > 0.11) {
    flags.push({ check: 'uniform-start-times', evidence: round4(nightShare) });
  }
  const exactCentre = clicks.length ? clicks.filter((c) => c.landingOffsetPx === 0 && c.input === 'mouse').length / Math.max(1, mouseClicks.length) : 0;
  if (mouseClicks.length >= 30 && exactCentre > 0.25) {
    flags.push({ check: 'exact-centre-clicks', evidence: round4(exactCentre) });
  }
  const typings = sessions.flatMap((s) => s.session.pages.map((p) => p.typing).filter(Boolean));
  const keystrokes = typings.reduce((a, t) => a + t.keystrokes, 0);
  const backspaces = typings.reduce((a, t) => a + t.backspaces, 0);
  if (keystrokes > 800 && backspaces / keystrokes < 0.008) {
    flags.push({ check: 'zero-backspace-typing', evidence: round4(backspaces / keystrokes) });
  }
  if (cohort.length >= 100) {
    const uniqueIps = new Set(cohort.map((f) => f.publicIpId)).size;
    if (uniqueIps / cohort.length > 0.985) {
      flags.push({ check: 'one-ip-per-session', evidence: round4(uniqueIps / cohort.length) });
    }
  }
  if (mouseClicks.length >= 100) {
    const ids = mouseClicks.map((c) => Math.log2((c.distancePx || 300) / c.targetWidthPx + 1));
    // Fitts law lives in pointing time; total MT includes homing/search
    // and regresses weakly even for real humans (R2 0.03-0.09 in
    // SapiMouse/Balabit, v0.3 calibration). Fall back to mtMs for
    // traces that do not carry the split.
    const reg = linregress(ids, mouseClicks.map((c) => c.pointingMs ?? c.mtMs));
    if (reg.r2 < 0.25) flags.push({ check: 'fitts-law-absent', evidence: round4(reg.r2) });
    const tPeakMean = mean(mouseClicks.map((c) => c.tPeakRatio).filter((x) => x !== null));
    if (tPeakMean > 0.47) flags.push({ check: 'symmetric-velocity-peak', evidence: round4(tPeakMean) });
  }
  return flags;
}

// Robotic negative controls: traces a broken simulator might emit. The
// scorer must flag every one; a scorer that passes controls is broken
// regardless of what it says about the real sim.
export function makeNegativeControls(n = 300) {
  const base = (i, mutate) => {
    const actor = {
      index: i, actorClass: 'human', actorKind: 'human',
      startOffsetSec: 21 * 3600 + (i * 37) % 3600,
      network: { publicIpId: `ip-${Math.floor(i / 3)}`, cohortSize: 3 },
      session: {
        pageCount: 4, recordsViewed: 2, durationSec: 180,
        pages: Array.from({ length: 4 }, (_, step) => ({
          step, type: 'article', path: `/article?id=${step + 1}`, words: 850,
          dwellSec: 24 + ((i * 13 + step * 29) % 40),
          scroll: { scrolled: true, depthFraction: 0.5, bursts: 4 },
          clicks: [{
            input: 'mouse', distancePx: 300 + ((i * 7 + step * 91) % 500), targetWidthPx: 56,
            mtMs: 240 + ((i * 11 + step * 53) % 260), tPeakRatio: 0.39,
            submovements: 2, overshoot: false, landingOffsetPx: 6,
            preClickDwellMs: 190, clickHoldMs: 100,
          }],
          typing: step === 0 ? {
            text: 'query text here', chars: 15, keystrokes: 17, backspaces: 1,
            backspaceShare: 0.059, typos: 1, uncorrectedErrors: 0,
            durationMs: 3600, meanIkiMs: 212,
          } : null,
          idleSec: 0,
        })),
        awkward: [],
      },
    };
    mutate(actor, i);
    return actor;
  };
  const controls = {
    'teleport-mouse': Array.from({ length: n }, (_, i) => base(i, (a) => {
      for (const p of a.session.pages) p.clicks[0] = { ...p.clicks[0], input: 'teleport', mtMs: 4, landingOffsetPx: 0 };
    })),
    'constant-dwell': Array.from({ length: n }, (_, i) => base(i, (a) => {
      for (const p of a.session.pages) p.dwellSec = 10;
    })),
    'uniform-starts': Array.from({ length: n }, (_, i) => base(i, (a) => {
      a.startOffsetSec = Math.floor((i / n) * 86400);
    })),
    'exact-centre-clicks': Array.from({ length: n }, (_, i) => base(i, (a) => {
      for (const p of a.session.pages) p.clicks[0].landingOffsetPx = 0;
    })),
    'zero-backspace-typing': Array.from({ length: n }, (_, i) => base(i, (a) => {
      a.session.pages[0].typing = { ...a.session.pages[0].typing, keystrokes: 60, backspaces: 0, backspaceShare: 0 };
    })),
    'one-ip-per-session': Array.from({ length: n }, (_, i) => base(i, (a) => {
      a.network = { publicIpId: `ip-${i}`, cohortSize: 1 };
    })),
  };
  return controls;
}

export function scoreNegativeControls() {
  const controls = makeNegativeControls();
  const results = {};
  for (const [name, sessions] of Object.entries(controls)) {
    const flags = realismFlags(sessions);
    results[name] = { flagged: flags.length > 0, flags: flags.map((f) => f.check) };
  }
  return results;
}

// Mutation check: break one mechanism in a copy of the plan; the scorer
// must notice. This is the behavioural-test discipline applied to the
// scorer itself.
export function mutationCheck(plan) {
  const mutations = {
    'dwell-flattened': (sessions) => {
      for (const s of sessions) for (const p of s.session.pages) p.dwellSec = 12;
    },
    'mouse-teleported': (sessions) => {
      for (const s of sessions) {
        if (s.actorClass !== 'human') continue;
        for (const p of s.session.pages) {
          for (const c of p.clicks) if (c.input === 'mouse') { c.input = 'teleport'; c.mtMs = 3; c.landingOffsetPx = 0; }
        }
      }
    },
    'starts-uniformized': (sessions) => {
      sessions.forEach((s, i) => { s.startOffsetSec = Math.floor((i / sessions.length) * 86400); });
    },
    'typing-cleaned': (sessions) => {
      for (const s of sessions) {
        for (const p of s.session.pages) {
          if (p.typing) { p.typing.backspaces = 0; p.typing.backspaceShare = 0; p.typing.keystrokes = Math.max(p.typing.keystrokes, 60); }
        }
      }
    },
  };
  const results = {};
  for (const [name, mutate] of Object.entries(mutations)) {
    const copy = structuredClone(plan.sessions);
    mutate(copy);
    const flags = realismFlags(copy);
    results[name] = { noticed: flags.length > 0, flags: flags.map((f) => f.check) };
  }
  return results;
}

// Streaming scorer (v0.7): accumulate one session at a time, finish into
// exactly the report scorePlan() returns. scorePlan itself is implemented
// on top of this accumulator, so the in-memory and streamed reports cannot
// drift apart. Retained state is numeric columns and aggregates only -
// no session objects - so scoring a 1,000,000-session stream stays flat.
// Float sums accumulate in session order, matching the array reductions
// they replace, so rounded report values are identical.
export function createScoreAccumulator({ run = null } = {}) {
  const runByIndex = new Map((run?.results || []).map((r) => [r.index, r]));
  const classCols = new Map();
  const kindScores = { human: [], good_bot: [], bad_bot: [], agent: [] };
  const badRecords = [];
  const humanPages = [];
  const humanRecords = [];
  const humanDwells = [];
  const allDwells = [];
  const fittsHuman = { x: [], y: [] };
  const fittsAll = { x: [], y: [] };
  const clickAgg = {
    human: { total: 0, teleport: 0, mouse: 0, exactCentre: 0, tPeakSum: 0, tPeakCount: 0 },
    all: { total: 0, teleport: 0, mouse: 0, exactCentre: 0, tPeakSum: 0, tPeakCount: 0 },
  };
  let typingKeystrokes = 0;
  let typingBackspaces = 0;
  let countAll = 0;
  let countHuman = 0;
  let nightAll = 0;
  let nightHuman = 0;
  const ipSetAll = new Set();
  const ipSetHuman = new Set();
  const ipKey = (f) => {
    const m = /^ip-(\d+)$/.exec(f.publicIpId);
    return m ? Number(m[1]) : f.publicIpId;
  };

  function add(actor) {
    const f = sessionFeatures(actor);
    const score = defenseScore(f);
    countAll++;
    const isHuman = f.actorKind === 'human';
    if (isHuman) countHuman++;
    let col = classCols.get(f.actorClass);
    if (!col) {
      col = {
        kind: f.actorKind, pages: [], records: [], duration: [], scores: [],
        respTotal: 0, respBlock: 0, respChallenge: 0, respError: 0,
      };
      classCols.set(f.actorClass, col);
    }
    col.pages.push(f.pages);
    col.records.push(f.records);
    col.duration.push(f.durationSec);
    col.scores.push(score);
    if (kindScores[f.actorKind]) kindScores[f.actorKind].push(score);
    if (f.actorKind === 'bad_bot') badRecords.push(f.records);
    if (isHuman) {
      humanPages.push(f.pages);
      humanRecords.push(f.records);
    }
    const runRow = runByIndex.get(f.index);
    if (runRow) {
      for (const r of runRow.responses) {
        col.respTotal++;
        if (r.defense === 'block' || r.status === 429) col.respBlock++;
        if (r.defense === 'challenge') col.respChallenge++;
        if (r.error) col.respError++;
      }
    }
    const night = f.startHour >= 2 && f.startHour <= 5;
    if (night) nightAll++;
    if (night && isHuman) nightHuman++;
    ipSetAll.add(ipKey(f));
    if (isHuman) ipSetHuman.add(ipKey(f));

    for (const page of actor.session.pages) {
      allDwells.push(page.dwellSec);
      if (isHuman) humanDwells.push(page.dwellSec);
      if (page.typing) {
        typingKeystrokes += page.typing.keystrokes;
        typingBackspaces += page.typing.backspaces;
      }
      for (const c of page.clicks || []) {
        for (const agg of isHuman ? [clickAgg.all, clickAgg.human] : [clickAgg.all]) {
          agg.total++;
          if (c.input === 'teleport') agg.teleport++;
          if (c.input === 'mouse') {
            agg.mouse++;
            if (c.landingOffsetPx === 0) agg.exactCentre++;
            if (c.tPeakRatio !== null) {
              agg.tPeakSum += c.tPeakRatio;
              agg.tPeakCount++;
            }
          }
        }
        if (c.input === 'mouse') {
          const x = Math.log2((c.distancePx || 300) / c.targetWidthPx + 1);
          const y = c.pointingMs ?? c.mtMs;
          fittsAll.x.push(x);
          fittsAll.y.push(y);
          if (isHuman) {
            fittsHuman.x.push(x);
            fittsHuman.y.push(y);
          }
        }
      }
    }
  }

  function realism() {
    const humanCohort = countHuman >= 20;
    const cohortCount = humanCohort ? countHuman : countAll;
    const clicks = humanCohort ? clickAgg.human : clickAgg.all;
    const fitts = humanCohort ? fittsHuman : fittsAll;
    const flags = [];
    const teleportShare = clicks.total ? clicks.teleport / clicks.total : 0;
    if (humanCohort && teleportShare > 0.02) {
      flags.push({ check: 'teleport-clicks-in-human-cohort', evidence: round4(teleportShare) });
    }
    const dwellCv = mean(allDwells) ? sd(allDwells) / mean(allDwells) : 0;
    if (dwellCv < 0.35) flags.push({ check: 'constant-dwell', evidence: round4(dwellCv) });
    const nightShare = cohortCount ? (humanCohort ? nightHuman : nightAll) / cohortCount : 0;
    if (cohortCount >= 200 && nightShare > 0.11) {
      flags.push({ check: 'uniform-start-times', evidence: round4(nightShare) });
    }
    const exactCentre = clicks.total ? clicks.exactCentre / Math.max(1, clicks.mouse) : 0;
    if (clicks.mouse >= 30 && exactCentre > 0.25) {
      flags.push({ check: 'exact-centre-clicks', evidence: round4(exactCentre) });
    }
    if (typingKeystrokes > 800 && typingBackspaces / typingKeystrokes < 0.008) {
      flags.push({ check: 'zero-backspace-typing', evidence: round4(typingBackspaces / typingKeystrokes) });
    }
    if (cohortCount >= 100) {
      const uniqueIps = (humanCohort ? ipSetHuman : ipSetAll).size;
      if (uniqueIps / cohortCount > 0.985) {
        flags.push({ check: 'one-ip-per-session', evidence: round4(uniqueIps / cohortCount) });
      }
    }
    if (clicks.mouse >= 100) {
      const reg = linregress(fitts.x, fitts.y);
      if (reg.r2 < 0.25) flags.push({ check: 'fitts-law-absent', evidence: round4(reg.r2) });
      const tPeakMean = clicks.tPeakCount ? clicks.tPeakSum / clicks.tPeakCount : NaN;
      if (tPeakMean > 0.47) flags.push({ check: 'symmetric-velocity-peak', evidence: round4(tPeakMean) });
    }
    return flags;
  }

  function finish(meta = {}) {
    const perClass = {};
    for (const [cls, col] of classCols) {
      perClass[cls] = {
        sessions: col.pages.length,
        kind: col.kind,
        pagesP50: summarize(col.pages).p50,
        recordsP50: summarize(col.records).p50,
        recordsMean: round4(mean(col.records)),
        durationP50Sec: summarize(col.duration).p50,
        defenseScoreMean: round4(mean(col.scores)),
        flaggedAt50: round4(col.scores.filter((s) => s >= 50).length / col.scores.length),
        ...(col.respTotal ? {
          targetResponses: col.respTotal,
          targetBlockRate: round4(col.respBlock / col.respTotal),
          targetChallengeRate: round4(col.respChallenge / col.respTotal),
          targetErrorRate: round4(col.respError / col.respTotal),
        } : {}),
      };
    }
    const humans = kindScores.human;
    const good = kindScores.good_bot;
    const bad = kindScores.bad_bot;
    const totalBadYield = badRecords.reduce((a, r) => a + r, 0);
    const tradeoff = [20, 30, 40, 50, 60, 70, 80].map((threshold) => {
      let containedYield = 0;
      for (let i = 0; i < bad.length; i++) {
        // Model assumption, stated in the report: a flagged session is
        // contained after yielding a quarter of its records.
        containedYield += bad[i] >= threshold ? badRecords[i] * 0.25 : badRecords[i];
      }
      return {
        threshold,
        humanFalsePositiveRate: round4(humans.length ? humans.filter((s) => s >= threshold).length / humans.length : 0),
        goodBotPassRate: round4(good.length ? good.filter((s) => s < threshold).length / good.length : 1),
        badBotRecall: round4(bad.length ? bad.filter((s) => s >= threshold).length / bad.length : 0),
        badBotYieldRemainingShare: round4(totalBadYield ? containedYield / totalBadYield : 0),
      };
    });
    const fitts = fittsHuman.x.length >= 30
      ? linregress(fittsHuman.x, fittsHuman.y)
      : null;
    return {
      kind: 'report',
      version: meta.version,
      seed: meta.seed,
      mixture: meta.mixture,
      sessions: countAll,
      perClass,
      tradeoff,
      humanDistribution: {
        pagesPerSession: summarize(humanPages),
        dwellSec: summarize(humanDwells),
        recordsViewed: summarize(humanRecords),
        fitts: fitts ? { slopeMsPerBit: round4(fitts.b), interceptMs: round4(fitts.a), r2: round4(fitts.r2), clicks: fitts.n } : null,
      },
      realismFlags: realism(),
      negativeControls: scoreNegativeControls(),
      assumptions: [
        'Tradeoff contained-yield model: a flagged bad-bot session yields 25% of its records before containment.',
        'Reference defense score is a transparent yardstick from trace features, not a model of any real vendor.',
        'Deep fingerprint surfaces are host truth and are not scored; fleet sameness there is a disclosed limit.',
        'Sim passing is a cheap filter before real shadow traffic, not proof of 0% real-user impact.',
      ],
    };
  }

  return {
    add,
    addChunk(sessions) { for (const s of sessions) add(s); },
    finish,
    get sessions() { return countAll; },
  };
}

export function scorePlan(plan, run = null) {
  const acc = createScoreAccumulator({ run });
  for (const session of plan.sessions) acc.add(session);
  return acc.finish({ version: plan.meta.version, seed: plan.meta.seed, mixture: plan.meta.mixture });
}

// Comparison against an operator-supplied trace export (JSONL events with
// persona/identity/ts/recordIds fields). Caveat: if the traces come from
// simulated personas or a narrow surface, distances catch gross
// session-shape misses only; they cannot validate human realism.
export function compareToTraceEvents(plan, farmEvents) {
  const byIdentity = new Map();
  for (const event of farmEvents) {
    const key = `${event.persona}|${event.identity}`;
    if (!byIdentity.has(key)) byIdentity.set(key, []);
    byIdentity.get(key).push(event);
  }
  const farmSessions = [...byIdentity.entries()].map(([key, events]) => {
    const sorted = events.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
    const records = new Set(sorted.flatMap((e) => e.recordIds || [])).size;
    const durationSec = Math.max(1, (Date.parse(sorted[sorted.length - 1].ts) - Date.parse(sorted[0].ts)) / 1000);
    return {
      persona: key.split('|')[0],
      events: sorted.length,
      records,
      durationSec,
      recordsPerHour: records / (durationSec / 3600),
    };
  });
  const farmLegit = farmSessions.filter((s) => s.persona !== 'slow_attacker');
  // Farm identities accumulate over a full day; sim units are single
  // sessions. Comparing raw totals is a unit mismatch (KS saturates at 1),
  // so also compare 1-hour windows per farm identity against sim sessions.
  const farmWindows = [];
  for (const events of byIdentity.values()) {
    const persona = events[0].persona;
    const windows = new Map();
    for (const e of events) {
      const hour = Math.floor(Date.parse(e.ts) / 3600000);
      if (!windows.has(hour)) windows.set(hour, new Set());
      for (const id of e.recordIds || []) windows.get(hour).add(id);
    }
    for (const ids of windows.values()) farmWindows.push({ persona, records: ids.size });
  }
  const farmLegitWindows = farmWindows.filter((w) => w.persona !== 'slow_attacker');
  const farmAttacker = farmSessions.filter((s) => s.persona === 'slow_attacker');
  const simHumans = plan.sessions.filter((s) => s.actorClass === 'human').map(sessionFeatures);
  const simAdaptive = plan.sessions.filter((s) => s.actorClass === 'adaptive_bot').map(sessionFeatures);
  const simRate = (f) => f.records / Math.max(0.02, f.durationSec / 3600);
  // Simple hand score classifier: log records-per-hour separates sim humans
  // from farm legit sessions only if session shapes differ grossly.
  const scores = [
    ...simHumans.map((f) => Math.log10(simRate(f) + 1)),
    ...farmLegit.map((s) => Math.log10(s.recordsPerHour + 1)),
  ];
  const labels = [...simHumans.map(() => 1), ...farmLegit.map(() => 0)];
  return {
    caveat: 'Trace export may be simulated personas or a narrow surface, not real humans. Distances catch gross session-shape misses only.',
    farmIdentities: farmSessions.length,
    farmLegitIdentities: farmLegit.length,
    farmAttackerIdentities: farmAttacker.length,
    ksRecordsSimHumanVsFarmLegit: round4(ksDistance(
      simHumans.map((f) => f.records), farmLegit.map((s) => s.records),
    )),
    ksDurationSimHumanVsFarmLegit: round4(ksDistance(
      simHumans.map((f) => f.durationSec), farmLegit.map((s) => s.durationSec),
    )),
    ksRecordsSimAdaptiveVsFarmAttacker: simAdaptive.length && farmAttacker.length
      ? round4(ksDistance(simAdaptive.map((f) => f.records), farmAttacker.map((s) => s.records)))
      : null,
    aucLogRecordsPerHourSimVsFarmLegit: round4(auc(scores, labels)),
    ksRecordsSimHumanVsFarmLegitHourWindows: round4(ksDistance(
      simHumans.map((f) => f.records), farmLegitWindows.map((w) => w.records),
    )),
    farmLegitHourWindows: farmLegitWindows.length,
    farmLegitWindowRecords: summarize(farmLegitWindows.map((w) => w.records)),
    unitNote: 'Raw trace totals are per identity per day; sim units are single sessions. Hour-window KS is the like-for-like number; raw KS saturates and is reported only to show the mismatch.',
    simHumanRecords: summarize(simHumans.map((f) => f.records)),
    farmLegitRecords: summarize(farmLegit.map((s) => s.records)),
  };
}

// Deprecated alias (v0.1 name), removed in v0.3.
export const compareToFarmTraces = compareToTraceEvents;
