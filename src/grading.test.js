const assert = require('assert');
const { gradeScene, estimateDayTiming } = require('./grading');

const s1 = { number: '1', int_ext: 'INT', tod: 'DAY', characters: ['BOB'], eighths: 1, heading: 'INT. OFFICE - DAY', body: 'Bob sits.' };
const s2 = { number: '2', int_ext: 'EXT', tod: 'NIGHT', characters: ['BOB', 'ALICE', 'EVE'], eighths: 8, heading: 'EXT. STREET - NIGHT', body: 'Rain falls.' };
const simple = gradeScene(s1, []);
assert.strictEqual(simple.grade, 'A');

const complex = gradeScene(s2, [
  { category: 'sfx', name: 'rain tower', status: 'approved' }
]);
assert.strictEqual(complex.grade, 'D');

const day = estimateDayTiming([s1, s2], { '2': [{ category: 'sfx', name: 'rain tower', status: 'approved' }] });
assert.ok(day.totalMinutes > 150);
assert.strictEqual(day.breakdown.length, 2);

console.log('grading system OK');
