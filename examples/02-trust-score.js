// Example 02: print the composite trust score with its per-layer table.
// The layer table always prints next to the composite - weakest layer included.
// Run: node examples/02-trust-score.js
import { computeTrust } from '../src/index.js';

const trust = computeTrust();
console.log('composite:', trust.compositePercent.toFixed(2) + '%');
for (const layer of trust.layers) {
  console.log(
    layer.layer.padEnd(20),
    layer.score.toFixed(1).padStart(5),
    layer.evidence,
  );
}
