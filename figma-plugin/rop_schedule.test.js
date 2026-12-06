const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { buildScheduleWorkbook } = require('../src/schedule_xlsx');
const { parseSheet, parseWorkbook, parseSchedulePdf, buildImportedDays, timeValue, dateValue, mapImageAnchorsToShotIds, frameImageFileName } = require('./rop_schedule');

const source = parseSheet([
  ['DAY:', 'Monday', 'FILMBRAIN SHOOT SCHEDULE'],
  ['DATE:', '12/7/2026'],
  ['DAY:', '1 of 2'],
  ['FRAMES', '', 'SCENE DESCRIPTION', 'CAST', 'TIMES', 'SCENE REQUIREMENTS'],
  ['', '', '', '', '6:00 AM', 'Production Call'],
  ['', '', '', '', '6:30 AM', 'Breakfast RTS'],
  ['', '', '', '', '7:00 AM', 'General Crew Call'],
  ['Diner · Scenes 1', '', '', '', '7:00–7:15 AM', 'SET'],
  ['', '', '', '', '7:15–9:00 AM', 'SHOOT'],
  ['1-1', '', 'INT. Diner - DAY', 'Mara', '', 'Coffee cup'],
  ['1-2', '', 'INT. Diner - DAY', 'Mara\nWaiter', '', 'Wardrobe change'],
  ['', '', '', '', '12:00–1:00 PM', 'Lunch'],
  ['', '', '', '', '', 'Camera Wrap'],
], 'Production Day One', 1);
const scene = {
  number: '1',
  heading: 'INT. Diner - DAY',
  day_hint: 1,
  characters: ['Mara', 'Waiter'],
  frames: [{ id: '1-1' }, { id: '1-2' }],
};

assert.equal(source.number, 1);
assert.equal(source.date, '2026-12-07');
assert.equal(source.weekday, 'Monday');
assert.equal(source.hasSchedule, true);
assert.deepEqual(source.shots.map((shot) => shot.id), ['1-1', '1-2']);
assert.deepEqual(source.events.map((event) => event.kind), [
  'Production Call',
  'Breakfast RTS',
  'General Crew Call',
  'SET',
  'SHOOT',
  'Lunch',
  'Camera Wrap',
]);
assert.equal(source.events[0].start, '06:00');
assert.equal(source.events[3].end, '07:15');
assert.deepEqual(source.events[4].shotIds, ['1-1', '1-2']);

const days = buildImportedDays([source], [scene]);
assert.equal(days[0].date, '2026-12-07');
assert.deepEqual(days[0].scenes, ['1']);
assert.deepEqual(days[0].events.find((event) => event.kind === 'SHOOT').scenes, [scene]);
assert.equal(days[0].events.find((event) => event.kind === 'SHOOT').start, '07:15');
assert.equal(days[0].events.find((event) => event.kind === 'Camera Wrap').start, null);
assert.ok(days[0].warnings.includes('Camera Wrap: time not provided in source.'));
assert.equal(timeValue(0.25).start, '06:00');
assert.deepEqual(timeValue('7:15 PM–8:00 PM'), { start: '19:15', end: '20:00' });
assert.deepEqual(timeValue('07:15–08:00'), { start: '07:15', end: '08:00' });
assert.equal(dateValue((Date.UTC(2026, 11, 7) - Date.UTC(1899, 11, 30)) / 86400000), '2026-12-07');
assert.deepEqual(
  mapImageAnchorsToShotIds([['FRAMES'], ['1-1\n1-2']], [1, 1, 1]),
  ['1-1', '1-2', ''],
);
assert.equal(frameImageFileName('1.2'), '1-2.png');
assert.equal(frameImageFileName('1-2', 'jpeg'), '1-2.jpg');
assert.throws(() => frameImageFileName('unknown'));
assert.throws(() => frameImageFileName('1-2', 'webp'));

const pdfSchedule = parseSchedulePdf([{
  items: [
    { text: 'DAY:', x: 19, y: 551 }, { text: 'Monday', x: 58, y: 551 },
    { text: 'DATE:', x: 19, y: 542 }, { text: '11/23/2026', x: 58, y: 542 },
    { text: 'DAY:', x: 19, y: 533 }, { text: '1 of 2', x: 58, y: 533 },
    { text: 'FRAMES', x: 19, y: 524 }, { text: 'SCENE DESCRIPTION', x: 259, y: 524 },
    { text: 'CAST', x: 428, y: 524 }, { text: 'TIMES', x: 493, y: 524 },
    { text: 'SCENE REQUIREMENTS', x: 613, y: 524 },
    { text: '4:30A', x: 496, y: 507 }, { text: 'Production Call', x: 534, y: 507 },
    { text: '"RORY TP5 OPEN / BALL DOC."', x: 243, y: 463 },
    { text: '5:30A-7A', x: 491, y: 463 }, { text: 'SET', x: 534, y: 463 },
    { text: '#6 FAIRWAY-TEE / LOOKING SOUTH', x: 235, y: 455 },
    { text: '7A-7:30A', x: 491, y: 455 }, { text: 'SHOOT', x: 534, y: 455 },
    { text: '2, 7', x: 45, y: 270 }, { text: '* 120 FPS / NEG SIDE / TILT DOWN', x: 238, y: 270 },
    { text: 'Rory', x: 430, y: 270 }, { text: 'Hero Ball', x: 534, y: 270 },
    { text: '18, 3', x: 42, y: 226 }, { text: '120 FPS / SPIN', x: 208, y: 226 },
    { text: 'Sound', x: 534, y: 217 },
    { text: 'LUNCH 12P-1P', x: 346, y: 100 },
  ],
}, {
  items: [
    { text: 'UNNUMBERED SECTION', x: 243, y: 350 }, { text: '1P-1:15P', x: 491, y: 350 }, { text: 'SET', x: 534, y: 350 },
    { text: '#6 FAIRWAY', x: 235, y: 342 }, { text: '1:15P-2P', x: 491, y: 342 }, { text: 'SHOOT', x: 534, y: 342 },
    { text: '* WIDE SWING', x: 251, y: 330 }, { text: 'Rory', x: 430, y: 330 }, { text: 'Hero Ball', x: 534, y: 330 },
    { text: 'CAMERA WRAP', x: 270, y: 320 }, { text: '2P', x: 491, y: 320 },
  ],
}]);
assert.equal(pdfSchedule.recognized, true);
assert.equal(pdfSchedule.days[0].number, 1);
assert.equal(pdfSchedule.days[0].date, '2026-11-23');
assert.equal(pdfSchedule.days[0].weekday, 'Monday');
assert.deepEqual(pdfSchedule.days[0].shots.map((shot) => shot.sceneNumber), ['2', '7', '18', '3']);
assert.ok(pdfSchedule.days[0].shots.every((shot) => !shot.id.includes('-')));
assert.deepEqual(
  pdfSchedule.days[0].events.map(({ kind, start, end }) => [kind, start, end]),
  [
    ['Production Call', '04:30', '04:30'],
    ['SET', '05:30', '07:00'],
    ['SHOOT', '07:00', '07:30'],
    ['Lunch', '12:00', '13:00'],
    ['SET', '13:00', '13:15'],
    ['SHOOT', '13:15', '14:00'],
    ['Camera Wrap', '14:00', '14:00'],
  ],
);
assert.deepEqual(pdfSchedule.days[0].events.find((event) => event.kind === 'SHOOT').sceneNumbers, ['2', '7', '18', '3']);
assert.equal(pdfSchedule.days[0].events[1].location, '#6 FAIRWAY-TEE / LOOKING SOUTH');
const unnumberedShoot = pdfSchedule.days[0].events.filter((event) => event.kind === 'SHOOT').at(-1);
assert.equal(unnumberedShoot.sourceScenes.length, 1);
assert.equal(unnumberedShoot.sourceScenes[0].number, '');
assert.equal(unnumberedShoot.sourceScenes[0].heading, 'UNNUMBERED SECTION');
assert.equal(unnumberedShoot.sourceScenes[0].frames[0].frame, '* WIDE SWING');
assert.deepEqual(unnumberedShoot.sourceScenes[0].characters, ['Rory']);
const importedPdfDay = buildImportedDays(pdfSchedule.days, pdfSchedule.days.flatMap((day) => day.events.flatMap((event) => event.sourceScenes || [])))[0];
assert.equal(importedPdfDay.events.filter((event) => event.kind === 'SHOOT').at(-1).scenes.length, 1);
assert.ok(!importedPdfDay.warnings.includes('A SHOOT block has no matching scene rows.'));

async function testWorkbookRoundTrip() {
  const bytes = await buildScheduleWorkbook([{
    number: 1,
    date: '2026-12-07',
    type: 'DAY',
    locations: ['Little League field'],
    events: [
      { kind: 'Production Call', start: '06:00', end: '06:00' },
      { kind: 'Breakfast RTS', start: '06:30', end: '06:30' },
      { kind: 'General Crew Call', start: '07:00', end: '07:00' },
      { kind: 'SET', start: '07:00', end: '07:15', location: 'Little League field', sceneNumbers: ['1'] },
      { kind: 'SHOOT', start: '07:15', end: '09:00', location: 'Little League field', sceneNumbers: ['1'], scenes: [scene] },
      { kind: 'Lunch', start: '12:00', end: '13:00' },
    ],
  }], { title: 'ROP Round Trip' });
  const workbook = XLSX.read(bytes, { type: 'buffer' });
  const imported = parseWorkbook(workbook.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' }),
  })));
  assert.equal(imported[0].date, '2026-12-07');
  assert.equal(imported[0].events.find((event) => event.kind === 'SHOOT').start, '07:15');
  assert.equal(imported[0].events.find((event) => event.kind === 'SHOOT').end, '09:00');
  assert.deepEqual(imported[0].events.find((event) => event.kind === 'SHOOT').shotIds, ['1-1', '1-2']);
  const pdfBytes = await buildScheduleWorkbook([importedPdfDay], { title: 'Imported PDF Schedule' });
  const pdfWorkbook = XLSX.read(pdfBytes, { type: 'buffer' });
  const pdfRows = XLSX.utils.sheet_to_json(pdfWorkbook.Sheets[pdfWorkbook.SheetNames[0]], { header: 1, defval: '' });
  const pdfText = pdfRows.flat().join('\n');
  assert.ok(pdfText.includes('UNNUMBERED SECTION'));
  assert.ok(pdfText.includes('* WIDE SWING'));
  assert.ok(pdfText.includes('1:15P–2:00P'));
  console.log('ROP and PDF schedule imports preserve source scenes and timing through workbook export');
}

testWorkbookRoundTrip().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
