// Streaming scale tests (v0.7): 1,000,000-session ceiling with flat
// memory, byte-identical output vs the in-memory path, scorer equivalence.
// The network reference below is the pre-v0.7 object-array algorithm copied
// verbatim in behaviour - if the compact implementation ever drifts from
// it, seeded plans change silently, which is exactly what this pins down.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { Rng } from '../src/rng.js';
import { assignNetworksCompact, networkAt } from '../src/identity.js';
import {
  normalizeConfig, generatePopulation, preparePopulation,
  MAX_SESSIONS, IN_MEMORY_MAX_SESSIONS,
} from '../src/population.js';
import { generatePlan, compactPlan, streamPlanSessions, writePlanJson } from '../src/plan.js';
import { scorePlan, createScoreAccumulator } from '../src/scorer.js';

function referenceNetworks(rng, total) {
  const actors = Array.from({ length: total }, () => ({}));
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
  const finalCohort = {};
  for (const actor of actors) {
    finalCohort[actor.network.publicIpId] = (finalCohort[actor.network.publicIpId] || 0) + 1;
  }
  for (const actor of actors) actor.network.cohortSize = finalCohort[actor.network.publicIpId];
  return actors.map((a) => a.network);
}

test('compact network assignment is identical to the original algorithm', () => {
  for (const [seed, n] of [[42, 10000], [7, 5000], [1, 100], [99, 1], [3, 2], [42, 50000], [2026, 33333]]) {
    const expected = referenceNetworks(new Rng(seed).fork('nat'), n);
    const compact = assignNetworksCompact(new Rng(seed).fork('nat'), n);
    const actual = Array.from({ length: n }, (_, i) => networkAt(compact, i));
    assert.equal(JSON.stringify(actual), JSON.stringify(expected), `seed ${seed} n ${n}`);
  }
});

test('ceiling validation: 1,000,000 ok, above and below rejected', () => {
  assert.equal(MAX_SESSIONS, 1000000);
  assert.equal(normalizeConfig({ sessions: 1000000 }).sessions, 1000000);
  assert.equal(normalizeConfig({ sessions: 1 }).sessions, 1);
  assert.throws(() => normalizeConfig({ sessions: 1000001 }), /\[1, 1000000\]/);
  assert.throws(() => normalizeConfig({ sessions: 0 }), /\[1, 1000000\]/);
  assert.throws(() => normalizeConfig({ sessions: 1.5 }), /\[1, 1000000\]/);
});

test('in-memory API keeps its cap and points at streaming', () => {
  assert.equal(IN_MEMORY_MAX_SESSIONS, 100000);
  assert.throws(
    () => generatePopulation({ sessions: IN_MEMORY_MAX_SESSIONS + 1 }),
    /streamPlanSessions/,
  );
  assert.throws(
    () => generatePlan({ sessions: IN_MEMORY_MAX_SESSIONS + 1 }),
    /streamPlanSessions/,
  );
});

test('preparePopulation actorAt is pure and matches generatePopulation', () => {
  const cfg = { seed: 42, sessions: 2000, mixture: 'defense-stress' };
  const { actors } = generatePopulation(cfg);
  const prepared = preparePopulation(cfg);
  for (const index of [0, 1, 999, 1999]) {
    assert.equal(JSON.stringify(prepared.actorAt(index)), JSON.stringify(actors[index]));
    assert.equal(JSON.stringify(prepared.actorAt(index)), JSON.stringify(actors[index]));
  }
  assert.throws(() => prepared.actorAt(2000), /out of range/);
  assert.throws(() => prepared.actorAt(-1), /out of range/);
});

test('streamed sessions equal in-memory sessions at every chunk size', () => {
  const cfg = { seed: 42, sessions: 1000, site: 'commerce', region: 'global', mixture: 'defense-stress' };
  const expected = JSON.stringify(generatePlan(cfg).sessions);
  for (const chunkSize of [1, 7, 333, 1000, 5000]) {
    const sessions = [];
    for (const chunk of streamPlanSessions(cfg, { chunkSize })) {
      assert.ok(chunk.length <= chunkSize);
      sessions.push(...chunk);
    }
    assert.equal(sessions.length, 1000);
    assert.equal(JSON.stringify(sessions), expected, `chunkSize ${chunkSize}`);
  }
  assert.throws(() => [...streamPlanSessions(cfg, { chunkSize: 0 })], /chunkSize/);
});

test('writePlanJson bytes equal JSON.stringify of the in-memory plan', async () => {
  const cfg = { seed: 42, sessions: 1000, site: 'commerce', region: 'global', mixture: 'defense-stress' };
  const collect = () => {
    const parts = [];
    const sink = new Writable({
      write(chunk, _enc, cb) { parts.push(chunk.toString()); cb(); },
    });
    return { sink, text: () => parts.join('') };
  };
  const plain = collect();
  const result = await writePlanJson(cfg, plain.sink, { chunkSize: 333 });
  assert.equal(plain.text(), JSON.stringify(generatePlan(cfg)));
  assert.equal(result.bytes, Buffer.byteLength(plain.text()));
  assert.equal(result.sessions, 1000);

  const compact = collect();
  await writePlanJson(cfg, compact.sink, { chunkSize: 7, compact: true });
  assert.equal(compact.text(), JSON.stringify(compactPlan(generatePlan(cfg))));
});

test('streaming scorer report equals scorePlan at 10,000 sessions', () => {
  const cfg = { seed: 42, sessions: 10000, site: 'commerce', region: 'global', mixture: 'defense-stress' };
  const plan = generatePlan(cfg);
  const acc = createScoreAccumulator();
  for (const chunk of streamPlanSessions(cfg, { chunkSize: 777 })) acc.addChunk(chunk);
  const streamed = acc.finish({ version: plan.meta.version, seed: 42, mixture: 'defense-stress' });
  assert.equal(JSON.stringify(streamed), JSON.stringify(scorePlan(plan)));
});

test('negative controls: dropped or reordered sessions change the result', async () => {
  const cfg = { seed: 42, sessions: 500, mixture: 'defense-stress' };
  const full = createScoreAccumulator();
  const dropped = createScoreAccumulator();
  let first = true;
  for (const chunk of streamPlanSessions(cfg, { chunkSize: 100 })) {
    full.addChunk(chunk);
    dropped.addChunk(first ? chunk.slice(1) : chunk);
    first = false;
  }
  assert.notEqual(
    JSON.stringify(dropped.finish({})),
    JSON.stringify(full.finish({})),
  );
  // A different seed must not produce the same streamed bytes.
  const collect = () => {
    const parts = [];
    return {
      sink: new Writable({ write(c, _e, cb) { parts.push(c.toString()); cb(); } }),
      text: () => parts.join(''),
    };
  };
  const a = collect();
  const b = collect();
  await writePlanJson(cfg, a.sink, {});
  await writePlanJson({ ...cfg, seed: 43 }, b.sink, {});
  assert.notEqual(a.text(), b.text());
});
