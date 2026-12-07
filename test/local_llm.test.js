const test = require('node:test');
const assert = require('node:assert/strict');
const { applyScheduleEdits, extractJsonObject } = require('../src/local_llm');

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

  assert.equal(res.info.call, '7:30 AM');
  assert.equal(res.days.length, 1);
  assert.deepEqual(
    res.days[0].scenes.map(s => s.number),
    ['1', '3', '2', '4']
  );
});
