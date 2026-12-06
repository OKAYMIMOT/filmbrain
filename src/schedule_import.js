const { buildImportedDays } = require('../figma-plugin/rop_schedule');

function scenesFromSchedule(schedule) {
  if (!schedule || !Array.isArray(schedule.days)) throw new Error('Imported schedule data is invalid.');
  const scenes = [], usedNumbers = new Set();
  for (const day of schedule.days) {
    for (const event of day.events || []) {
      if (event.kind !== 'SHOOT') continue;
      for (const [sceneIndex, source] of (event.sourceScenes || []).entries()) {
        const baseNumber = String(source.number || source.sourceKey || `UNNUMBERED DAY ${day.number} SCENE ${sceneIndex + 1}`).trim();
        let number = baseNumber, suffix = 2;
        while (usedNumbers.has(number.toUpperCase())) number = `${baseNumber} (${suffix++})`;
        usedNumbers.add(number.toUpperCase());
        scenes.push({
          number,
          heading: source.heading || `Scene ${number}`,
          int_ext: source.int_ext || '',
          location: source.location || event.location || '',
          tod: source.tod || '',
          body: source.body || '',
          characters: Array.isArray(source.characters) ? source.characters : [],
          eighths: Number(source.eighths) || 0,
          day_hint: Number(day.number) || null,
          frames: Array.isArray(source.frames) ? source.frames : [],
          requirements: Array.isArray(source.requirements) ? source.requirements : [],
        });
      }
    }
  }
  return scenes;
}

function buildDaysFromSchedule(schedule, scenes, options = {}) {
  if (!schedule || !Array.isArray(schedule.days)) throw new Error('Imported schedule data is invalid.');
  return buildImportedDays(schedule.days, scenes, options);
}

module.exports = { scenesFromSchedule, buildDaysFromSchedule };
