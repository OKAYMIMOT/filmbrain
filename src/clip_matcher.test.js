const assert = require('assert');
const { hungarianMax } = require('./clip_matcher');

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

console.log('CLIP Hungarian matcher OK');
