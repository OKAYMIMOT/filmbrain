const zlib = require('zlib');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodeRgbaToPngDataUrl(width, height, rgba) {
  if (!width || !height || !rgba || !rgba.length) return '';
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, rowStart + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

function imageObjectToDataUrl(img) {
  if (!img || !img.width || !img.height || !img.data) return '';
  const { width, height, data } = img;
  const pixelCount = width * height;
  if (data.length === pixelCount * 4) {
    return encodeRgbaToPngDataUrl(width, height, data);
  }
  if (data.length === pixelCount * 3) {
    const rgba = new Uint8ClampedArray(pixelCount * 4);
    for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
      rgba[j] = data[i];
      rgba[j + 1] = data[i + 1];
      rgba[j + 2] = data[i + 2];
      rgba[j + 3] = 255;
    }
    return encodeRgbaToPngDataUrl(width, height, rgba);
  }
  if (data.length === pixelCount) {
    const rgba = new Uint8ClampedArray(pixelCount * 4);
    for (let i = 0, j = 0; i < data.length; i++, j += 4) {
      rgba[j] = rgba[j + 1] = rgba[j + 2] = data[i];
      rgba[j + 3] = 255;
    }
    return encodeRgbaToPngDataUrl(width, height, rgba);
  }
  return '';
}

async function extractPageImages(page) {
  if (!page || typeof page.getOperatorList !== 'function' || !page.objs) return [];
  try {
    const opList = await page.getOperatorList();
    const out = [];
    const seen = new Set();
    for (let i = 0; i < opList.fnArray.length; i++) {
      const args = opList.argsArray[i];
      if (!Array.isArray(args) || typeof args[0] !== 'string') continue;
      const name = args[0];
      if (!name.startsWith('img_') || seen.has(name)) continue;
      seen.add(name);
      const img = await new Promise((resolve) => {
        let settled = false;
        const done = (val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(val);
        };
        const timer = setTimeout(() => done(null), 1500);
        try {
          page.objs.get(name, done);
        } catch {
          done(null);
        }
      });
      const dataUrl = imageObjectToDataUrl(img);
      if (dataUrl) out.push({ name, dataUrl, width: img.width, height: img.height });
    }
    return out;
  } catch {
    return [];
  }
}

module.exports = { encodeRgbaToPngDataUrl, imageObjectToDataUrl, extractPageImages };
