const assert = require('assert');
const { hungarianMax, applyOrderPrior } = require('./clip_matcher');

// Test optimal 1-to-1 assignment (where greedy would fail!)
// Panel 0: [0.9 to Scene 0, 0.1 to Scene 1]
// Panel 1: [0.95 to Scene 0, 0.8 to Scene 1]
// Greedy picks (1->0: 0.95) + (0->1: 0.1) = 1.05
// Hungarian picks (0->0: 0.9) + (1->1: 0.8) = 1.70
const matches = hungarianMax([
  [0.9, 0.1],
  [0.95, 0.8]
]);

const byRow = new Map(matches.map(m => [m.row, m.col]));
assert.strictEqual(byRow.get(0), 0);
assert.strictEqual(byRow.get(1), 1);

// Rectangular matrix (more scenes than panels)
const rect = hungarianMax([
  [0.2, 0.8, 0.5],
  [0.9, 0.1, 0.3]
]);
const rectByRow = new Map(rect.map(m => [m.row, m.col]));
assert.strictEqual(rectByRow.get(0), 1);
assert.strictEqual(rectByRow.get(1), 0);

// Order-aware prior breaks near-ties in favor of script/storyboard sequence
const tied = applyOrderPrior([
  [0.25, 0.26],
  [0.26, 0.25]
], 0.04);
const tiedMatches = new Map(hungarianMax(tied).map(m => [m.row, m.col]));
assert.strictEqual(tiedMatches.get(0), 0);
assert.strictEqual(tiedMatches.get(1), 1);

// Strong visual match still overrides order prior
const strong = applyOrderPrior([
  [0.10, 0.50],
  [0.50, 0.10]
], 0.04);
const strongMatches = new Map(hungarianMax(strong).map(m => [m.row, m.col]));
assert.strictEqual(strongMatches.get(0), 1);
assert.strictEqual(strongMatches.get(1), 0);

console.log('CLIP Hungarian matcher OK');
