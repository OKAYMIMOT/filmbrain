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

test('interpretScheduleInstruction and applyScheduleEdits reorder locations deterministically', async () => {
  const days = [
    {
      number: 1,
      date: '2026-12-11',
      locations: ['EXT. LAS VEGAS STRIP / WALKWAY', 'INT. CASINO / BLACKJACK TABLE', 'EXT. DAY CLUB / POOL', 'INT. HOTEL SUITE'],
      scenes: ['1', '2', '3', '4', '8', '9', '10', '11'],
      events: [
        { kind: 'SHOOT', location: 'EXT. LAS VEGAS STRIP / WALKWAY', sceneNumbers: ['1', '2'] },
        { kind: 'SHOOT', location: 'INT. CASINO / BLACKJACK TABLE', sceneNumbers: ['3', '4'] },
        { kind: 'SHOOT', location: 'EXT. DAY CLUB / POOL', sceneNumbers: ['8', '9'] },
        { kind: 'SHOOT', location: 'INT. HOTEL SUITE', sceneNumbers: ['10', '11'] }
      ]
    }
  ];
  const interp = await interpretScheduleInstruction(
    '',
    'LETS REARRANGE THE SHOOTING ORDER. LETS START AT THE DAY CLUB THEN, MOVE TO THE VEGAS STRIP, THEN GO INSIDE THE CASINO THEN HOTEL SUITE',
    days,
    {}
  );
  assert.equal(interp.actions[0].type, 'reorder_locations');
  const out = applyScheduleEdits(days, {}, interp.actions);
  assert.deepEqual(out.days[0].locations, [
    'EXT. DAY CLUB / POOL',
    'EXT. LAS VEGAS STRIP / WALKWAY',
    'INT. CASINO / BLACKJACK TABLE',
    'INT. HOTEL SUITE'
  ]);
  assert.deepEqual(out.days[0].scenes, ['8', '9', '1', '2', '3', '4', '10', '11']);
});

test('extractJsonObject repairs trailing commas, missing commas, and truncated arrays', () => {
  const repaired = extractJsonObject('{"summary":"ok","actions":[{"type":"swap_scenes","sceneA":"1","sceneB":"2"}{"type":"group_by_location"},]}');
  assert.equal(repaired.actions.length, 2);
  const truncated = extractJsonObject('{"summary":"ok","actions":[{"type":"move_scene","scene":"8","toDay":1},{"type":"move_scene","scene":"9"');
  assert.equal(truncated.actions.length, 1);
  assert.equal(truncated.actions[0].scene, '8');
});

test('interpretScheduleInstruction handles start/end location, swap locations, and frame swaps', async () => {
  const days = [
    {
      number: 1,
      date: '2026-12-11',
      locations: ['EXT. LAS VEGAS STRIP / WALKWAY', 'INT. CASINO / BLACKJACK TABLE', 'EXT. DAY CLUB / POOL', 'INT. HOTEL SUITE'],
      scenes: ['1', '2', '3', '4', '8', '9', '10', '11'],
      events: [
        { kind: 'SHOOT', location: 'EXT. LAS VEGAS STRIP / WALKWAY', sceneNumbers: ['1', '2'] },
        { kind: 'SHOOT', location: 'INT. CASINO / BLACKJACK TABLE', sceneNumbers: ['3', '4'] },
        { kind: 'SHOOT', location: 'EXT. DAY CLUB / POOL', sceneNumbers: ['8', '9'] },
        { kind: 'SHOOT', location: 'INT. HOTEL SUITE', sceneNumbers: ['10', '11'] }
      ]
    }
  ];

  const startEnd = await interpretScheduleInstruction('', 'START THE DAY AT THE POOL AND END THE DAY EXT LAS VEGAS STRIP.', days, {});
  const out1 = applyScheduleEdits(days, {}, startEnd.actions);
  assert.equal(out1.days[0].locations[0], 'EXT. DAY CLUB / POOL');
  assert.equal(out1.days[0].locations[3], 'EXT. LAS VEGAS STRIP / WALKWAY');

  const swapLoc = await interpretScheduleInstruction('', 'SWITCH THE POOL LOCATION WITH THE BLACKJACK TABLE', days, {});
  const out2 = applyScheduleEdits(days, {}, swapLoc.actions);
  assert.deepEqual(out2.days[0].locations, [
    'EXT. LAS VEGAS STRIP / WALKWAY',
    'EXT. DAY CLUB / POOL',
    'INT. CASINO / BLACKJACK TABLE',
    'INT. HOTEL SUITE'
  ]);

  const swapFrame = await interpretScheduleInstruction('', 'switch frame 2-A with frame 3-B', days, {});
  assert.deepEqual(swapFrame.actions, [{ type: 'swap_scenes', sceneA: '2', sceneB: '3' }]);

  const moveBefore = await interpretScheduleInstruction('', 'MOVE THE POOL LOCATION TO BEFORE THE LAS VEGAS STIP', days, {});
  const out3 = applyScheduleEdits(days, {}, moveBefore.actions);
  assert.equal(out3.days.length, 1);
  assert.deepEqual(out3.days[0].locations, [
    'EXT. DAY CLUB / POOL',
    'EXT. LAS VEGAS STRIP / WALKWAY',
    'INT. CASINO / BLACKJACK TABLE',
    'INT. HOTEL SUITE'
  ]);

  const frameDays = [{
    number: 1,
    date: '2026-12-11',
    scenes: ['1', '4', '13'],
    events: [{
      kind: 'SHOOT',
      location: 'INT. BUTT',
      scenes: [
        { number: '1', frames: [{ id: '1-1' }, { id: '1-2' }, { id: '1-3' }, { id: '1-4' }, { id: '1-5' }] },
        { number: '4', frames: [{ id: '4-A' }] },
        { number: '13', frames: Array.from({ length: 14 }, (_, i) => ({ id: `13-${i + 1}` })) }
      ]
    }]
  }];
  const moveFrame = await interpretScheduleInstruction('', 'MOVE INT BUTT FRAME 6 AFTER FRAME 20', frameDays, {});
  assert.equal(moveFrame.actions[0].type, 'move_scene');
  assert.equal(moveFrame.actions[0].scene, '4');
  assert.equal(moveFrame.actions[0].afterScene, '13');
  const out4 = applyScheduleEdits(frameDays, {}, moveFrame.actions);
  assert.deepEqual(out4.days[0].scenes, ['1', '13', '4']);
});

test('interpretScheduleInstruction handles dad-style multi-location, explicit frame orders, and lunch breaks', async () => {
  const { recalculateDayEvents } = require('../src/production_scheduler');
  const baseDays = [
    {
      number: 1,
      date: '2026-12-11',
      locations: ['EXT. LAS VEGAS STRIP / WALKWAY', 'INT. CASINO / BLACKJACK TABLE', 'EXT. DAY CLUB / POOL', 'INT. HOTEL SUITE'],
      scenes: ['3', '4', '5', '14', '15', '16', '17', '18', '19', '20', '8', '9A', '9B', '21'],
      events: [
        { kind: 'General Crew Call', start: '07:00', end: '07:00' },
        { kind: 'SHOOT', location: 'EXT. LAS VEGAS STRIP / WALKWAY', sceneNumbers: ['3', '4', '5'], scenes: [{ number: '3', location: 'EXT. LAS VEGAS STRIP / WALKWAY' }, { number: '4', location: 'EXT. LAS VEGAS STRIP / WALKWAY' }, { number: '5', location: 'EXT. LAS VEGAS STRIP / WALKWAY' }] },
        { kind: 'SHOOT', location: 'INT. CASINO / BLACKJACK TABLE', sceneNumbers: ['14', '15', '16', '17', '18', '19', '20'], scenes: ['14', '15', '16', '17', '18', '19', '20'].map(n => ({ number: n, location: 'INT. CASINO / BLACKJACK TABLE' })) },
        { kind: 'SHOOT', location: 'EXT. DAY CLUB / POOL', sceneNumbers: ['8', '9A', '9B'], scenes: ['8', '9A', '9B'].map(n => ({ number: n, location: 'EXT. DAY CLUB / POOL' })) },
        { kind: 'SHOOT', location: 'INT. HOTEL SUITE', sceneNumbers: ['21'], scenes: [{ number: '21', location: 'INT. HOTEL SUITE' }] }
      ]
    }
  ];

  // Example 1: explicit frame order + locations + break for lunch
  const ex1 = await interpretScheduleInstruction(
    '',
    'start the day in this order 9a, 9b, 8 at pool, then move to ext. street frames 3, 5, 4. then move into casino for frames 19,20,18,17,15,14,16, then break for lunch.',
    baseDays,
    {}
  );
  assert.equal(ex1.actions[0].type, 'apply_day_plan');
  const out1 = applyScheduleEdits(baseDays, {}, ex1.actions);
  assert.deepEqual(out1.days[0].locations, [
    'EXT. DAY CLUB / POOL',
    'EXT. LAS VEGAS STRIP / WALKWAY',
    'INT. CASINO / BLACKJACK TABLE',
    'INT. HOTEL SUITE'
  ]);
  assert.deepEqual(out1.days[0].scenes, ['9A', '9B', '8', '3', '5', '4', '19', '20', '18', '17', '15', '14', '16', '21']);
  assert.equal(out1.days[0].lunchAfterLocation, 'INT. CASINO / BLACKJACK TABLE');
  assert.equal(out1.days[0].manualOrder, true);

  // Verify recalculateDayEvents places Lunch right after Casino and preserves explicit frame order
  const sceneObjs1 = out1.days[0].scenes.map(n => ({
    number: n,
    location: ['9A', '9B', '8'].includes(n)
      ? 'EXT. DAY CLUB / POOL'
      : ['3', '4', '5'].includes(n)
        ? 'EXT. LAS VEGAS STRIP / WALKWAY'
        : n === '21'
          ? 'INT. HOTEL SUITE'
          : 'INT. CASINO / BLACKJACK TABLE'
  }));
  const evs1 = recalculateDayEvents(out1.days[0], sceneObjs1, new Map(), { preserveOrder: true });
  const lunchIdx = evs1.findIndex(e => e.kind === 'Lunch');
  assert.ok(lunchIdx > 0);
  assert.equal(evs1[lunchIdx - 1].kind, 'SHOOT');
  assert.equal(evs1[lunchIdx - 1].location, 'INT. CASINO / BLACKJACK TABLE');
  assert.deepEqual(evs1[lunchIdx - 1].sceneNumbers, ['19', '20', '18', '17', '15', '14', '16']);

  // Example 2: ext day club -> ext.street -> int. casino -> break for lunch -> hotel suite
  const ex2 = await interpretScheduleInstruction(
    '',
    'start day at the ext day club, then move to ext.street scene, then move to int. casino, break for lunch. move up to hotel suite.',
    baseDays,
    {}
  );
  assert.equal(ex2.actions[0].type, 'apply_day_plan');
  const out2 = applyScheduleEdits(baseDays, {}, ex2.actions);
  assert.deepEqual(out2.days[0].locations, [
    'EXT. DAY CLUB / POOL',
    'EXT. LAS VEGAS STRIP / WALKWAY',
    'INT. CASINO / BLACKJACK TABLE',
    'INT. HOTEL SUITE'
  ]);
  assert.equal(out2.days[0].lunchAfterLocation, 'INT. CASINO / BLACKJACK TABLE');

  // Example 3: start at pool -> street -> casino -> end day in hotel suite
  const ex3 = await interpretScheduleInstruction(
    '',
    'start at pool, then go to street, then move to casino, end day in hotel suite.',
    baseDays,
    {}
  );
  assert.equal(ex3.actions[0].type, 'reorder_locations');
  const out3 = applyScheduleEdits(baseDays, {}, ex3.actions);
  assert.deepEqual(out3.days[0].locations, [
    'EXT. DAY CLUB / POOL',
    'EXT. LAS VEGAS STRIP / WALKWAY',
    'INT. CASINO / BLACKJACK TABLE',
    'INT. HOTEL SUITE'
  ]);
});

test('interpretScheduleInstruction moves frame 8-A to another spot (before/after, start/end, position, same-scene)', async () => {
  const days = [
    {
      number: 1,
      date: '2026-12-11',
      scenes: ['1', '3', '8'],
      events: [
        {
          kind: 'SHOOT',
          location: 'EXT. POOL',
          scenes: [
            { number: '1', frames: [{ id: '1-A' }] },
            { number: '3', frames: [{ id: '3-A' }, { id: '3-B' }] },
            { number: '8', frames: [{ id: '8-A' }, { id: '8-B' }] }
          ]
        }
      ]
    }
  ];

  // Move 8-A before 3-B (without repeating "frame")
  const m1 = await interpretScheduleInstruction('', 'move frame 8-A before 3-B', days, {});
  assert.equal(m1.actions[0].type, 'move_scene');
  assert.equal(m1.actions[0].scene, '8');
  assert.equal(m1.actions[0].beforeScene, '3');
  const o1 = applyScheduleEdits(days, {}, m1.actions);
  assert.deepEqual(o1.days[0].scenes, ['1', '8', '3']);
  assert.equal(o1.days[0].manualOrder, true);

  // Move 8-A to the start
  const m2 = await interpretScheduleInstruction('', 'move frame 8-A to the start', days, {});
  const o2 = applyScheduleEdits(days, {}, m2.actions);
  assert.deepEqual(o2.days[0].scenes, ['8', '1', '3']);

  // Move 8-A after 8-B (same scene frame reorder)
  const m3 = await interpretScheduleInstruction('', 'move frame 8-A after 8-B', days, {});
  assert.equal(m3.actions[0].type, 'move_frame');
  const o3 = applyScheduleEdits(days, {}, m3.actions);
  assert.deepEqual(o3.days[0].events[0].scenes[2].frames.map(f => f.id), ['8-B', '8-A']);
});
