// Runners: HTTP execution and Playwright browser pool execution of a plan.
//
// Guardrails are enforced here, not just documented: localhost by default,
// non-localhost requires an explicit own-target declaration, and a global
// request-rate cap applies to every mode. The runner never sends the
// ground-truth actor class to the target - a defense that reads the label
// would be grading itself. Declared metadata is limited to a synthetic
// IP-pool label and a session label (Tier D in the design).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function assertTargetAllowed(baseUrl, options = {}) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error(`invalid target URL: ${baseUrl}`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`target protocol must be http/https: ${url.protocol}`);
  }
  const host = url.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1'
    || host.endsWith('.local') || host === '0.0.0.0';
  if (!isLocal && !options.iOwnThisTarget) {
    throw new Error(
      `refusing non-localhost target ${host}: pass --i-own-this-target only for sites you own or are authorized to test`,
    );
  }
  return url;
}

// Token-bucket rate cap shared by all workers.
export class RateCap {
  constructor(requestsPerSecond) {
    this.rps = Math.min(200, Math.max(1, requestsPerSecond || 20));
    this.tokens = this.rps;
    this.lastRefill = Date.now();
    this.queue = Promise.resolve();
  }

  async acquire() {
    const run = async () => {
      for (;;) {
        const now = Date.now();
        const elapsed = (now - this.lastRefill) / 1000;
        this.tokens = Math.min(this.rps, this.tokens + elapsed * this.rps);
        this.lastRefill = now;
        if (this.tokens >= 1) {
          this.tokens -= 1;
          return;
        }
        const waitMs = Math.ceil(((1 - this.tokens) / this.rps) * 1000);
        await sleep(Math.min(waitMs, 250));
      }
    };
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function selectSessions(plan, options) {
  let sessions = plan.sessions;
  if (options.shard) {
    const [index, count] = options.shard;
    sessions = sessions.filter((s) => s.index % count === index);
  }
  if (options.resumeFrom) {
    const done = new Set(options.resumeFrom.map((r) => r.index));
    sessions = sessions.filter((s) => !done.has(s.index));
  }
  if (options.limit) sessions = sessions.slice(0, options.limit);
  return sessions;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length || 1) }, lane));
  return results;
}

export async function runHttp(plan, options = {}) {
  const base = assertTargetAllowed(options.baseUrl || 'http://127.0.0.1:4173', options);
  const concurrency = Math.min(64, Math.max(1, options.concurrency || 8));
  const timeScale = options.timeScale ?? 0.01;
  const cap = new RateCap(options.rateCapRps || 40);
  const sessions = selectSessions(plan, options);
  const started = Date.now();

  const results = await runPool(sessions, concurrency, async (actor) => {
    const responses = [];
    for (const page of actor.session.pages) {
      await cap.acquire();
      const url = new URL(page.path, base);
      let status = 0;
      let defense = 'unknown';
      let score = null;
      let error = null;
      try {
        const res = await fetch(url, {
          headers: {
            'user-agent': actor.declaredUserAgent || actor.identity.userAgent,
            'accept-language': actor.identity.languages.join(','),
            'x-hts-ip': actor.network.publicIpId,
            'x-hts-session': `s-${actor.index}`,
          },
          redirect: 'manual',
        });
        status = res.status;
        defense = res.headers.get('x-hts-defense') || 'unknown';
        score = Number(res.headers.get('x-hts-score'));
        await res.arrayBuffer();
        // JS-capable classes emit the beacon a real browser would; naive
        // HTTP scrapers and declared bots do not, which is itself a signal
        // the twin defense is allowed to use.
        const emitsBeacon = ['human', 'headless_scraper', 'adaptive_bot', 'herd_bot', 'form_abuse_bot', 'ai_agent']
          .includes(actor.actorClass);
        if (emitsBeacon) {
          await fetch(new URL('/beacon', base), {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-hts-ip': actor.network.publicIpId,
              'x-hts-session': `s-${actor.index}`,
            },
            body: JSON.stringify({ path: page.path }),
          }).catch(() => {});
        }
      } catch (err) {
        error = String(err.message || err);
      }
      responses.push({ step: page.step, path: page.path, status, defense, score, error });
      const dwellMs = Math.min(4000, page.dwellSec * 1000 * timeScale);
      if (dwellMs > 1) await sleep(dwellMs);
    }
    return { index: actor.index, actorClass: actor.actorClass, mode: 'http', responses };
  });

  return {
    kind: 'run', mode: 'http', baseUrl: base.origin,
    sessionsRun: results.length,
    wallMs: Date.now() - started,
    rateCapRps: cap.rps,
    results,
  };
}

async function loadPlaywrightCore() {
  try {
    return await import('playwright-core');
  } catch {
    const candidates = [
      process.env.HTS_PLAYWRIGHT_CORE,
    ].filter(Boolean);
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return import(candidate);
    }
    throw new Error(
      'playwright-core not installed. Run npm install (it is an optional dependency) or set HTS_PLAYWRIGHT_CORE to its index.mjs path.',
    );
  }
}

export function findChromiumExecutable() {
  const candidates = [process.env.HTS_CHROMIUM].filter(Boolean);
  const cache = path.join(os.homedir(), '.cache/ms-playwright');
  if (fs.existsSync(cache)) {
    for (const entry of fs.readdirSync(cache).sort().reverse()) {
      candidates.push(path.join(cache, entry, 'chrome-headless-shell-linux64/chrome-headless-shell'));
      candidates.push(path.join(cache, entry, 'chrome-linux64/chrome'));
    }
  }
  candidates.push('/opt/meta-chromium/chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome');
  return candidates.find((c) => c && fs.existsSync(c)) || null;
}

export async function runBrowser(plan, options = {}) {
  const base = assertTargetAllowed(options.baseUrl || 'http://127.0.0.1:4173', options);
  const concurrency = Math.min(16, Math.max(1, options.concurrency || 4));
  const timeScale = options.timeScale ?? 0.01;
  const cap = new RateCap(options.rateCapRps || 40);
  const sessions = selectSessions(plan, options);
  const { chromium } = await loadPlaywrightCore();
  const executablePath = options.executablePath || findChromiumExecutable();
  if (!executablePath) {
    throw new Error('no Chromium executable found; set HTS_CHROMIUM or install a Playwright Chromium build');
  }
  const browser = await chromium.launch({ executablePath, headless: true });
  const started = Date.now();
  try {
    const results = await runPool(sessions, concurrency, async (actor) => {
      const context = await browser.newContext({
        userAgent: actor.declaredUserAgent || actor.identity.userAgent,
        viewport: actor.identity.viewport,
        screen: { width: actor.identity.screen.width, height: actor.identity.screen.height },
        deviceScaleFactor: Math.min(3, actor.identity.screen.deviceScaleFactor),
        isMobile: actor.identity.deviceClass === 'phone',
        hasTouch: actor.identity.touch,
        locale: actor.identity.locale,
        timezoneId: actor.identity.timezone === 'UTC' ? 'UTC' : actor.identity.timezone,
        colorScheme: actor.identity.colorScheme,
        reducedMotion: actor.identity.reducedMotion ? 'reduce' : 'no-preference',
        extraHTTPHeaders: {
          'x-hts-ip': actor.network.publicIpId,
          'x-hts-session': `s-${actor.index}`,
        },
      });
      const page = await context.newPage();
      const responses = [];
      try {
        for (const planned of actor.session.pages) {
          await cap.acquire();
          const url = new URL(planned.path, base).toString();
          let status = 0;
          let defense = 'unknown';
          let score = null;
          let error = null;
          try {
            const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
            status = res ? res.status() : 0;
            const headers = res ? res.headers() : {};
            defense = headers['x-hts-defense'] || 'unknown';
            score = Number(headers['x-hts-score']);
            // Act out a scaled slice of the planned behavior: scroll depth,
            // one mouse move + click attempt, typing where a field exists.
            const depth = planned.scroll?.depthFraction || 0;
            if (depth > 0.05) {
              await page.evaluate((d) => window.scrollTo(0, document.body.scrollHeight * d), depth).catch(() => {});
            }
            if (planned.clicks?.length && actor.identity.deviceClass === 'desktop') {
              const vw = actor.identity.viewport.width;
              const vh = actor.identity.viewport.height;
              await page.mouse.move(vw * 0.3, vh * 0.35, { steps: 14 }).catch(() => {});
              await page.mouse.move(vw * 0.55, vh * 0.5, { steps: 18 }).catch(() => {});
            }
            if (planned.typing) {
              const field = page.locator('input').first();
              if (await field.count().catch(() => 0)) {
                await field.fill(planned.typing.text).catch(() => {});
              }
            }
          } catch (err) {
            error = String(err.message || err).slice(0, 240);
          }
          responses.push({ step: planned.step, path: planned.path, status, defense, score, error });
          const dwellMs = Math.min(2500, planned.dwellSec * 1000 * timeScale);
          if (dwellMs > 1) await sleep(dwellMs);
        }
      } finally {
        await context.close().catch(() => {});
      }
      return { index: actor.index, actorClass: actor.actorClass, mode: 'browser', responses };
    });
    return {
      kind: 'run', mode: 'browser', baseUrl: base.origin,
      sessionsRun: results.length,
      wallMs: Date.now() - started,
      rateCapRps: cap.rps,
      executablePath,
      results,
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
