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
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const im = sorted[i];
      const padX = Math.max(24, im.w * 0.18);
      const inCol = t.x >= im.x - padX && t.x <= im.x + im.w + padX;
      if (!inCol) continue;

      const bottom = im.y;
      const top = im.y + im.h;
      const maxAbove = Math.max(40, im.h * 0.45);
      const maxBelow = Math.max(70, im.h * 0.95);

      let dist = Infinity;
      if (t.y >= bottom && t.y <= top) {
        dist = 0; // inside panel
      } else if (t.y > top && t.y - top <= maxAbove) {
        dist = (t.y - top) * 1.1; // header label above panel
      } else if (t.y < bottom && bottom - t.y <= maxBelow) {
        dist = (bottom - t.y); // caption below panel
      }

      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) assignedText[bestIdx].push(t);
  }

  return sorted.map((im, i) => {
    // Sort text inside this panel top-to-bottom, left-to-right
    const items = assignedText[i].sort((a, b) => (Math.abs(a.y - b.y) > 4 ? b.y - a.y : a.x - b.x));
    const caption = items.map(x => x.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
    const ids = extractShotIdsFromText(caption);
    return {
      ...im,
      shotId: ids[0] || '',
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
    await pdf.destroy().catch(() => {});
  }

  return allPanels;
}

module.exports = {
  extractPdfStoryboardPanels,
  pairImagesWithText,
  rawBitmapToPngDataUrl
};
