const assert=require('assert');
const {isStoryboard,parseStoryboard}=require('./production_input');
const {scheduleProduction}=require('./production_scheduler');

const text=[
  'DAY ONE',
  '__SHOT__\t1-1\tEli steps to the plate.\tEXT Little League field\tMorning\tRuss|Young Eli|BG x25\tCU past feet',
  '__SHOT__\t1-2\tEli swings.\tEXT Little League field\tMorning\tRuss|Young Eli|BG x25\tLow angle',
  '__SHOT__\t4-1\tRuss reaches for the coffee.\tINT Diner\tDay\tRuss|Waitress\tWide'
].join('\n');
assert.strictEqual(isStoryboard('Storyboard.pdf',text),true);
const scenes=parseStoryboard(text,'Storyboard.pdf');
assert.strictEqual(scenes.length,2);
assert.strictEqual(scenes[0].day_hint,1);
assert.strictEqual(scenes[0].location,'Little League field');
assert.strictEqual(scenes[0].tod,'MORNING');
assert.deepStrictEqual(scenes[0].characters,['Russ','Young Eli']);
assert.strictEqual(scenes[0].frames.length,2);
assert.deepStrictEqual(scenes[0].requirements,['BG x25']);

const schedule=scheduleProduction(scenes,{startDate:'2026-12-07',crewCall:'07:00',skipWeekends:false});
assert.strictEqual(schedule.days.length,1);
assert.strictEqual(schedule.days[0].storyboardDay,1);
assert.deepStrictEqual(schedule.days[0].scenes,['1','4']);
assert.ok(schedule.days[0].events.some(e=>e.kind==='SHOOT'));
assert.strictEqual(schedule.days[0].events.find(e=>e.kind==='General Crew Call').start,'07:00');
console.log('Production attachment parsing and scheduling OK');
