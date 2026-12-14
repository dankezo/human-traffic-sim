import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generatePlan } from '../src/plan.js';
import { createTwin } from '../src/twin.js';
import { runHttp, runBrowser, assertTargetAllowed, RateCap } from '../src/runner.js';
import {
  scorePlan, scoreNegativeControls, mutationCheck, compareToTraceEvents, realismFlags,
} from '../src/scorer.js';

test('guardrail refuses non-localhost without own-target declaration', () => {
  assert.throws(() => assertTargetAllowed('https://example.com'), /refusing non-localhost/);
  assert.ok(assertTargetAllowed('https://example.com', { iOwnThisTarget: true }));
  assert.ok(assertTargetAllowed('http://127.0.0.1:4173'));
  assert.ok(assertTargetAllowed('http://localhost:4173'));
  assert.throws(() => assertTargetAllowed('ftp://localhost'), /protocol/);
});

test('rate cap actually throttles', async () => {
  const cap = new RateCap(20);
  const started = Date.now();
  for (let i = 0; i < 30; i++) await cap.acquire();
  const elapsed = Date.now() - started;
  // Burst of 20 is free; the next 10 at 20 rps take about 500 ms.
  assert.ok(elapsed >= 350, `elapsed ${elapsed} ms`);
  assert.ok(elapsed < 4000, `elapsed ${elapsed} ms`);
});

test('twin serves pages, robots, health, and defense headers', async () => {
  const twin = createTwin();
  const { url } = await twin.listen(0);
  try {
    for (const path of ['/', '/list', '/article?id=2', '/product?id=3', '/search', '/form', '/cart', '/login', '/checkout', '/account']) {
      const res = await fetch(url + path);
      assert.equal(res.status, 200, path);
      assert.ok(res.headers.get('x-hts-defense'), path);
      await res.text();
    }
    const robots = await fetch(`${url}/robots.txt`);
    assert.match(await robots.text(), /User-agent/);
    const health = await fetch(`${url}/health`);
    assert.equal((await health.json()).ok, true);
  } finally {
    await twin.close();
  }
});

test('http run against twin: mixture executes, scorer reports per class', async () => {
  const twin = createTwin();
  const { url } = await twin.listen(0);
  try {
    const plan = generatePlan({ seed: 5, sessions: 120, mixture: 'defense-stress' });
    const run = await runHttp(plan, { baseUrl: url, concurrency: 12, timeScale: 0.002, rateCapRps: 120 });
    assert.equal(run.sessionsRun, 120);
    const responses = run.results.flatMap((r) => r.responses);
    assert.ok(responses.length > 400);
    assert.ok(responses.every((r) => !r.error), 'no transport errors');
    const report = scorePlan(plan, run);
    assert.ok(report.perClass.human.sessions > 50);
    assert.ok(report.perClass.human.targetResponses > 0);
    assert.ok(report.perClass.naive_scraper.recordsP50 > report.perClass.human.recordsP50);
    assert.deepEqual(report.realismFlags, []);
  } finally {
    await twin.close();
  }
});

test('browser smoke against twin with real Chromium', async (t) => {
  const twin = createTwin();
  const { url } = await twin.listen(0);
  try {
    const plan = generatePlan({ seed: 6, sessions: 8, mixture: 'realistic-web' });
    let run;
    try {
      run = await runBrowser(plan, { baseUrl: url, concurrency: 4, timeScale: 0.002, rateCapRps: 60 });
    } catch (err) {
      if (/playwright-core not installed|no Chromium/.test(err.message)) { t.skip(err.message); return; }
      throw err;
    }
    assert.equal(run.sessionsRun, 8);
    const responses = run.results.flatMap((r) => r.responses);
    assert.ok(responses.length >= 8);
    const ok = responses.filter((r) => r.status === 200).length;
    assert.ok(ok / responses.length > 0.8, `browser 200 share ${ok}/${responses.length}`);
    assert.ok(twin.stats.beacons > 0, 'browser JS beacon fired');
  } finally {
    await twin.close();
  }
});

test('scorer flags every robotic negative control', () => {
  const results = scoreNegativeControls();
  for (const [name, result] of Object.entries(results)) {
    assert.ok(result.flagged, `${name} not flagged`);
  }
});

test('mutation check: scorer notices each broken mechanism', () => {
  const plan = generatePlan({ seed: 42, sessions: 1500, mixture: 'defense-stress' });
  const results = mutationCheck(plan);
  for (const [name, result] of Object.entries(results)) {
    assert.ok(result.noticed, `${name} mutation not noticed`);
  }
});

test('tradeoff curve: FP stays low while recall and containment rise', () => {
  const plan = generatePlan({ seed: 42, sessions: 10000, mixture: 'defense-stress' });
  const report = scorePlan(plan);
  const at50 = report.tradeoff.find((t) => t.threshold === 50);
  assert.ok(at50.humanFalsePositiveRate <= 0.01, `human FP ${at50.humanFalsePositiveRate}`);
  assert.ok(at50.badBotRecall >= 0.65, `bad recall ${at50.badBotRecall}`);
  assert.ok(at50.badBotYieldRemainingShare <= 0.45, `yield remaining ${at50.badBotYieldRemainingShare}`);
  assert.ok(at50.goodBotPassRate >= 0.7, `good pass ${at50.goodBotPassRate}`);
  assert.deepEqual(report.realismFlags, []);
  assert.ok(report.humanDistribution.fitts.r2 > 0.6);
});

test('realism flags clean on human-only plan', () => {
  const plan = generatePlan({ seed: 3, sessions: 3000, mixture: 'human-only' });
  assert.deepEqual(realismFlags(plan.sessions), []);
});
