const assert = require('assert');
const {
  buildDescribeBatchRequest,
  buildAlignAndVerifyRequest,
  buildGeminiRequest,
  parseGeminiMatches,
  matchPanelsWithGemini
} = require('./vision_matcher');

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const scenes = [
  { number: '10-1', int_ext: 'EXT', location: 'ROOFTOP', tod: 'DUSK', frameNotes: 'WS skyline silhouette', requirements: ['drone'], description: 'Maya looks at skyline', characters: ['MAYA'] },
  { number: '1-1', int_ext: 'INT', location: 'COFFEE SHOP', tod: 'DAY', frameNotes: 'CU hands pouring espresso', requirements: ['espresso machine'], description: 'Barista pours espresso', characters: ['BARISTA'] },
  { number: '2-1', int_ext: 'EXT', location: 'PARKING LOT', tod: 'DAY', frameNotes: 'MS red sedan', requirements: ['red sedan'], description: 'Car leaves lot', characters: ['ALEX'] }
];

const panels = [
  { shotId: '', caption: 'coffee cup', dataUrl: TINY_PNG },
  { shotId: '', caption: 'car leaving', dataUrl: TINY_PNG },
  { shotId: '', caption: 'rooftop', dataUrl: TINY_PNG }
];

// 1. Legacy single-pass request sorts scenes in script order (1-1, 2-1, 10-1) and includes framing/props
const req = buildGeminiRequest(panels, scenes);
assert.deepStrictEqual(req.uniqueScenes.map(s => s.number), ['1-1', '2-1', '10-1']);
assert.strictEqual(req.validPanels.length, 3);
assert.ok(req.body.contents[0].parts[0].text.includes('CU hands pouring espresso'));
assert.ok(req.body.contents[0].parts[0].text.includes('espresso machine'));

// 2. Pass 1 batch request includes inline_data for each panel in batch
const batchReq = buildDescribeBatchRequest(req.validPanels.slice(0, 2));
assert.strictEqual(batchReq.contents[0].parts.filter(p => p.inline_data).length, 2);

// 3. Pass 2 Align & Self-Verify request includes memory examples and full schedule details
const alignReq = buildAlignAndVerifyRequest(
  [{ panelIndex: 0, visibleId: '', shotType: 'CU', intExt: 'INT', setting: 'cafe', subjectsAndProps: 'espresso cup', action: 'pouring' }],
  req.uniqueScenes,
  [{ visual_summary: 'WS · EXT · street · car', scene_number: '2-1', scene_desc: 'PARKING LOT - Car leaves lot' }]
);
const alignPrompt = alignReq.contents[0].parts[0].text;
assert.ok(alignPrompt.includes('LEARNED EXAMPLES FROM USER CORRECTIONS'));
assert.ok(alignPrompt.includes('STEP 2 — SELF-VERIFY & AUDIT'));
assert.ok(alignPrompt.includes('CU hands pouring espresso'));

// 4. End-to-end Two-Pass mocked fetch call (Pass 1 describe + Pass 2 align/verify)
(async () => {
  let callCount = 0;
  const mockFetch = async (_url, opts) => {
    callCount++;
    const body = JSON.parse(opts.body);
    const hasImages = body.contents[0].parts.some(p => p.inline_data);
    if (hasImages) {
      // Pass 1 response
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  panels: [
                    { panelIndex: 0, visibleId: '', shotType: 'CU', intExt: 'INT', setting: 'coffee shop', subjectsAndProps: 'espresso cup', action: 'pouring espresso' },
                    { panelIndex: 1, visibleId: '', shotType: 'MS', intExt: 'EXT', setting: 'parking lot', subjectsAndProps: 'red sedan', action: 'driving away' },
                    { panelIndex: 2, visibleId: '', shotType: 'WS', intExt: 'EXT', setting: 'rooftop', subjectsAndProps: 'Maya', action: 'looking over skyline' }
                  ]
                })
              }]
            }
          }]
        })
      };
    }
    // Pass 2 response
    return {
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                matches: [
                  { panelIndex: 0, scene: '1.1', confidence: 0.99, reason: 'CU espresso pour matches 1-1' },
                  { panelIndex: 1, scene: '2-1', confidence: 0.98, reason: 'EXT red sedan matches 2-1' },
                  { panelIndex: 2, scene: '10-1', confidence: 0.99, reason: 'WS rooftop skyline matches 10-1' }
                ]
              })
            }]
          }
        }]
      })
    };
  };

  const res = await matchPanelsWithGemini('test-key', panels, scenes, { fetch: mockFetch, batchSize: 8 });
  assert.strictEqual(callCount, 2, 'Expected 1 describe batch + 1 align/verify call');
  assert.strictEqual(res.length, 3);
  assert.strictEqual(res[0].scene, '1-1');
  assert.ok(res[0].visualSummary.includes('espresso'));
  assert.strictEqual(res[1].scene, '2-1');
  assert.strictEqual(res[2].scene, '10-1');
  console.log('Gemini Two-Pass holistic vision matcher OK');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
