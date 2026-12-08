const { compareScriptOrder } = require('./clip_matcher');

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

function parseDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[^;]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

function normalizeSceneId(id) {
  return String(id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
}

/**
 * Build the multimodal Gemini API payload containing:
 * - The full script-ordered scene/frame list
 * - Every numbered storyboard panel image (plus any OCR caption hint)
 * so Gemini 2.5 Flash reasons holistically across the entire storyboard in one call.
 */
function buildGeminiRequest(panels, scenes) {
  const uniqueScenes = [];
  const seen = new Set();
  for (const s of scenes || []) {
    const key = normalizeSceneId(s.number);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueScenes.push({
      number: s.number,
      key,
      location: String(s.location || '').trim(),
      heading: String(s.heading || '').trim(),
      characters: Array.isArray(s.characters) ? s.characters.filter(Boolean) : [],
      description: String(s.description || '').replace(/\s+/g, ' ').trim().slice(0, 220)
    });
  }
  uniqueScenes.sort((a, b) => compareScriptOrder(a.number, b.number));

  const validPanels = [];
  for (let i = 0; i < (panels || []).length; i++) {
    const p = panels[i];
    const parsed = parseDataUrl(p?.dataUrl);
    if (!parsed) continue;
    validPanels.push({
      panelIndex: i,
      shotId: String(p.shotId || '').trim(),
      caption: String(p.caption || '').trim().slice(0, 180),
      mimeType: parsed.mimeType,
      data: parsed.data
    });
  }

  const sceneLines = uniqueScenes.map((s, idx) => {
    const parts = [`${idx + 1}. Scene/Shot "${s.number}"`];
    if (s.location) parts.push(`Loc: ${s.location}`);
    if (s.characters.length) parts.push(`Cast: ${s.characters.join(', ')}`);
    if (s.description) parts.push(`Action: ${s.description}`);
    else if (s.heading) parts.push(`Heading: ${s.heading}`);
    return parts.join(' | ');
  });

  const parts = [
    {
      text: [
        'You are an expert 1st Assistant Director (1st AD) matching storyboard panels to a shooting schedule.',
        'Below is the complete list of scenes/shots in script order, followed by numbered storyboard panel images.',
        'For EACH panel image:',
        '1. Read any printed OR handwritten scene/shot number, label, or caption inside/around the frame.',
        '2. Analyze the drawing visually (characters, props, action, INT/EXT setting, camera framing).',
        '3. Use storyboard continuity order and global elimination so every panel lands on its EXACT matching scene/shot.',
        '4. You MUST use an exact "number" value from the Scene List below. Avoid assigning two panels to the same shot unless clearly multiple angles of that exact shot.',
        '',
        'SCENE LIST:',
        ...sceneLines,
        '',
        'Return ONLY valid JSON in this exact schema:',
        '{"matches":[{"panelIndex":0,"scene":"1-1","confidence":0.95,"reason":"short reason"}]}'
      ].join('\n')
    }
  ];

  for (const vp of validPanels) {
    const hint = [
      `Panel ${vp.panelIndex}`,
      vp.shotId ? `OCR_ID: ${vp.shotId}` : '',
      vp.caption ? `OCR_TEXT: ${vp.caption}` : ''
    ].filter(Boolean).join(' | ');
    parts.push({ text: hint });
    parts.push({ inline_data: { mime_type: vp.mimeType, data: vp.data } });
  }

  return {
    uniqueScenes,
    validPanels,
    body: {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    }
  };
}

function parseGeminiMatches(responseJson, validPanels, uniqueScenes) {
  const text = responseJson?.candidates?.[0]?.content?.parts
    ?.map(p => p.text || '')
    .join('\n')
    .trim();
  if (!text) return null;

  const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) return null;
    parsed = JSON.parse(m[0]);
  }
  const rawMatches = Array.isArray(parsed?.matches) ? parsed.matches : Array.isArray(parsed) ? parsed : null;
  if (!rawMatches?.length) return null;

  const sceneByNorm = new Map(uniqueScenes.map(s => [s.key, s.number]));
  const validPanelSet = new Set(validPanels.map(p => p.panelIndex));
  const out = [];
  const usedPanels = new Set();

  for (const m of rawMatches) {
    const idx = Number(m.panelIndex);
    const norm = normalizeSceneId(m.scene);
    const canonicalScene = sceneByNorm.get(norm);
    if (!validPanelSet.has(idx) || usedPanels.has(idx) || !canonicalScene) continue;
    usedPanels.add(idx);
    out.push({
      panelIndex: idx,
      scene: canonicalScene,
      score: typeof m.confidence === 'number' ? m.confidence : 0.95,
      reason: String(m.reason || '').trim(),
      source: 'gemini-vision'
    });
  }
  return out.length ? out : null;
}

/**
 * Match storyboard panels to scenes holistically using Gemini 2.5 Flash Vision API.
 * Batches up to 60 panels per request so even long commercial storyboards finish in 1 call (~3s).
 */
async function matchPanelsWithGemini(apiKey, panels, scenes, options = {}) {
  const key = String(apiKey || '').trim();
  if (!key || !panels?.length || !scenes?.length) return null;

  const model = options.model || DEFAULT_GEMINI_MODEL;
  const fetchFn = options.fetch || global.fetch;
  if (typeof fetchFn !== 'function') return null;

  const { uniqueScenes, validPanels, body } = buildGeminiRequest(panels, scenes);
  if (!uniqueScenes.length || !validPanels.length) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini Vision HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  const json = await res.json();
  return parseGeminiMatches(json, validPanels, uniqueScenes);
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  buildGeminiRequest,
  parseGeminiMatches,
  matchPanelsWithGemini
};
