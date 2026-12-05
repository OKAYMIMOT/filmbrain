// Estimator from schedule + breakdown. ALL DEFAULT RATES ARE PLACEHOLDERS: replace with your rate card.
const { crewDay: rcCrew } = require('./ratecard');
const DEFAULT_RATES = { crewDay: { Director: 4000, DP: 2500, 'Camera Op/AC': 1800, Gaffer: 1400, Grip: 1200, Sound: 1300, 'Art/Props': 1300, 'Wardrobe/MU': 1300, '1st AD': 1500, Production: 1200 },
  cameraPackageDay: 3500, lightingGripDay: 2500, castDay: 855.2, extraDay: 250, locationDay: 3000, cateringPerHead: 35, crewHead: 25,
  element: { props: 150, wardrobe: 200, vehicles: 800, sfx: 1500, stunts: 2500, animals: 900, set_dressing: 400, makeup: 150, vfx: 2000, special_equipment: 1200, extras: 0 }, contingency: 0.1 };
function estimate(days, elementsByScene, rates = {}, cut = []) {
  const r = { ...DEFAULT_RATES, ...rates, crewDay: rates.crewDay || rcCrew(rates.hours || 10, rates.region, rates.overrides) }, lines = [], live = days.map(d => ({ ...d, scenes: d.scenes.filter(n => !cut.includes(n)) })).filter(d => d.scenes.length);
  const add = (dept, item, qty, rate) => lines.push({ dept, item, qty, rate, total: qty * rate });
  const n = live.length; for (const [role, rate] of Object.entries(r.crewDay)) add('Crew', role, n, rate);
  add('Equipment', 'Camera package', n, r.cameraPackageDay); add('Equipment', 'Lighting and grip', n, r.lightingGripDay);
  add('Location', 'Location fees', live.reduce((a, d) => a + d.locations.length, 0), r.locationDay);
  add('Catering', 'Crew meals', n * (Object.keys(r.crewDay).length + 6), r.cateringPerHead);
  live.forEach(d => add('Cast', `Day ${d.number} cast`, d.cast.length, r.castDay));
  const seen = new Set(); for (const d of live) for (const sn of d.scenes) for (const e of elementsByScene[sn] || []) {
    const k = e.category + ':' + e.name; if (seen.has(k)) continue; seen.add(k); add('Elements', `${e.category}: ${e.name}`, 1, r.element[e.category] ?? 0); }
  const subtotal = lines.reduce((a, l) => a + l.total, 0), contingency = Math.round(subtotal * r.contingency);
  return { lines, subtotal, contingency, total: subtotal + contingency, shootDays: n, placeholder: !rates.crewDay };
}
const whatIfCut = (days, els, nums, rates) => { const a = estimate(days, els, rates), b = estimate(days, els, rates, nums); return { saves: a.total - b.total, daysSaved: a.shootDays - b.shootDays, before: a.total, after: b.total }; };
module.exports = { estimate, whatIfCut, DEFAULT_RATES };
