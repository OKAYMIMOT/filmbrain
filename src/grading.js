// Real-world commercial AD Shot Difficulty Grading System.
// Grades each scene/shot A (fast) -> D (major reset) and estimates realistic minutes on set.

const GRADES = {
  A: { label: 'A (Fast / Insert)', baseMinutes: 20, resetMinutes: 10 },
  B: { label: 'B (Standard)', baseMinutes: 40, resetMinutes: 15 },
  C: { label: 'C (Complex)', baseMinutes: 75, resetMinutes: 25 },
  D: { label: 'D (Major / Hero)', baseMinutes: 120, resetMinutes: 40 }
};

function gradeScene(scene, elements = []) {
  const text = `${scene.heading || ''} ${scene.body || ''}`.toLowerCase();
  const elNames = elements.filter(e => e.status !== 'deleted').map(e => `${e.category} ${e.name}`.toLowerCase()).join(' ');
  const combined = `${text} ${elNames}`;

  let score = 0;
  if (String(scene.int_ext || '').toUpperCase().startsWith('EXT')) score += 1;
  if (String(scene.tod || '').toUpperCase().includes('NIGHT')) score += 1;
  if ((scene.characters || []).length >= 3) score += 1;
  if ((scene.eighths || 0) >= 8) score += 1;

  if (/\b(stunt|pyro|fire|explosion|underwater|rain tower|crane|technocrane|helicopter|drone|animal|minor|child|car mount|process trailer)\b/i.test(combined)) {
    score += 3;
  } else if (/\b(steadicam|dolly|jib|sfx|rain|smoke|fog|crowd|extras|vfx|greenscreen|vehicle|car)\b/i.test(combined)) {
    score += 2;
  }

  const grade = score >= 5 ? 'D' : score >= 3 ? 'C' : score >= 1 ? 'B' : 'A';
  const spec = GRADES[grade];
  const estMinutes = spec.baseMinutes + Math.max(0, ((scene.eighths || 1) - 1) * 8);
  return { grade, label: spec.label, estMinutes, resetMinutes: spec.resetMinutes, totalMinutes: estMinutes + spec.resetMinutes };
}

function estimateDayTiming(dayScenes, elementsByScene = {}, { wrapMinutes = 75, lunchMinutes = 60, maxDayMinutes = 780 } = {}) {
  let shootMinutes = 0;
  const breakdown = [];
  for (const s of dayScenes) {
    const g = gradeScene(s, elementsByScene[s.number] || []);
    shootMinutes += g.totalMinutes;
    breakdown.push({ scene: s.number, ...g });
  }
  const locations = new Set(dayScenes.map(s => s.location).filter(Boolean));
  const companyMoves = Math.max(0, locations.size - 1);
  const moveMinutes = companyMoves * 60;
  const mealMinutes = shootMinutes > 300 ? lunchMinutes : 0; // 1-hr lunch included in 13-hr day
  const totalMinutes = shootMinutes + moveMinutes + mealMinutes + wrapMinutes;
  const over13h = totalMinutes > maxDayMinutes;
  return { totalMinutes, totalHours: +(totalMinutes / 60).toFixed(1), companyMoves, mealMinutes, wrapMinutes, over13h, breakdown };
}

module.exports = { GRADES, gradeScene, estimateDayTiming };
