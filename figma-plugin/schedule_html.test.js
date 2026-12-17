const assert = require('node:assert/strict');
const { renderScheduleHtml, renderSchedulePageImagesHtml } = require('./schedule_html');

const html = renderScheduleHtml([{
  number: 1,
  date: '11/23/2026',
  weekday: 'Monday',
  timingSource: 'imported',
  warnings: ['Camera Wrap: time not provided in source.'],
  locations: ['Apogee Golf Course'],
  events: [
    { kind: 'Production Call', start: '04:30', end: '04:30' },
    { kind: 'SET', start: '05:30', end: '07:00', location: 'Rory Tips Open / Ball Doc', sceneNumbers: ['6'] },
    { kind: 'SHOOT', start: '07:00', end: '07:30', location: 'Rory Tips Open / Ball Doc', sceneNumbers: ['6'], scenes: [{
      number: '6',
      heading: 'WIDE · DARK ECU SERIES IN SHADE',
      characters: ['Rory', 'Hero Ball'],
      frames: [{ id: '6-1', imageDataUrl: 'data:image/png;base64,ZmFrZQ==' }, { id: '6-2' }],
      requirements: ['Wardrobe #1', 'Wardrobe Change', 'Driver'],
    }] },
    { kind: 'Lunch', start: '12:00', end: '13:00' },
    { kind: 'Camera Wrap', start: null, end: null },
  ],
}], { title: '<TaylorMade>', address: '2103 SW Bridge Rd.', logoDataUrl: 'data:image/png;base64,ZmFrZQ==' });

assert.ok(html.includes('<title>&lt;TaylorMade&gt;</title>'));
assert.ok(html.includes('DAY: Monday'));
assert.ok(html.includes('DATE: 11/23/2026'));
assert.ok(html.includes('SOURCE TIMES IMPORTED'));
assert.ok(html.includes('data:image/png;base64,ZmFrZQ=='));
assert.ok(html.includes('Camera Wrap: time not provided in source.'));
assert.ok(html.includes('4:30A'));
assert.ok(html.includes('5:30A–7:00A'));
assert.ok(html.includes('7:00A–7:30A'));
assert.ok(html.includes('TBD'));
assert.ok(html.includes('Wardrobe #1'));
assert.ok(html.includes('Wardrobe Change'));
assert.ok(html.includes('<img src="data:image/png;base64,ZmFrZQ==" alt="Storyboard frame 6-1">'));
assert.ok(!html.includes('STORYBOARD IMAGE'));
assert.ok(html.includes('<th colspan="2">FRAMES</th>'));
assert.ok(html.includes('<td colspan="4">Rory Tips Open / Ball Doc'));
assert.ok(html.includes('class="call lunch"'));
assert.ok(html.includes('12:00P'));
assert.ok(html.includes('#F4B183'));
assert.ok(html.includes('Lunch'));

const derivedWeekdayHtml = renderScheduleHtml(
  [{ number: 1, date: '2026-12-09', locations: ['Stage 1'], events: [] }],
  { title: 'Derived Weekday' }
);
assert.ok(derivedWeekdayHtml.includes('DAY: Wednesday'));
assert.ok(derivedWeekdayHtml.includes('DATE: 12/9/2026'));
assert.ok(derivedWeekdayHtml.includes('DAY: 1 of 1'));
assert.ok(!html.includes('<TaylorMade>'));
assert.ok(html.includes('@page{size:letter landscape'));

const pageImage = 'data:image/png;base64,aW1hZ2UtZGF0YQ==';
const exportedPages = renderSchedulePageImagesHtml([pageImage, pageImage], 'TaylorMade <Final>');
assert.ok(exportedPages.includes('<title>TaylorMade &lt;Final&gt;</title>'));
assert.equal((exportedPages.match(/<img /g) || []).length, 2);
assert.ok(exportedPages.includes(`src="${pageImage}"`));
assert.ok(exportedPages.includes('@page{size:letter landscape;margin:0}'));
assert.ok(!/https?:\/\//.test(exportedPages));
assert.throws(() => renderSchedulePageImagesHtml([]), /Export schedule pages from Figma first/);
assert.throws(() => renderSchedulePageImagesHtml(['https://example.com/page.png']), /must be embedded/);
console.log('Schedule HTML matches the six-column reference and preserves source times');
