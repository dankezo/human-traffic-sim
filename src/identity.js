// Identity factory: coherent device profiles with structural zeros.
//
// Design: docs/DESIGN-RESEARCH.md section 4.6. Application tiers:
//   Tier N - native emulation (viewport, screen, DPR, touch, locale,
//            timezone, color scheme, network class)
//   Tier D - declared metadata (intended population segment, recorded in
//            the trace; execution engine mismatch disclosed, never hidden)
//   Tier X - excluded: JS-patched lies about engine/OS/GPU/fonts/audio.
//            Not implemented, by design.
// UA rule (design decision 2, recommended option): execution UA is always a
// Chromium-family template matching the engine major, because the runner is
// Chromium. The declared segment may be Safari/Firefox; that mismatch is
// labeled in metadata instead of faked in the browser.

import { PRESETS } from './persona.js';
import { round4 } from './stats.js';

export const ENGINE_MAJOR = 156; // headless-shell on the build VM; templates track it

// Real device classes only: screen/DPR pairs that exist in the wild.
// Structural zeros live in this table - an iPhone profile can never draw a
// Windows screen, a desktop can never draw touch-first hardware, and so on.
const DEVICE_CLASSES = {
  android_phone: {
    deviceClass: 'phone', os: 'Android', touch: true, weightVn: 0.80, weightGlobal: 0.72,
    screens: [[360, 800, 2.625], [393, 873, 2.75], [412, 915, 2.625], [384, 854, 2.75], [360, 780, 3]],
    cores: [4, 6, 8, 8], memoryGb: [2, 4, 4, 8],
    declaredBrowsers: [['chrome', 0.78], ['samsung', 0.14], ['edge', 0.03], ['firefox', 0.05]],
  },
  iphone: {
    deviceClass: 'phone', os: 'iOS', touch: true, weightVn: 0.20, weightGlobal: 0.28,
    screens: [[390, 844, 3], [393, 852, 3], [430, 932, 3], [375, 812, 3], [402, 874, 3]],
    cores: [6], memoryGb: [null], // deviceMemory absent outside Chromium claims
    declaredBrowsers: [['safari', 0.86], ['chrome', 0.14]],
  },
  windows_desktop: {
    deviceClass: 'desktop', os: 'Windows', touch: false, weightVn: 0.82, weightGlobal: 0.68,
    screens: [[1920, 1080, 1], [1536, 864, 1.25], [1366, 768, 1], [2560, 1440, 1], [1440, 900, 1]],
    cores: [4, 6, 8, 8, 12, 16], memoryGb: [4, 8, 8, 16, 32],
    declaredBrowsers: [['chrome', 0.72], ['edge', 0.18], ['firefox', 0.06], ['opera', 0.04]],
  },
  mac_desktop: {
    deviceClass: 'desktop', os: 'macOS', touch: false, weightVn: 0.12, weightGlobal: 0.22,
    screens: [[1512, 982, 2], [1728, 1117, 2], [1440, 900, 2], [1920, 1080, 2]],
    cores: [8, 10, 12], memoryGb: [null],
    declaredBrowsers: [['safari', 0.48], ['chrome', 0.44], ['edge', 0.04], ['firefox', 0.04]],
  },
  linux_desktop: {
    deviceClass: 'desktop', os: 'Linux', touch: false, weightVn: 0.03, weightGlobal: 0.06,
    screens: [[1920, 1080, 1], [1366, 768, 1], [2560, 1440, 1]],
    cores: [4, 8, 12, 16], memoryGb: [8, 16, 32],
    declaredBrowsers: [['chrome', 0.55], ['firefox', 0.40], ['edge', 0.05]],
  },
  chromebook: {
    deviceClass: 'desktop', os: 'ChromeOS', touch: false, weightVn: 0.03, weightGlobal: 0.04,
    screens: [[1366, 768, 1], [1536, 864, 1.25], [1920, 1080, 1]],
    cores: [4, 8], memoryGb: [4, 8],
    declaredBrowsers: [['chrome', 1]],
  },
  ipad: {
    deviceClass: 'tablet', os: 'iOS', touch: true, weightVn: 0.45, weightGlobal: 0.55,
    screens: [[820, 1180, 2], [1024, 1366, 2], [768, 1024, 2]],
    cores: [8], memoryGb: [null],
    declaredBrowsers: [['safari', 0.82], ['chrome', 0.18]],
  },
  android_tablet: {
    deviceClass: 'tablet', os: 'Android', touch: true, weightVn: 0.55, weightGlobal: 0.45,
    screens: [[800, 1280, 2], [753, 1205, 2.25], [1024, 1600, 2]],
    cores: [6, 8], memoryGb: [4, 8],
    declaredBrowsers: [['chrome', 0.85], ['samsung', 0.10], ['firefox', 0.05]],
  },
};

const CHROMIUM_FAMILY = new Set(['chrome', 'edge', 'samsung', 'opera']);

function executionUa(deviceKind, os, browserFamily) {
  const v = ENGINE_MAJOR;
  const build = `${v}.0.${7000 + (v % 97) * 13}.72`;
  if (deviceKind === 'android_phone' || deviceKind === 'android_tablet') {
    const token = browserFamily === 'samsung' ? ` SamsungBrowser/27.0` : '';
    return `Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${build}${token} Mobile Safari/537.36`;
  }
  if (os === 'Windows') {
    const edge = browserFamily === 'edge' ? ` Edg/${build}` : '';
    return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${build} Safari/537.36${edge}`;
  }
  if (os === 'macOS') {
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${build} Safari/537.36`;
  }
  if (os === 'ChromeOS') {
    return `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${build} Safari/537.36`;
  }
  // iOS/iPadOS declared segments execute as Chromium on the host; the UA
  // stays a Chromium-family template and the mismatch is disclosed in
  // metadata (tier D), never patched into the page.
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${build} Safari/537.36`;
}

export function sampleIdentity(rng, persona) {
  const preset = PRESETS[persona.preset];
  const wanted = persona.digital.deviceClass;
  const kinds = Object.entries(DEVICE_CLASSES)
    .filter(([, def]) => def.deviceClass === wanted)
    .map(([value, def]) => ({
      value,
      weight: persona.preset === 'vn' ? def.weightVn : def.weightGlobal,
    }));
  const kind = rng.weighted(kinds);
  const def = DEVICE_CLASSES[kind];
  const [screenW, screenH, dpr] = def.screens[rng.int(0, def.screens.length - 1)];
  const declaredBrowser = rng.weighted(def.declaredBrowsers.map(([value, weight]) => ({ value, weight })));
  const executionBrowser = CHROMIUM_FAMILY.has(declaredBrowser) ? declaredBrowser : 'chrome';
  const engineMismatch = executionBrowser !== declaredBrowser || def.os === 'iOS';
  // Browser chrome eats vertical space on desktop; mobile browser UI too.
  const viewportH = Math.max(320, screenH - (wanted === 'desktop' ? rng.int(72, 128) : rng.int(48, 96)));
  const identity = {
    deviceKind: kind,
    deviceClass: def.deviceClass,
    os: def.os,
    declaredBrowser,
    executionBrowser,
    engineMismatch,
    userAgent: executionUa(kind, def.os, executionBrowser),
    platform: def.os === 'Windows' ? 'Win32' : def.os === 'macOS' ? 'MacIntel' : def.os === 'Android' ? 'Linux armv8l' : 'Linux x86_64',
    screen: { width: screenW, height: screenH, deviceScaleFactor: dpr },
    viewport: { width: screenW, height: viewportH },
    touch: def.touch,
    maxTouchPoints: def.touch ? rng.pick([5, 5, 10]) : 0,
    hardwareConcurrency: def.cores[rng.int(0, def.cores.length - 1)],
    deviceMemoryGb: def.memoryGb[rng.int(0, def.memoryGb.length - 1)],
    locale: preset.locale,
    languages: preset.languages,
    timezone: preset.timezone,
    colorScheme: rng.chance(0.38) ? 'dark' : 'light',
    reducedMotion: rng.chance(0.04),
    connection: persona.digital.connection,
    tier: 'N+D',
    deepSurfaces: 'host-truth-not-claimed',
  };
  return identity;
}

// Coherence validator: structural zeros and cross-field consistency.
// Returns a list of violation strings; empty means coherent.
export function validateIdentity(identity) {
  const violations = [];
  const def = DEVICE_CLASSES[identity.deviceKind];
  if (!def) return [`unknown deviceKind ${identity.deviceKind}`];
  if (def.deviceClass !== identity.deviceClass) violations.push('deviceClass mismatch');
  if (def.os !== identity.os) violations.push('os mismatch');
  if (def.touch !== identity.touch) violations.push('touch mismatch');
  if (identity.touch && identity.maxTouchPoints < 1) violations.push('touch without touch points');
  if (!identity.touch && identity.maxTouchPoints !== 0) violations.push('mouse device claims touch points');
  const screenOk = def.screens.some(([w, h, d]) => w === identity.screen.width && h === identity.screen.height && d === identity.screen.deviceScaleFactor);
  if (!screenOk) violations.push('screen/dpr pair not a real class for device');
  if (!def.cores.includes(identity.hardwareConcurrency)) violations.push('core count impossible for device');
  if (!def.memoryGb.includes(identity.deviceMemoryGb)) violations.push('deviceMemory impossible for device');
  if (identity.os === 'iOS' && identity.deviceMemoryGb !== null) violations.push('iOS claims deviceMemory');
  if (!def.declaredBrowsers.some(([b]) => b === identity.declaredBrowser)) violations.push('declared browser impossible for device');
  if (!CHROMIUM_FAMILY.has(identity.executionBrowser)) violations.push('execution browser not Chromium family');
  if (identity.viewport.width !== identity.screen.width) violations.push('viewport width differs from screen width');
  if (identity.viewport.height >= identity.screen.height) violations.push('viewport not smaller than screen');
  if (!identity.userAgent.includes(`Chrome/${ENGINE_MAJOR}.`)) violations.push('UA engine major mismatch');
  if (identity.declaredBrowser === 'safari' && identity.userAgent.includes('Version/')) violations.push('Safari UA faked in Chromium branch');
  return violations;
}

// NAT assignment (design 4.5): persona -> household -> network -> public IP
// pool label. Labels are synthetic pool ids declared in the trace; we never
// spoof source IPs. Sharing counts follow the design priors: fixed line
// mostly one household per IP with a CGNAT-shared minority, mobile cohorts
// share heavily, office/campus share by organization.
export function assignNetworks(rng, actors) {
  let householdSeq = 0;
  let ipSeq = 0;
  let i = 0;
  const networks = [];
  while (i < actors.length) {
    const householdSize = Math.min(actors.length - i, rng.weighted([
      { value: 1, weight: 0.42 }, { value: 2, weight: 0.30 },
      { value: 3, weight: 0.16 }, { value: 4, weight: 0.08 }, { value: 5, weight: 0.04 },
    ]));
    const householdId = `hh-${householdSeq++}`;
    const networkType = rng.weighted([
      { value: 'fixed', weight: 0.52 },
      { value: 'mobile_cgnat', weight: 0.30 },
      { value: 'office', weight: 0.11 },
      { value: 'campus', weight: 0.07 },
    ]);
    let publicIpId;
    let cohortSize;
    if (networkType === 'fixed' && rng.chance(0.80)) {
      publicIpId = `ip-${ipSeq++}`;
      cohortSize = householdSize;
    } else if (networkType === 'mobile_cgnat') {
      // Reuse an existing CGNAT pool most of the time: many households per IP.
      const pools = networks.filter((n) => n.networkType === 'mobile_cgnat');
      if (pools.length && rng.chance(0.92)) {
        const pool = pools[rng.int(0, pools.length - 1)];
        publicIpId = pool.publicIpId;
        cohortSize = pool.cohortSize + householdSize;
        pool.cohortSize = cohortSize;
      } else {
        publicIpId = `ip-${ipSeq++}`;
        cohortSize = householdSize;
        networks.push({ publicIpId, networkType, cohortSize });
      }
    } else {
      // Office/campus/fixed-shared: pool shared by a bounded cohort.
      const pools = networks.filter((n) => n.networkType === networkType && n.cohortSize < 48);
      if (pools.length && rng.chance(0.75)) {
        const pool = pools[rng.int(0, pools.length - 1)];
        publicIpId = pool.publicIpId;
        cohortSize = pool.cohortSize + householdSize;
        pool.cohortSize = cohortSize;
      } else {
        publicIpId = `ip-${ipSeq++}`;
        cohortSize = householdSize;
        networks.push({ publicIpId, networkType, cohortSize });
      }
    }
    for (let k = 0; k < householdSize; k++) {
      actors[i + k].network = { householdId, householdSize, networkType, publicIpId };
    }
    i += householdSize;
  }
  // Second pass so every actor sees the final cohort size of its pool.
  const finalCohort = {};
  for (const actor of actors) {
    finalCohort[actor.network.publicIpId] = (finalCohort[actor.network.publicIpId] || 0) + 1;
  }
  for (const actor of actors) {
    actor.network.cohortSize = finalCohort[actor.network.publicIpId];
  }
  return actors;
}

// Circadian arrival sampling (design 4.3): start times drawn from a
// normalized hour-density with evening peak and 4-5h trough, shifted by
// chronotype. Never uniform - uniform starts are the easiest synthetic tell.
export function circadianHourWeights(peakHour = 21, phaseShiftH = 0) {
  const weights = [];
  for (let h = 0; h < 24; h++) {
    const t = ((h - phaseShiftH) % 24 + 24) % 24;
    const evening = Math.exp(-((angularDistance(t, peakHour) ** 2) / (2 * 2.6 ** 2)));
    const morning = 0.55 * Math.exp(-((angularDistance(t, 9.5) ** 2) / (2 * 2.2 ** 2)));
    const lunch = 0.35 * Math.exp(-((angularDistance(t, 12.5) ** 2) / (2 * 1.4 ** 2)));
    const night = 0.045;
    weights.push(night + evening + morning + lunch);
  }
  return weights;
}

function angularDistance(a, b) {
  const d = Math.abs(a - b) % 24;
  return Math.min(d, 24 - d);
}

export function sampleStartOffsetSec(rng, peakHour, phaseShiftH) {
  const weights = circadianHourWeights(peakHour, phaseShiftH);
  const hour = rng.weighted(weights.map((weight, value) => ({ value, weight })));
  return Math.floor(hour * 3600 + rng.range(0, 3600));
}

export { round4 };
