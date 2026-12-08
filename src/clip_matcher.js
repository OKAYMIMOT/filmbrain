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

async function dataUrlToRawImage(RawImage, dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[^;]+);base64,(.+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  const blob = new Blob([buf], { type: m[1] });
  return RawImage.fromBlob(blob);
}

/**
 * Add a gentle monotonic sequence-order prior to a [panel][scene] similarity matrix.
 * Keeps visually similar shots (e.g. two dialogue close-ups) aligned with script/storyboard order
 * while still allowing strong visual matches to win anywhere.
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
 * Match storyboard panel images to scenes locally using CLIP zero-shot embeddings + order-aware Hungarian assignment.
 * Costs $0 (100% local ONNX).
 */
async function matchPanelsWithClip(userDataPath, panels, scenes, options = {}) {
  const { orderWeight = 0.04 } = options;
  const validPanels = panels.map((p, i) => ({ ...p, index: i })).filter(p => p.dataUrl && p.dataUrl.startsWith('data:image/'));
  if (!validPanels.length || !scenes?.length) return null;

  const cacheDir = userDataPath ? path.join(userDataPath, 'hf-cache') : undefined;
  const { tokenizer, textModel, processor, visionModel, RawImage } = await loadClip(cacheDir);

  // Deduplicate scenes by normalized number so Hungarian assignment maps panels to distinct scenes
  const uniqueScenes = [];
  const seenSceneKeys = new Set();
  for (const s of scenes) {
    const key = String(s.number || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
    if (!key || seenSceneKeys.has(key)) continue;
    seenSceneKeys.add(key);
    uniqueScenes.push(s);
  }
  if (!uniqueScenes.length) return null;

  // Encode all unique scene descriptions
  const prompts = uniqueScenes.map(s => {
    const desc = [s.location, s.description, s.heading].filter(Boolean).join(' - ').replace(/\s+/g, ' ').trim();
    return `storyboard drawing of ${desc.slice(0, 160)}`;
  });
  const textInputs = tokenizer(prompts, { padding: true, truncation: true });
  const { text_embeds } = await textModel(textInputs);
  const textDim = text_embeds.dims[1];
  const textVecs = [];
  for (let s = 0; s < uniqueScenes.length; s++) {
    textVecs.push(normalizeVec(text_embeds.data.subarray(s * textDim, (s + 1) * textDim)));
  }

  // Encode each panel image
  const imgVecs = [];
  const panelIndices = [];
  for (const p of validPanels) {
    const img = await dataUrlToRawImage(RawImage, p.dataUrl);
    if (!img) continue;
    const imgInputs = await processor(img);
    const { image_embeds } = await visionModel(imgInputs);
    imgVecs.push(normalizeVec(image_embeds.data));
    panelIndices.push(p.index);
  }
  if (!imgVecs.length) return null;

  // Build similarity matrix [panel][scene] and apply order-aware prior
  const rawScores = imgVecs.map(iv => textVecs.map(tv => dot(iv, tv)));
  const scores = applyOrderPrior(rawScores, orderWeight);
  const assigned = hungarianMax(scores);

  return assigned.map(({ row, col, score }) => {
    const topCandidates = scores[row]
      .map((s, c) => ({ scene: uniqueScenes[c].number, score: s, rawScore: rawScores[row][c] }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    return {
      panelIndex: panelIndices[row],
      scene: uniqueScenes[col].number,
      score,
      rawScore: rawScores[row][col],
      topCandidates
    };
  });
}

module.exports = { matchPanelsWithClip, hungarianMax, applyOrderPrior };
