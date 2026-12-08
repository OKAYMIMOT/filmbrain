const test = require('node:test');
const assert = require('node:assert/strict');
const { applyScheduleEdits, extractJsonObject, parseCrewCallInstruction, interpretScheduleInstruction } = require('../src/local_llm');

test('extractJsonObject parses fenced and plain JSON', () => {
  const plain = extractJsonObject('{"summary":"ok","actions":[]}');
  assert.equal(plain.summary, 'ok');
  const fenced = extractJsonObject('```json\n{"summary":"moved","actions":[{"type":"set_crew_call","time":"7:30 AM"}]}\n```');
  assert.equal(fenced.actions.length, 1);
  assert.equal(fenced.actions[0].time, '7:30 AM');
});

test('applyScheduleEdits moves scenes, updates crew call, and groups by location', () => {
  const days = [
    {
      number: 1,
      date: '2026-05-01',
      scenes: [
        { number: '1', location: 'GAS STATION' },
        { number: '2', location: 'DINER' },
        { number: '3', location: 'GAS STATION' }
      ]
    },
    {
      number: 2,
      date: '2026-05-02',
      scenes: [{ number: '4', location: 'PARK' }]
    }
  ];

  const res = applyScheduleEdits(days, { title: 'Old', call: '08:00' }, [
    { type: 'set_crew_call', time: '7:30 AM' },
    { type: 'move_scene', scene: '4', toDay: 1, position: 'end' },
    { type: 'group_by_location', day: 1 }
  ]);

  assert.equal(res.info.call, '07:30');
  assert.equal(res.days.length, 1);
  assert.deepEqual(
    res.days[0].scenes.map(s => s.number),
    ['1', '3', '2', '4']
  );
});

test('parseCrewCallInstruction and applyScheduleEdits shift a specific day call time and events', async () => {
  const parsed = parseCrewCallInstruction('CHANGE DAY 2 CALL TIME TO 8AM');
  assert.deepEqual(parsed, { day: 2, time: '08:00', display: '8AM' });

  const interp = await interpretScheduleInstruction('', 'change day 2 call time to 8am', [], {});
  assert.equal(interp.actions[0].type, 'set_crew_call');
  assert.equal(interp.actions[0].day, 2);
  assert.equal(interp.actions[0].time, '08:00');

  const days = [
    {
      number: 1,
      date: '2026-05-01',
      scenes: [{ number: '1', location: 'FIELD' }],
      events: [
        { kind: 'Production Call', start: '06:00', end: '06:00' },
        { kind: 'General Crew Call', start: '07:00', end: '07:00' }
      ]
    },
    {
      number: 2,
      date: '2026-05-02',
      scenes: [{ number: '2', location: 'STORE' }],
      timing: { call: '07:00', slots: [{ scene: '2', start: '07:30', end: '09:00' }] },
      events: [
        { kind: 'Production Call', start: '06:00', end: '06:00' },
        { kind: 'Breakfast RTS', start: '06:30', end: '06:30' },
        { kind: 'General Crew Call', start: '07:00', end: '07:00' },
        { kind: 'SHOOT', start: '07:30', end: '09:00', scenes: [{ number: '2', start: '07:30', end: '09:00' }] },
        { kind: 'Lunch', start: '13:00', end: '13:30' },
        { kind: 'Camera Wrap', start: '19:00', end: '19:00' }
      ]
    }
  ];

  const out = applyScheduleEdits(days, {}, interp.actions);
  // Day 1 unchanged
  assert.equal(out.days[0].events[1].start, '07:00');
  // Day 2 shifted by +60 min
  assert.equal(out.days[1].call, '08:00');
  assert.equal(out.days[1].events[0].start, '07:00'); // Production Call
  assert.equal(out.days[1].events[1].start, '07:30'); // Breakfast RTS
  assert.equal(out.days[1].events[2].start, '08:00'); // General Crew Call
  assert.equal(out.days[1].events[3].start, '08:30'); // SHOOT start
  assert.equal(out.days[1].events[3].end, '10:00');   // SHOOT end
  assert.equal(out.days[1].events[4].start, '14:00'); // Lunch
  assert.equal(out.days[1].events[5].start, '20:00'); // Camera Wrap
  assert.equal(out.days[1].timing.slots[0].start, '08:30');
});
