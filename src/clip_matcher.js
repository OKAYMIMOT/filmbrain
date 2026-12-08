const path = require('path');

let _cached = null;

async function loadClip(cacheDir) {
  if (_cached) return _cached;
  const {
    env,
    AutoTokenizer,
    CLIPTextModelWithProjection,
    AutoProcessor,
    CLIPVisionModelWithProjection,
    RawImage
  } = await import('@huggingface/transformers');
  if (cacheDir) env.cacheDir = cacheDir;
  const modelId = 'Xenova/clip-vit-base-patch32';
  const [tokenizer, textModel, processor, visionModel] = await Promise.all([
    AutoTokenizer.from_pretrained(modelId),
    CLIPTextModelWithProjection.from_pretrained(modelId, { dtype: 'q8' }),
    AutoProcessor.from_pretrained(modelId),
    CLIPVisionModelWithProjection.from_pretrained(modelId, { dtype: 'q8' })
  ]);
  _cached = { tokenizer, textModel, processor, visionModel, RawImage };
  return _cached;
}

function normalizeVec(arr) {
  let norm = 0;
  for (let i = 0; i < arr.length; i++) norm += arr[i] * arr[i];
  norm = Math.sqrt(norm) || 1;
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) out[i] = arr[i] / norm;
  return out;
}

function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function normKey(id) {
  return String(id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
}

/**
 * Natural sort comparator for script/scene-shot IDs (e.g., "1-1", "1-2", "2-1", "10-1", "10A-2").
 * Ensures script order is used instead of shuffled shoot-day order.
 */
function parseScriptKey(id) {
  const s = normKey(id);
  const parts = s.split('-');
  const parsePart = p => {
    const m = String(p || '').match(/^(\d+)([A-Z]*)$/);
    if (m) return { num: parseInt(m[1], 10), alpha: m[2] || '' };
    return { num: Number.MAX_SAFE_INTEGER, alpha: String(p || '') };
  };
  return { a: parsePart(parts[0]), b: parsePart(parts[1] || '0'), raw: s };
}

function compareScriptOrder(idA, idB) {
  const pa = parseScriptKey(idA);
  const pb = parseScriptKey(idB);
  if (pa.a.num !== pb.a.num) return pa.a.num - pb.a.num;
  if (pa.a.alpha !== pb.a.alpha) return pa.a.alpha.localeCompare(pb.a.alpha);
  if (pa.b.num !== pb.b.num) return pa.b.num - pb.b.num;
  if (pa.b.alpha !== pb.b.alpha) return pa.b.alpha.localeCompare(pb.b.alpha);
  return pa.raw.localeCompare(pb.raw);
}

/**
 * Extract candidate scene/shot IDs from OCR header/caption text.
 * Recognizes formats like "1-1", "1.2", "SC 4A", "Scene 12-2", "Shot 3A", "04-01".
 */
function extractShotIdsFromText(text) {
  const src = String(text || '');
  const found = new Set();
  const add = raw => {
    const k = normKey(raw).replace(/^0+(?=\d)/, '').replace(/-0+(?=\d)/g, '-');
    if (k) found.add(k);
  };
  // Explicit paired IDs: 1-1, 1 - 1, 12A-2, 5-2L, 04.01
  for (const m of src.matchAll(/\b(\d{1,3}[A-Z]?\s*[-.]\s*\d{1,3}[A-Z]?)\b/gi)) {
    add(m[1]);
  }
  // Labeled scene/shot IDs: SC 4, Scene 4A, Shot 12-2, Panel 3
  for (const m of src.matchAll(/\b(?:sc(?:ene)?|sh(?:ot)?|panel|frame|board)\s*#?:?\s*(\d{1,3}[A-Z]?(?:[-.\s]\d{1,3}[A-Z]?)?)\b/gi)) {
    add(m[1]);
  }
  return [...found];
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'onto', 'over', 'under',
  'int', 'ext', 'day', 'night', 'cut', 'shot', 'scene', 'frame', 'panel', 'board', 'camera'
]);

function tokenizeWords(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2 && !STOP_WORDS.has(w))
  );
}

/**
 * Compute lexical overlap score [0..1] between a panel's OCR caption and a scene's text.
 */
function lexicalSimilarity(caption, sceneText) {
  const a = tokenizeWords(caption);
  const b = tokenizeWords(sceneText);
  if (!a.size || !b.size) return 0;
  let hits = 0;
  for (const w of a) if (b.has(w)) hits++;
  return hits / Math.sqrt(a.size * b.size);
}

/**
 * Hungarian (Munkres) algorithm for maximum-weight bipartite matching.
 * Given scores[i][j] (rows = panels, cols = scenes), returns array of { row, col, score }.
 */
function hungarianMax(scores) {
  const nRows = scores.length;
  const nCols = scores[0]?.length || 0;
  if (!nRows || !nCols) return [];
  const dim = Math.max(nRows, nCols);
  let maxVal = -Infinity;
  for (let i = 0; i < nRows; i++) {
    for (let j = 0; j < nCols; j++) {
      if (scores[i][j] > maxVal) maxVal = scores[i][j];
    }
  }
  const cost = Array.from({ length: dim }, (_, i) =>
    Array.from({ length: dim }, (_, j) => (i < nRows && j < nCols ? maxVal - scores[i][j] : maxVal))
  );
  const u = new Float64Array(dim + 1);
  const v = new Float64Array(dim + 1);
  const p = new Int32Array(dim + 1);
  const way = new Int32Array(dim + 1);

  for (let i = 1; i <= dim; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(dim + 1).fill(Infinity);
    const used = new Uint8Array(dim + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= dim; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= dim; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }

  const out = [];
  for (let j = 1; j <= dim; j++) {
    const i = p[j] - 1;
    const col = j - 1;
    if (i >= 0 && i < nRows && col < nCols) {
      out.push({ row: i, col, score: scores[i][col] });
    }
  }
  return out;
}

/**
 * Add a gentle monotonic sequence-order prior to a [panel][scene] similarity matrix.
 * Assumes columns are already sorted in true script order (NOT shuffled shoot-day order).
 */
function applyOrderPrior(rawScores, orderWeight = 0.04) {
  const nRows = rawScores.length;
  const nCols = rawScores[0]?.length || 0;
  if (!nRows || !nCols || !orderWeight) return rawScores.map(r => [...r]);
  const maxI = Math.max(1, nRows - 1);
  const maxJ = Math.max(1, nCols - 1);
  return rawScores.map((row, i) =>
    row.map((val, j) => {
      const posDiff = Math.abs(i / maxI - j / maxJ);
      return val + orderWeight * (1 - posDiff);
    })
  );
}

/**
 * Fuse visual CLIP scores, OCR caption semantic/lexical scores, explicit ID matches,
 * and script-order prior into a single optimal [panel][scene] matrix.
 */
function fuseSignalMatrix({
  visualScores,
  captionSemScores = null,
  panels = [],
  uniqueScenes = [],
  weights = {}
}) {
  const {
    visual = 1.0,
    captionSem = 0.65,
    captionLex = 0.45,
    idExact = 1.5,
    idScenePrefix = 0.35,
    order = 0.05
  } = weights;

  const sceneTexts = uniqueScenes.map(s =>
    [
      s.int_ext,
      s.location,
      s.tod,
      s.frameNotes,
      s.description,
      s.heading,
      ...(Array.isArray(s.characters) ? s.characters : []),
      ...(Array.isArray(s.requirements) ? s.requirements : [])
    ]
      .filter(Boolean)
      .join(' ')
  );
  const sceneKeys = uniqueScenes.map(s => normKey(s.number).replace(/^0+(?=\d)/, '').replace(/-0+(?=\d)/g, '-'));
  const scenePrefixes = sceneKeys.map(k => k.split('-')[0]);

  const combined = visualScores.map((row, pi) => {
    const panel = panels[pi] || {};
    const panelText = `${panel.shotId || ''} ${panel.caption || ''}`.trim();
    const extractedIds = extractShotIdsFromText(panelText);
    const hasCaption = String(panel.caption || '').trim().length >= 4;

    return row.map((visVal, si) => {
      let score = visual * visVal;

      // Signal A: Explicit OCR shot/scene ID match
      if (extractedIds.length) {
        if (extractedIds.includes(sceneKeys[si])) {
          score += idExact;
        } else if (scenePrefixes[si] && extractedIds.some(id => id.split('-')[0] === scenePrefixes[si])) {
          score += idScenePrefix;
        }
      }

      // Signal B & C: OCR caption semantic (CLIP text-to-text) + lexical overlap
      if (hasCaption) {
        if (captionSemScores && captionSemScores[pi]) {
          score += captionSem * captionSemScores[pi][si];
        }
        score += captionLex * lexicalSimilarity(panel.caption, sceneTexts[si]);
      }

      return score;
    });
  });

  return applyOrderPrior(combined, order);
}

async function dataUrlToRawImage(RawImage, dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[^;]+);base64,(.+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  const blob = new Blob([buf], { type: m[1] });
  return RawImage.fromBlob(blob);
}

async function encodeTexts(tokenizer, textModel, texts) {
  const inputs = tokenizer(texts, { padding: true, truncation: true });
  const { text_embeds } = await textModel(inputs);
  const dim = text_embeds.dims[1];
  const vecs = [];
  for (let i = 0; i < texts.length; i++) {
    vecs.push(normalizeVec(text_embeds.data.subarray(i * dim, (i + 1) * dim)));
  }
  return vecs;
}

/**
 * Match storyboard panel images to scenes automatically using local multi-signal fusion:
 *   1. Visual CLIP (panel image vs. multi-prompt scene descriptions)
 *   2. OCR Caption Semantic CLIP (panel caption text vs. scene text)
 *   3. OCR Caption Lexical Overlap & Explicit Shot/Scene ID extraction
 *   4. True Script-Order Monotonic Prior (sorted by natural scene/shot number, NOT shoot-day order)
 *   5. Global 1-to-1 Hungarian assignment
 * Costs $0 (100% local ONNX).
 */
async function matchPanelsWithClip(userDataPath, panels, scenes, options = {}) {
  const validPanels = panels.map((p, i) => ({ ...p, index: i })).filter(p => p.dataUrl && p.dataUrl.startsWith('data:image/'));
  if (!validPanels.length || !scenes?.length) return null;

  const cacheDir = userDataPath ? path.join(userDataPath, 'hf-cache') : undefined;
  const { tokenizer, textModel, processor, visionModel, RawImage } = await loadClip(cacheDir);

  // Deduplicate scenes by normalized number and sort in natural SCRIPT order
  const uniqueScenes = [];
  const seenSceneKeys = new Set();
  for (const s of scenes) {
    const key = normKey(s.number);
    if (!key || seenSceneKeys.has(key)) continue;
    seenSceneKeys.add(key);
    uniqueScenes.push(s);
  }
  if (!uniqueScenes.length) return null;
  uniqueScenes.sort((a, b) => compareScriptOrder(a.number, b.number));

  // Multi-prompt scene embeddings: visual sketch prompt + concrete location/framing/character/props prompt
  const sketchPrompts = uniqueScenes.map(s => {
    const desc = [s.frameNotes, s.description, s.location, s.heading].filter(Boolean).join(' - ').replace(/\s+/g, ' ').trim();
    return `storyboard drawing of ${desc.slice(0, 160)}`;
  });
  const contextPrompts = uniqueScenes.map(s => {
    const chars = Array.isArray(s.characters) && s.characters.length ? s.characters.join(', ') + ' in ' : '';
    const reqs = Array.isArray(s.requirements) && s.requirements.length ? ' with ' + s.requirements.slice(0, 4).join(', ') : '';
    const desc = [s.int_ext, s.location, s.tod, s.frameNotes, s.description || s.heading].filter(Boolean).join(', ').replace(/\s+/g, ' ').trim();
    return `${chars}${desc}${reqs}`.slice(0, 160) || 'film scene';
  });

  const [sketchVecs, contextVecs] = await Promise.all([
    encodeTexts(tokenizer, textModel, sketchPrompts),
    encodeTexts(tokenizer, textModel, contextPrompts)
  ]);
  const textVecs = sketchVecs.map((sv, i) => {
    const cv = contextVecs[i];
    const avg = new Float32Array(sv.length);
    for (let k = 0; k < sv.length; k++) avg[k] = 0.65 * sv[k] + 0.35 * cv[k];
    return normalizeVec(avg);
  });

  // Encode each panel image
  const imgVecs = [];
  const encodedPanels = [];
  for (const p of validPanels) {
    const img = await dataUrlToRawImage(RawImage, p.dataUrl);
    if (!img) continue;
    const imgInputs = await processor(img);
    const { image_embeds } = await visionModel(imgInputs);
    imgVecs.push(normalizeVec(image_embeds.data));
    encodedPanels.push(p);
  }
  if (!imgVecs.length) return null;

  // Encode OCR captions (when present) for text-to-text semantic matching against scene descriptions
  let captionSemScores = null;
  const hasAnyCaption = encodedPanels.some(p => String(p.caption || '').trim().length >= 4);
  if (hasAnyCaption) {
    const capTexts = encodedPanels.map(p => String(p.caption || '').trim().slice(0, 160) || ' ');
    const capVecs = await encodeTexts(tokenizer, textModel, capTexts);
    captionSemScores = capVecs.map((cv, pi) =>
      String(encodedPanels[pi].caption || '').trim().length >= 4
        ? contextVecs.map(tv => dot(cv, tv))
        : contextVecs.map(() => 0)
    );
  }

  // Build visual similarity matrix and fuse all signals
  const visualScores = imgVecs.map(iv => textVecs.map(tv => dot(iv, tv)));
  const fusedScores = fuseSignalMatrix({
    visualScores,
    captionSemScores,
    panels: encodedPanels,
    uniqueScenes,
    weights: options.weights
  });
  const assigned = hungarianMax(fusedScores);

  return assigned.map(({ row, col, score }) => {
    const topCandidates = fusedScores[row]
      .map((s, c) => ({ scene: uniqueScenes[c].number, score: s, rawScore: visualScores[row][c] }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    return {
      panelIndex: encodedPanels[row].index,
      scene: uniqueScenes[col].number,
      score,
      rawScore: visualScores[row][col],
      topCandidates
    };
  });
}

module.exports = {
  matchPanelsWithClip,
  hungarianMax,
  applyOrderPrior,
  compareScriptOrder,
  extractShotIdsFromText,
  lexicalSimilarity,
  fuseSignalMatrix
};
