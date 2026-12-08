const assert = require('assert');
const { cleanPdfSpacing } = require('./text_clean');
const { renderScheduleHtml } = require('../figma-plugin/schedule_html');

// 1. Heal PDF split-word kerning artifacts
assert.strictEqual(cleanPdfSpacing('Steinbrenner tunnel P ost-game'), 'Steinbrenner tunnel Post-game');
assert.strictEqual(cleanPdfSpacing('TEEN ELI lands W erth-es q ue'), 'TEEN ELI lands Werth-esque');
assert.strictEqual(cleanPdfSpacing('Rain P ELTING the car'), 'Rain PELTING the car');
assert.strictEqual(cleanPdfSpacing('At the collector ’ s table'), 'At the collector’s table');

// 2. Preserve valid single-letter words ("A", "I", "a")
assert.strictEqual(cleanPdfSpacing('A dog and I went to a store'), 'A dog and I went to a store');

// 3. Verify HTML export has no FilmBrain watermark or generatedAt timestamp
const html = renderScheduleHtml([{
  number: 1,
  date: '2026-12-08',
  locations: ['Steinbrenner tunnel P ost-game'],
  events: [{ kind: 'SHOOT', location: 'Steinbrenner tunnel P ost-game', scenes: [{ number: '1', frames: [{ id: '1-1', description: 'Rain P ELTING the car' }] }] }]
}], { generatedAt: '12/8/2026, 2:00:00 PM' });
assert.ok(!/filmbrain/i.test(html), 'HTML export must not contain FilmBrain watermark');
assert.ok(!html.includes('2:00:00 PM'), 'HTML export must not contain generatedAt timestamp');
assert.ok(html.includes('Post-game'), 'HTML export heals P ost-game');
assert.ok(html.includes('PELTING'), 'HTML export heals P ELTING');

console.log('PDF text cleaner & clean exports OK');
