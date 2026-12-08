const assert = require('assert');
const { pairImagesWithText, rawBitmapToPngDataUrl } = require('./pdf_storyboard');

// 1. Verify 2x2 storyboard grid in PDF coordinates (y increases upward) pairs exact adjacent labels & captions
const images = [
  { x: 50, y: 450, w: 200, h: 120, dataUrl: 'data:image/png;base64,A' },  // Top-left (Panel 1)
  { x: 300, y: 450, w: 200, h: 120, dataUrl: 'data:image/png;base64,B' }, // Top-right (Panel 2)
  { x: 50, y: 200, w: 200, h: 120, dataUrl: 'data:image/png;base64,C' },  // Bottom-left (Panel 3)
  { x: 300, y: 200, w: 200, h: 120, dataUrl: 'data:image/png;base64,D' }  // Bottom-right (Panel 4)
];

const textItems = [
  { str: 'SC 1-1', x: 55, y: 585 },
  { str: 'Wide on coffee shop', x: 55, y: 430 },
  { str: 'SC 1-2', x: 305, y: 585 },
  { str: 'Close up espresso pour', x: 305, y: 430 },
  { str: 'Scene 2-1', x: 55, y: 335 },
  { str: 'Car pulls into lot', x: 55, y: 180 },
  { str: 'Shot 3-1', x: 305, y: 335 },
  { str: 'Rooftop skyline', x: 305, y: 180 }
];

const paired = pairImagesWithText(images, textItems);
assert.strictEqual(paired.length, 4);
assert.strictEqual(paired[0].shotId, '1-1');
assert.ok(paired[0].caption.includes('Wide on coffee shop'));
assert.strictEqual(paired[1].shotId, '1-2');
assert.ok(paired[1].caption.includes('Close up espresso pour'));
assert.strictEqual(paired[2].shotId, '2-1');
assert.ok(paired[2].caption.includes('Car pulls into lot'));
assert.strictEqual(paired[3].shotId, '3-1');
assert.ok(paired[3].caption.includes('Rooftop skyline'));

// 2. Verify pure-JS PNG encoder produces valid PNG data URL from raw RGB pixels
const rgb = new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
const pngUrl = rawBitmapToPngDataUrl(2, 2, rgb);
assert.ok(pngUrl.startsWith('data:image/png;base64,'));
const buf = Buffer.from(pngUrl.split(',')[1], 'base64');
assert.strictEqual(buf.slice(0, 8).toString('hex'), '89504e470d0a1a0a');

console.log('PDF storyboard image+text extractor OK');
