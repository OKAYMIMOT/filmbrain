const assert = require('assert');
const {
  hungarianMax,
  applyOrderPrior,
  compareScriptOrder,
  extractShotIdsFromText,
  lexicalSimilarity,
  fuseSignalMatrix
} = require('./clip_matcher');

// 1. Optimal 1-to-1 assignment (where greedy would fail)
const matches = hungarianMax([
  [0.9, 0.1],
  [0.95, 0.8]
]);
const byRow = new Map(matches.map(m => [m.row, m.col]));
assert.strictEqual(byRow.get(0), 0);
assert.strictEqual(byRow.get(1), 1);

// 2. Rectangular matrix (more scenes than panels)
const rect = hungarianMax([
  [0.2, 0.8, 0.5],
  [0.9, 0.1, 0.3]
]);
const rectByRow = new Map(rect.map(m => [m.row, m.col]));
assert.strictEqual(rectByRow.get(0), 1);
assert.strictEqual(rectByRow.get(1), 0);

// 3. Order-aware prior breaks near-ties in favor of script/storyboard sequence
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

// 4. Natural script-order sorting (prevents shoot-day shuffle or "10-1" before "2-1")
const unsorted = ['10-1', '2-1', '1-2', '2A-1', '1-1'];
const sorted = [...unsorted].sort(compareScriptOrder);
assert.deepStrictEqual(sorted, ['1-1', '1-2', '2-1', '2A-1', '10-1']);

// 5. Expanded OCR shot/scene ID extraction
assert.ok(extractShotIdsFromText('SC 4A wide on kitchen').includes('4A'));
assert.ok(extractShotIdsFromText('Scene 12-2 car pull up').includes('12-2'));
assert.ok(extractShotIdsFromText('04.01 close up').includes('4-1'));
assert.ok(extractShotIdsFromText('Shot 3').includes('3'));

// 6. Lexical similarity filters stop words and rewards content matches
assert.ok(
  lexicalSimilarity('barista pours espresso cup', 'INT. COFFEE SHOP - Barista pours steaming espresso cup') >
  lexicalSimilarity('barista pours espresso cup', 'EXT. PARKING LOT - Car speeds away')
);

// 7. Multi-signal fusion resolves noisy visual scores automatically via captions + IDs + script order
const scenes = [
  { number: '1-1', location: 'COFFEE SHOP', description: 'Barista pours espresso', characters: ['MAYA'] },
  { number: '2-1', location: 'PARKING LOT', description: 'Red sedan speeds away', characters: ['ALEX'] },
  { number: '3-1', location: 'ROOFTOP', description: 'Maya looks over city skyline', characters: ['MAYA'] }
];
const panels = [
  { shotId: '', caption: 'Maya pours espresso at counter' },
  { shotId: '', caption: 'Scene 2-1 red sedan leaves lot' },
  { shotId: '', caption: 'skyline sunset rooftop view' }
];
// Deliberately inverted/noisy visual CLIP scores
const noisyVisual = [
  [0.20, 0.24, 0.22],
  [0.23, 0.19, 0.22],
  [0.25, 0.24, 0.21]
];
const fused = fuseSignalMatrix({ visualScores: noisyVisual, panels, uniqueScenes: scenes });
const fusedAssigned = new Map(hungarianMax(fused).map(m => [m.row, scenes[m.col].number]));
assert.strictEqual(fusedAssigned.get(0), '1-1');
assert.strictEqual(fusedAssigned.get(1), '2-1');
assert.strictEqual(fusedAssigned.get(2), '3-1');

console.log('CLIP multi-signal matcher OK');
