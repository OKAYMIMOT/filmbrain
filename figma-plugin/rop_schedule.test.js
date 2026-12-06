const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { buildScheduleWorkbook } = require('../src/schedule_xlsx');
const { parseSheet, parseWorkbook, buildImportedDays, timeValue, dateValue, mapImageAnchorsToShotIds, frameImageFileName } = require('./rop_schedule');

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
  console.log('ROP schedule import preserves day, event, and timing data');
}

testWorkbookRoundTrip().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
