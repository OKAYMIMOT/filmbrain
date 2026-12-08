const assert = require('assert');
const { buildGeminiRequest, parseGeminiMatches, matchPanelsWithGemini } = require('./vision_matcher');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const scenes = [
  { number: '10-1', location: 'ROOFTOP', description: 'Maya looks at skyline', characters: ['MAYA'] },
  { number: '1-1', location: 'COFFEE SHOP', description: 'Barista pours espresso', characters: ['BARISTA'] },
  { number: '2-1', location: 'PARKING LOT', description: 'Car leaves lot', characters: ['ALEX'] }
];

const panels = [
  { shotId: '', caption: 'coffee cup', dataUrl: TINY_PNG },
  { shotId: '', caption: 'car leaving', dataUrl: TINY_PNG },
  { shotId: '', caption: 'rooftop', dataUrl: TINY_PNG }
];

// 1. Request sorts scenes in script order (1-1, 2-1, 10-1) and attaches inline_data for all panels
const req = buildGeminiRequest(panels, scenes);
assert.deepStrictEqual(req.uniqueScenes.map(s => s.number), ['1-1', '2-1', '10-1']);
assert.strictEqual(req.validPanels.length, 3);
assert.strictEqual(req.body.generationConfig.responseMimeType, 'application/json');
const imageParts = req.body.contents[0].parts.filter(p => p.inline_data);
assert.strictEqual(imageParts.length, 3);

// 2. Parser validates scene IDs, deduplicates panel indices, and normalizes formats
const fakeResp = {
  candidates: [{
    content: {
      parts: [{
        text: JSON.stringify({
          matches: [
            { panelIndex: 0, scene: '1.1', confidence: 0.98, reason: 'espresso cup' },
            { panelIndex: 1, scene: '2-1', confidence: 0.96, reason: 'sedan in lot' },
            { panelIndex: 2, scene: '10-1', confidence: 0.99, reason: 'skyline' },
            { panelIndex: 99, scene: '1-1', confidence: 0.5 } // invalid panelIndex ignored
          ]
        })
      }]
    }
  }]
};
const parsed = parseGeminiMatches(fakeResp, req.validPanels, req.uniqueScenes);
assert.strictEqual(parsed.length, 3);
assert.strictEqual(parsed[0].scene, '1-1');
assert.strictEqual(parsed[1].scene, '2-1');
assert.strictEqual(parsed[2].scene, '10-1');
assert.strictEqual(parsed[0].source, 'gemini-vision');

// 3. End-to-end mocked fetch call
(async () => {
  const res = await matchPanelsWithGemini('test-key', panels, scenes, {
    fetch: async () => ({ ok: true, json: async () => fakeResp })
  });
  assert.strictEqual(res.length, 3);
  assert.strictEqual(res[0].scene, '1-1');
  console.log('Gemini holistic vision matcher OK');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
