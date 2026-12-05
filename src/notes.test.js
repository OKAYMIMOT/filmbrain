const assert = require('assert');
const { parseNotes, previewNoteChanges } = require('./notes');

const actions = parseNotes(`
  Move scene 2 to day 2.
  Cut scene 3.
  Sarah is out 2026-12-10
  Add rain tower to scene 1
  Make scene 1 night
`);

assert.strictEqual(actions.length, 5);
assert.deepStrictEqual(actions[0], { type: 'move_scene', scene: '2', toDay: 2, raw: 'Move scene 2 to day 2.' });
assert.strictEqual(actions[1].type, 'cut_scene');
assert.strictEqual(actions[2].type, 'cast_unavailable');
assert.strictEqual(actions[3].type, 'add_element');
assert.strictEqual(actions[4].type, 'set_tod');

const days = [
  { number: 1, date: '2026-12-10', scenes: ['1', '2'], cast: ['SARAH'], eighths: 8, locations: ['DINER'] },
  { number: 2, date: '2026-12-11', scenes: ['3'], cast: [], eighths: 4, locations: ['PARK'] }
];
const scenes = [
  { number: '1', eighths: 4, characters: ['SARAH'] },
  { number: '2', eighths: 4, characters: ['JOHN'] },
  { number: '3', eighths: 4, characters: [] }
];

const res = previewNoteChanges(actions, days, scenes);
assert.deepStrictEqual(res.proposedDays[0].scenes, ['1']);
assert.deepStrictEqual(res.proposedDays[1].scenes, ['2']);
assert.strictEqual(res.addedElements.length, 1);
assert.ok(res.warnings.some(w => w.includes('SARAH is scheduled on Day 1')));
assert.strictEqual(days[0].scenes.length, 2, 'must not mutate original days');

console.log('notes parser & preview OK');
