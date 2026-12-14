// Example 01: generate a seeded plan and count actors per ground-truth class.
// Run: node examples/01-plan-and-count.js
import { generatePlan } from '../src/index.js';

const plan = generatePlan({
  sessions: 1000,
  seed: 42,
  site: 'commerce',
  region: 'vietnam',
  mixture: 'defense-stress',
});

const byClass = {};
for (const s of plan.sessions ?? plan) {
  const cls = s.actorClass ?? s.class ?? 'unknown';
  byClass[cls] = (byClass[cls] ?? 0) + 1;
}
console.log('sessions:', (plan.sessions ?? plan).length);
console.log(byClass);
