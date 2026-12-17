const { compareScriptOrder } = require('./clip_matcher');

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DESCRIBE_BATCH_SIZE = 8;

function parseDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[^;]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

function normalizeSceneId(id) {
  return String(id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
}

function normalizeScenesList(scenes) {
  const uniqueScenes = [];
  const seen = new Set();
  for (const s of scenes || []) {
    const key = normalizeSceneId(s.number);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    uniqueScenes.push({
      number: s.number,
      key,
      int_ext: String(s.int_ext || '').trim(),
      location: String(s.location || '').trim(),
      tod: String(s.tod || '').trim(),
      heading: String(s.heading || '').trim(),
      frameNotes: String(s.frameNotes || s.frame || '').trim(),
      characters: Array.isArray(s.characters) ? s.characters.filter(Boolean) : [],
      requirements: Array.isArray(s.requirements) ? s.requirements.filter(Boolean) : [],
      description: String(s.description || '').replace(/\s+/g, ' ').trim().slice(0, 260)
    });
  }
  uniqueScenes.sort((a, b) => compareScriptOrder(a.number, b.number));
  return uniqueScenes;
}

function formatSceneLine(s, idx) {
  const parts = [`${idx + 1}. Scene/Shot "${s.number}"`];
  const loc = [s.int_ext, s.location, s.tod].filter(Boolean).join(' ');
  if (loc) parts.push(`Loc: ${loc}`);
  if (s.characters.length) parts.push(`Cast: ${s.characters.join(', ')}`);
  if (s.frameNotes) parts.push(`Framing/Notes: ${s.frameNotes}`);
  if (s.requirements.length) parts.push(`Props/Gear: ${s.requirements.slice(0, 6).join(', ')}`);
  if (s.description) parts.push(`Action: ${s.description}`);
  else if (s.heading) parts.push(`Heading: ${s.heading}`);
  return parts.join(' | ');
}

function parseJsonResponse(responseJson) {
  const text = responseJson?.candidates?.[0]?.content?.parts
    ?.map(p => p.text || '')
    .join('\n')
    .trim();
  if (!text) return null;
  const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
      return JSON.parse(m[0]);
    } catch {
      return null;
    }
  }
}

async function callGemini(apiKey, model, body, fetchFn) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini Vision HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
  return res.json();
}

/**
 * Pass 1 payload builder: inspect a focused batch of 8 storyboard panels in detail
 * so attention never blurs across 40+ frames.
 */
function buildDescribeBatchRequest(batchPanels) {
  const parts = [
    {
      text: [
        'You are an expert storyboard reader for a film production.',
        'Inspect each numbered storyboard panel below and extract a precise structured visual description.',
        'Read ANY printed or handwritten scene/shot number, arrow, camera move, or dialogue caption.',
        'Return ONLY valid JSON in this exact schema:',
        '{"panels":[{"panelIndex":0,"visibleId":"","shotType":"WS|MS|CU|ECU|OTS|INSERT","intExt":"INT|EXT|UNKNOWN","setting":"short setting","subjectsAndProps":"who/what is drawn","action":"what is happening","visibleText":"any text in/around frame"}]}'
      ].join('\n')
    }
  ];

  for (const vp of batchPanels) {
    const hint = [
      `Panel ${vp.panelIndex}`,
      vp.shotId ? `OCR_ID: ${vp.shotId}` : '',
      vp.caption ? `OCR_TEXT: ${vp.caption}` : ''
    ].filter(Boolean).join(' | ');
    parts.push({ text: hint });
    parts.push({ inline_data: { mime_type: vp.mimeType, data: vp.data } });
  }

  return {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json'
    }
  };
}

/**
 * Pass 2 payload builder: global alignment + self-verification audit
 * using the structured visual descriptions from Pass 1, the complete shooting schedule,
 * and any saved few-shot Correction Memory examples from previous shoots.
 */
function buildAlignAndVerifyRequest(panelDescriptions, uniqueScenes, memoryExamples = []) {
  const sceneLines = uniqueScenes.map((s, idx) => formatSceneLine(s, idx));
  const panelLines = panelDescriptions.map(d =>
    `Panel ${d.panelIndex}: ID="${d.visibleId || ''}" | Shot=${d.shotType || ''} | ${d.intExt || ''} | Setting="${d.setting || ''}" | Subjects/Props="${d.subjectsAndProps || ''}" | Action="${d.action || ''}" | Text="${d.visibleText || d.ocrCaption || ''}"`
  );

  const memoryBlock = Array.isArray(memoryExamples) && memoryExamples.length
    ? [
        '',
        'LEARNED EXAMPLES FROM USER CORRECTIONS (follow these conventions & style mappings):',
        ...memoryExamples.slice(0, 12).map((ex, i) =>
          `Example ${i + 1}: Panel(${ex.visual_summary || ex.panel_caption || ''}) -> Scene "${ex.scene_number}" (${ex.scene_desc || ''})`
        )
      ]
    : [];

  const prompt = [
    'You are a veteran 1st Assistant Director (1st AD) aligning storyboard panels to a shooting schedule.',
    'You are given:',
    '1) Structured visual descriptions of every storyboard panel (in storyboard order).',
    '2) The complete shooting schedule scene/shot list (in script order) with Location, INT/EXT, Cast, Framing/Notes, Props/Gear, and Action.',
    ...memoryBlock,
    '',
    'STEP 1 — MATCH:',
    '- Prioritize exact visibleId/text matches when present.',
    '- Match by setting (INT/EXT + location), framing (CU/WS/OTS), specific props/characters, and exact action.',
    '- Use storyboard continuity order and global elimination so panels do not steal matches from later scenes.',
    '',
    'STEP 2 — SELF-VERIFY & AUDIT BEFORE OUTPUT:',
    '- Check every single assignment for contradictions (e.g. an EXT drawing placed on an INT scene, wrong prop/character, wrong framing, or duplicate scene assignments).',
    '- Resolve any swaps or contradictions before writing the final JSON.',
    '',
    'SHOOTING SCHEDULE SCENES:',
    ...sceneLines,
    '',
    'STORYBOARD PANELS:',
    ...panelLines,
    '',
    'Return ONLY valid JSON in this exact schema (use exact "number" values from the Shooting Schedule):',
    '{"matches":[{"panelIndex":0,"scene":"1-1","confidence":0.97,"reason":"short audit reason"}]}'
  ].join('\n');

  return {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.05,
      responseMimeType: 'application/json'
    }
  };
}

/**
 * Legacy single-pass multimodal request builder (kept for backward compatibility & small sets).
 */
function buildGeminiRequest(panels, scenes) {
  const uniqueScenes = normalizeScenesList(scenes);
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

  const sceneLines = uniqueScenes.map((s, idx) => formatSceneLine(s, idx));
  const parts = [
    {
      text: [
        'You are an expert 1st Assistant Director (1st AD) matching storyboard panels to a shooting schedule.',
        'SCENE LIST:',
        ...sceneLines,
        '',
        'Return ONLY valid JSON: {"matches":[{"panelIndex":0,"scene":"1-1","confidence":0.95,"reason":"short reason"}]}'
      ].join('\n')
    }
  ];

  for (const vp of validPanels) {
    const hint = [`Panel ${vp.panelIndex}`, vp.shotId ? `OCR_ID: ${vp.shotId}` : '', vp.caption ? `OCR_TEXT: ${vp.caption}` : ''].filter(Boolean).join(' | ');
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
  const parsed = parseJsonResponse(responseJson);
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
 * Two-Pass "Describe -> Align -> Self-Verify" holistic vision matcher using Gemini 2.5 Flash.
 * Pass 1: Focused visual reading in batches of 8 panels (extracts IDs, framing, INT/EXT, props, action).
 * Pass 2: Global alignment against the complete shooting schedule + learned user correction memory + self-audit.
 */
async function matchPanelsWithGemini(apiKey, panels, scenes, options = {}) {
  const key = String(apiKey || '').trim();
  if (!key || !panels?.length || !scenes?.length) return null;

  const model = options.model || DEFAULT_GEMINI_MODEL;
  const fetchFn = options.fetch || global.fetch;
  if (typeof fetchFn !== 'function') return null;

  const uniqueScenes = normalizeScenesList(scenes);
  const validPanels = [];
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    const parsed = parseDataUrl(p?.contextDataUrl || p?.dataUrl);
    if (!parsed) continue;
    validPanels.push({
      panelIndex: i,
      shotId: String(p.shotId || '').trim(),
      caption: String(p.caption || '').trim().slice(0, 180),
      mimeType: parsed.mimeType,
      data: parsed.data
    });
  }
  if (!uniqueScenes.length || !validPanels.length) return null;

  // Pass 1: Describe panels in focused batches of DESCRIBE_BATCH_SIZE
  const batchSize = options.batchSize || DESCRIBE_BATCH_SIZE;
  const descriptionsByIndex = new Map();
  for (let start = 0; start < validPanels.length; start += batchSize) {
    const batch = validPanels.slice(start, start + batchSize);
    const reqBody = buildDescribeBatchRequest(batch);
    const respJson = await callGemini(key, model, reqBody, fetchFn);
    const parsed = parseJsonResponse(respJson);
    const items = Array.isArray(parsed?.panels) ? parsed.panels : [];
    for (const item of items) {
      const idx = Number(item.panelIndex);
      if (!Number.isNaN(idx)) descriptionsByIndex.set(idx, item);
    }
  }

  const panelDescriptions = validPanels.map(vp => {
    const d = descriptionsByIndex.get(vp.panelIndex) || {};
    return {
      panelIndex: vp.panelIndex,
      visibleId: d.visibleId || vp.shotId || '',
      shotType: d.shotType || '',
      intExt: d.intExt || '',
      setting: d.setting || '',
      subjectsAndProps: d.subjectsAndProps || '',
      action: d.action || '',
      visibleText: d.visibleText || '',
      ocrCaption: vp.caption || ''
    };
  });

  // Pass 2: Global alignment + self-verification audit (with few-shot correction memory)
  const alignBody = buildAlignAndVerifyRequest(panelDescriptions, uniqueScenes, options.memoryExamples || []);
  const alignResp = await callGemini(key, model, alignBody, fetchFn);
  const matches = parseGeminiMatches(alignResp, validPanels, uniqueScenes);
  if (!matches) return null;

  // Attach the visual summary to each match so FilmBrain can persist it for Correction Memory
  const descMap = new Map(panelDescriptions.map(d => [d.panelIndex, d]));
  return matches.map(m => {
    const d = descMap.get(m.panelIndex);
    const visualSummary = d
      ? [d.shotType, d.intExt, d.setting, d.subjectsAndProps, d.action].filter(Boolean).join(' · ')
      : '';
    return { ...m, visualSummary };
  });
}

const SHOT_CODE_META = {
  EWS: { rank: 1, label: 'Extreme Wide / Establishing' },
  WS: { rank: 2, label: 'Wide / Master' },
  MWS: { rank: 3, label: 'Medium Wide' },
  MS: { rank: 4, label: 'Medium / OTS' },
  MCU: { rank: 5, label: 'Medium Close-Up' },
  CU: { rank: 6, label: 'Close-Up / Tight' },
  ECU: { rank: 7, label: 'Extreme Close-Up / Insert' },
};

async function classifyFrameShotSizesWithGemini(frames, options = {}) {
  const key = String(options.apiKey || '').trim();
  const fetchFn = options.fetchFn || globalThis.fetch;
  const model = options.model || DEFAULT_GEMINI_MODEL;
  if (!key || typeof fetchFn !== 'function' || !Array.isArray(frames) || !frames.length) {
    return new Map();
  }

  const candidates = [];
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (!f || !f.imageDataUrl) continue;
    const parsed = parseDataUrl(f.imageDataUrl);
    if (!parsed) continue;
    candidates.push({ index: i, frame: f, parsed });
  }
  if (!candidates.length) return new Map();

  const results = new Map();
  for (let start = 0; start < candidates.length; start += DESCRIBE_BATCH_SIZE) {
    const batch = candidates.slice(start, start + DESCRIBE_BATCH_SIZE);
    const parts = [
      {
        text: [
          'You are a Director of Photography and 1st AD classifying storyboard frames by camera shot size.',
          'For EACH numbered storyboard frame image below, classify its visual framing into EXACTLY ONE of these 7 codes:',
          '- EWS: Extreme Wide / Establishing / Aerial / Cityscape / Full environment',
          '- WS: Wide Shot / Full Body / Master / Characters head-to-toe with surroundings',
          '- MWS: Medium Wide / Cowboy / Knees-up framing',
          '- MS: Medium Shot / Waist-up / Two-shot / Over-the-shoulder (OTS)',
          '- MCU: Medium Close-Up / Chest-up / Head and shoulders',
          '- CU: Close-Up / Tight on face or single subject',
          '- ECU: Extreme Close-Up / Eyes only / Hand / Prop insert / Detail',
          '',
          'Look strictly at the visual framing in each drawing/image. Return ONLY valid JSON:',
          '{"frames":[{"index":0,"shotType":"WS"}]}',
        ].join('\n'),
      },
    ];
    for (const item of batch) {
      parts.push({ text: `\nFrame index ${item.index} (ID: ${item.frame.id || item.index}):` });
      parts.push({ inlineData: { mimeType: item.parsed.mimeType, data: item.parsed.data } });
    }

    try {
      const resp = await callGemini(
        key,
        model,
        {
          contents: [{ role: 'user', parts }],
          generationConfig: { temperature: 0.0, responseMimeType: 'application/json' },
        },
        fetchFn
      );
      const parsed = parseJsonResponse(resp);
      const arr = Array.isArray(parsed?.frames) ? parsed.frames : [];
      for (const entry of arr) {
        const idx = Number(entry?.index);
        const code = String(entry?.shotType || '').trim().toUpperCase();
        if (Number.isInteger(idx) && SHOT_CODE_META[code]) {
          results.set(idx, { shotType: code, ...SHOT_CODE_META[code] });
        }
      }
    } catch {}
  }

  return results;
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  DESCRIBE_BATCH_SIZE,
  buildDescribeBatchRequest,
  buildAlignAndVerifyRequest,
  buildGeminiRequest,
  parseGeminiMatches,
  matchPanelsWithGemini,
  classifyFrameShotSizesWithGemini
};
