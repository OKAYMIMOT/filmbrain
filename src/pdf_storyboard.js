const fs = require('fs');
const zlib = require('zlib');
const { extractShotIdsFromText } = require('./clip_matcher');

// Pure-JS PNG encoder (zero native deps) for raw RGB/RGBA/Grayscale bitmaps from pdfjs-dist
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function rawBitmapToPngDataUrl(width, height, data) {
  if (!width || !height || !data?.length) return null;
  const pxCount = width * height;
  const channels = Math.round(data.length / pxCount);
  if (channels !== 1 && channels !== 3 && channels !== 4) return null;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * channels;
      const dst = rowStart + 1 + x * 4;
      if (channels === 4) {
        raw[dst] = data[src];
        raw[dst + 1] = data[src + 1];
        raw[dst + 2] = data[src + 2];
        raw[dst + 3] = data[src + 3];
      } else if (channels === 3) {
        raw[dst] = data[src];
        raw[dst + 1] = data[src + 1];
        raw[dst + 2] = data[src + 2];
        raw[dst + 3] = 255;
      } else {
        const g = data[src];
        raw[dst] = g;
        raw[dst + 1] = g;
        raw[dst + 2] = g;
        raw[dst + 3] = 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function mulMat(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ];
}

/**
 * Pair each image bounding box (in PDF coordinates, where y increases upward)
 * with the text items that belong to it (in the same column, immediately above/below/inside).
 */
function pairImagesWithText(images, textItems) {
  if (!images.length) return [];
  // Sort images in reading order: top-to-bottom (higher y first in PDF space), then left-to-right
  const rowTol = Math.max(20, Math.min(...images.map(im => im.h)) * 0.45);
  const sorted = [...images].sort((a, b) => {
    if (Math.abs(a.y - b.y) > rowTol) return b.y - a.y;
    return a.x - b.x;
  });

  const assignedText = sorted.map(() => []);
  for (const t of textItems || []) {
    const str = String(t.str || '').trim();
    if (!str) continue;
    let bestBelowIdx = -1;
    let bestBelowDist = Infinity;
    let bestAboveIdx = -1;
    let bestAboveDist = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const im = sorted[i];
      const padLeft = 14;
      const padRight = 6;
      const inCol = t.x >= im.x - padLeft && t.x <= im.x + im.w + padRight;
      if (!inCol) continue;

      const bottom = im.y;
      const top = im.y + im.h;
      const maxAbove = Math.min(36, im.h * 0.35);
      const maxBelow = Math.max(85, im.h * 0.95);

      if (t.y >= bottom && t.y <= top) {
        bestBelowIdx = i;
        bestBelowDist = 0;
        break;
      } else if (t.y < bottom && bottom - t.y <= maxBelow) {
        const d = bottom - t.y;
        if (d < bestBelowDist) {
          bestBelowDist = d;
          bestBelowIdx = i;
        }
      } else if (t.y > top && t.y - top <= maxAbove) {
        const d = t.y - top;
        if (d < bestAboveDist) {
          bestAboveDist = d;
          bestAboveIdx = i;
        }
      }
    }
    const chosen = bestBelowIdx >= 0 ? bestBelowIdx : bestAboveIdx;
    if (chosen >= 0) assignedText[chosen].push(t);
  }

  return sorted.map((im, i) => {
    // Sort text inside this panel top-to-bottom, left-to-right
    const items = assignedText[i].sort((a, b) => (Math.abs(a.y - b.y) > 4 ? b.y - a.y : a.x - b.x));
    const caption = items.map(x => x.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
    const ids = extractShotIdsFromText(caption);
    let shotId = ids[0] || '';
    if (!shotId) {
      const m = caption.match(/^\s*(\d{1,3})([A-Z])?\s*[).:]/i);
      if (m) {
        shotId = m[2] ? `${m[1]}-${m[2].toUpperCase()}` : `${m[1]}-1`;
      }
    }
    return {
      ...im,
      shotId,
      caption
    };
  });
}

function getObjAsync(objs, name, timeoutMs = 1500) {
  return new Promise(resolve => {
    let done = false;
    const finish = val => {
      if (!done) {
        done = true;
        resolve(val);
      }
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      objs.get(name, val => {
        clearTimeout(timer);
        finish(val);
      });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * Extract embedded storyboard panels + their exact adjacent PDF vector text from a PDF file.
 * Returns array of { shotId, caption, dataUrl, page }.
 */
async function extractPdfStoryboardPanels(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const OPS = pdfjs.OPS;
  const rawBytes = new Uint8Array(fs.readFileSync(filePath));
  const loadingTask = pdfjs.getDocument({ data: rawBytes, useSystemFonts: true, isEvalSupported: false });
  const pdf = await loadingTask.promise;
  const allPanels = [];

  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const [opList, textContent] = await Promise.all([
        page.getOperatorList(),
        page.getTextContent()
      ]);

      const textItems = (textContent.items || [])
        .filter(it => it.str && it.str.trim())
        .map(it => ({
          str: it.str,
          x: it.transform[4],
          y: it.transform[5]
        }));

      const stack = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      const pageImages = [];
      const seenKeys = new Set();

      for (let i = 0; i < opList.fnArray.length; i++) {
        const fn = opList.fnArray[i];
        const args = opList.argsArray[i];
        if (fn === OPS.save) {
          stack.push([...ctm]);
        } else if (fn === OPS.restore) {
          ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        } else if (fn === OPS.transform) {
          ctm = mulMat(ctm, args);
        } else if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject) {
          const imgName = args[0];
          const w = Math.hypot(ctm[0], ctm[1]);
          const h = Math.hypot(ctm[2], ctm[3]);
          if (w < 48 || h < 48) continue;
          const x = Math.min(ctm[4], ctm[4] + ctm[0]);
          const y = Math.min(ctm[5], ctm[5] + ctm[3]);
          const dedup = `${Math.round(x)}_${Math.round(y)}_${Math.round(w)}_${Math.round(h)}`;
          if (seenKeys.has(dedup)) continue;
          seenKeys.add(dedup);

          const imgObj = await getObjAsync(page.objs, imgName);
          if (!imgObj || !imgObj.data || !imgObj.width || !imgObj.height) continue;
          if (imgObj.width < 48 || imgObj.height < 48) continue;
          const dataUrl = rawBitmapToPngDataUrl(imgObj.width, imgObj.height, imgObj.data);
          if (!dataUrl) continue;
          pageImages.push({ x, y, w, h, dataUrl, page: pageNum });
        }
      }

      const paired = pairImagesWithText(pageImages, textItems);
      for (const p of paired) {
        allPanels.push({
          shotId: p.shotId,
          caption: p.caption,
          dataUrl: p.dataUrl,
          page: p.page
        });
      }
    }
  } finally {
    if (typeof pdf?.destroy === 'function') await pdf.destroy().catch(() => {});
    else if (typeof loadingTask?.destroy === 'function') await loadingTask.destroy().catch(() => {});
  }

  return allPanels;
}

function inferLocationAndTod(text, fallbackLoc = '', fallbackTod = 'DAY') {
  const s = String(text || '').trim();
  const explicitTod = /\b(?:night|midnight|evening|dusk|sunset|bedtime|late night)\b/i.test(s)
    ? 'NIGHT'
    : /\b(?:morning|dawn|sunrise|afternoon|daytime|day)\b/i.test(s)
      ? 'DAY'
      : '';

  // 1. Respect explicit screenplay sluglines if present in the caption
  const slug = s.match(/\b(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|INT\.?|EXT\.?|I\/E)\s+([A-Z0-9][A-Z0-9 '&-]{2,40})/i);
  if (slug) {
    const ie = slug[1].replace(/\./g, '').toUpperCase().replace(/\s+/g, '');
    const locName = slug[2].replace(/\s*[-–]\s*(?:DAY|NIGHT|MORNING|EVENING|DUSK|DAWN).*$/i, '').trim().toUpperCase();
    return { int_ext: ie, location: `${ie}. ${locName}`, tod: explicitTod || fallbackTod || 'DAY' };
  }

  // 2. General-purpose film/commercial location taxonomy (distinct, single location names)
  const rules = [
    { rx: /\b(?:hospital|clinic|operating room|emergency room|ambulance)\b/i, ie: 'INT', loc: 'INT. HOSPITAL' },
    { rx: /\b(?:airport|terminal|boarding gate|runway|airplane|cabin)\b/i, ie: 'INT', loc: 'INT. AIRPORT' },
    { rx: /\b(?:classroom|school|locker|campus|gymnasium)\b/i, ie: 'INT', loc: 'INT. SCHOOL' },
    { rx: /\b(?:office|desk|conference room|boardroom|cubicle)\b/i, ie: 'INT', loc: 'INT. OFFICE' },
    { rx: /\b(?:restaurant|diner|cafe|coffee shop|kitchen|bistro|bar)\b/i, ie: 'INT', loc: 'INT. RESTAURANT' },
    { rx: /\b(?:grocery|supermarket|store|mall|checkout|aisle|shop)\b/i, ie: 'INT', loc: 'INT. STORE' },
    { rx: /\b(?:casino|blackjack|poker|dealer|laying the card|hit me|go fish|at the table)\b/i, ie: 'INT', loc: 'INT. CASINO' },
    { rx: /\b(?:day club)\b/i, ie: 'EXT', loc: 'EXT. DAY CLUB' },
    { rx: /\b(?:nightclub|dance floor|vip lounge)\b/i, ie: 'INT', loc: 'INT. NIGHTCLUB', tod: 'NIGHT' },
    { rx: /\b(?:pool|poolside|swim|snorkel|lifeguard|let['’]?s rage)\b/i, ie: 'EXT', loc: 'EXT. POOL' },
    { rx: /\b(?:beach|ocean|shore|pier|boardwalk)\b/i, ie: 'EXT', loc: 'EXT. BEACH' },
    { rx: /\b(?:hotel|suite|motel|cookie|brushed my teeth|voicemail|call her back)\b/i, ie: 'INT', loc: 'INT. HOTEL SUITE', tod: 'NIGHT' },
    { rx: /\b(?:bedroom|living room|apartment|house|home|couch|porch)\b/i, ie: 'INT', loc: 'INT. RESIDENCE' },
    { rx: /\b(?:car|truck|van|suv|road|highway|driving|backseat|roadside|traffic)\b/i, ie: 'INT/EXT', loc: 'INT./EXT. VEHICLE' },
    { rx: /\b(?:baseball|football|soccer|dugout|bleacher|stadium|home plate|field)\b/i, ie: 'EXT', loc: 'EXT. SPORTS FIELD' },
    { rx: /\b(?:basketball|tennis|court|gym)\b/i, ie: 'EXT', loc: 'EXT. COURT' },
    { rx: /\b(?:park|trail|woods|forest|mountain|camp)\b/i, ie: 'EXT', loc: 'EXT. PARK' },
    { rx: /\b(?:parking lot|parking garage)\b/i, ie: 'EXT', loc: 'EXT. PARKING LOT' },
    { rx: /\b(?:street|sidewalk|walkway|bridge|alley|downtown|crosswalk|strip|sin city|walk off|walking)\b/i, ie: 'EXT', loc: 'EXT. STREET' },
  ];

  for (const r of rules) {
    if (r.rx.test(s)) {
      return { int_ext: r.ie, location: r.loc, tod: explicitTod || r.tod || 'DAY' };
    }
  }

  const intExt = fallbackLoc.startsWith('EXT') ? 'EXT' : fallbackLoc.startsWith('INT/EXT') ? 'INT/EXT' : fallbackLoc.startsWith('INT') ? 'INT' : '';
  return { int_ext: intExt, location: fallbackLoc || 'EXT. LOCATION TBD', tod: explicitTod || fallbackTod || 'DAY' };
}

function extractRequirementsFromCaption(text) {
  const s = String(text || '');
  const reqs = [];
  if (/\bwhip\s+tilt/i.test(s)) reqs.push('Camera: Whip Tilt');
  if (/\blooks?\s+to\s+camera\b/i.test(s)) reqs.push('Direct-to-Camera');
  if (/\b(?:drone|aerial)\b/i.test(s)) reqs.push('Camera: Drone');
  if (/\b(?:ronin|steadicam|gimbal)\b/i.test(s)) reqs.push('Camera: Gimbal / Steadicam');
  if (/\b(?:card|cards|hit me|go fish|dealer)\b/i.test(s)) reqs.push('Props: Playing Cards & Table');
  if (/\bcookie\b/i.test(s)) reqs.push('Props: Hero Cookie');
  if (/\b(?:phone|voicemail)\b/i.test(s)) reqs.push('Props: Hero Cell Phone');
  if (/\b(?:snorkel|goggles|mask)\b/i.test(s)) reqs.push('Wardrobe/Props: Snorkel Mask');
  if (/\b(?:everyone at the table|crowd|day club|bg)\b/i.test(s)) reqs.push('BG Extras');
  return [...new Set(reqs)];
}

function panelsToScenes(panels, docName = 'Storyboard') {
  const knownCast = new Set();
  for (const p of panels || []) {
    const cap = String(p?.caption || '').replace(/^\s*\d{1,3}[A-Z]?\s*[).:]\s*/i, '');
    for (const m of cap.matchAll(/\b([A-Z][a-z]+(?:\s+\d+)?)\s*:/g)) {
      const name = m[1].trim();
      if (!/^(?:Scene|Shot|Frame|Camera|Day|Note|Title|Int|Ext)$/i.test(name)) {
        knownCast.add(name);
      }
    }
  }

  const byScene = new Map();
  let lastSceneNum = '1';
  let currentLoc = '';
  let currentTod = 'DAY';
  const usedFrameIds = new Set();

  (panels || []).forEach((p, idx) => {
    const item = typeof p === 'string' ? { shotId: '', caption: '', dataUrl: p } : (p || {});
    const rawCaption = String(item.caption || '').trim();
    const cleanCaption = rawCaption.replace(/^\s*\d{1,3}[A-Z]?\s*[).:]\s*/i, '').trim();
    let rawId = String(item.shotId || '').trim().replace(/[.\s]+/g, '-').toUpperCase();

    let sceneNum = '';
    if (rawId && rawId.includes('-')) {
      sceneNum = rawId.split('-')[0];
    } else if (rawId) {
      sceneNum = rawId;
      rawId = `${sceneNum}-1`;
    } else {
      sceneNum = lastSceneNum || String(idx + 1);
      rawId = `${sceneNum}-${idx + 1}`;
    }
    lastSceneNum = sceneNum;

    let frameId = rawId;
    if (usedFrameIds.has(frameId)) {
      let n = 2;
      while (usedFrameIds.has(`${sceneNum}-${n}`)) n++;
      frameId = `${sceneNum}-${n}`;
    }
    usedFrameIds.add(frameId);

    const locInfo = inferLocationAndTod(cleanCaption, currentLoc, currentTod);
    currentLoc = locInfo.location;
    currentTod = locInfo.tod;

    const cast = new Set();
    for (const m of cleanCaption.matchAll(/\b([A-Z][a-z]+(?:\s+\d+)?)\s*:/g)) {
      const name = m[1].trim();
      if (!/^(?:Scene|Shot|Frame|Camera|Day|Note|Title|Int|Ext)$/i.test(name)) cast.add(name);
    }
    for (const name of knownCast) {
      const rx = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (rx.test(cleanCaption)) cast.add(name);
    }
    if (/\bdealer\b/i.test(cleanCaption)) cast.add('Dealer');
    if (/\beveryone at the table\b/i.test(cleanCaption)) cast.add('Table Players (BG)');

    const reqs = extractRequirementsFromCaption(cleanCaption);
    const frameDesc = cleanCaption || (idx === panels.length - 1 ? 'End Card / Title Slate' : `Storyboard Frame ${frameId}`);

    if (!byScene.has(sceneNum)) {
      byScene.set(sceneNum, {
        number: sceneNum,
        heading: `${locInfo.location} - ${locInfo.tod}`,
        int_ext: locInfo.int_ext,
        location: locInfo.location,
        tod: locInfo.tod,
        characters: [],
        eighths: 0,
        body: '',
        day_hint: 1,
        frames: [],
        requirements: [],
      });
    }
    const sc = byScene.get(sceneNum);
    sc.frames.push({
      id: frameId,
      description: frameDesc,
      frame: '',
      requirements: reqs,
      imageDataUrl: item.dataUrl || '',
    });
    sc.characters = [...new Set([...sc.characters, ...cast])];
    sc.requirements = [...new Set([...sc.requirements, ...reqs])];
  });

  const scenesList = [...byScene.values()];
  const firstKnown = scenesList.find(s => s.location && s.location !== 'EXT. LOCATION TBD');
  if (firstKnown) {
    for (const s of scenesList) {
      if (s.location !== 'EXT. LOCATION TBD') break;
      s.location = firstKnown.location;
      s.int_ext = firstKnown.int_ext;
      s.tod = firstKnown.tod;
      s.heading = `${firstKnown.location} - ${firstKnown.tod}`;
    }
  }
  return scenesList.map(s => ({
    ...s,
    body: JSON.stringify({ frames: s.frames, requirements: s.requirements }),
  }));
}

module.exports = {
  extractPdfStoryboardPanels,
  pairImagesWithText,
  rawBitmapToPngDataUrl,
  panelsToScenes
};
