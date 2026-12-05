// Deterministic first-pass scheduler: groups by location and day/night, packs to a page cap,
// respects cast unavailability and weekends, and reports every compromise as a warning.
const NIGHT = /NIGHT/, iso = d => d.toISOString().slice(0, 10);
const dayType = s => NIGHT.test((s.tod || '').toUpperCase()) ? 'night' : 'day';
function schedule(scenes, o = {}) {
  const cap = o.maxEighthsPerDay || 64, unavail = o.unavailable || {}, skipWeekends = o.skipWeekends !== false;
  const days = [], warnings = [];
  for (const type of ['day', 'night']) {            // all night days last: guarantees turnaround after a night shoot
    const groups = new Map();
    for (const s of scenes.filter(x => dayType(x) === type)) { const k = (s.location || 'UNKNOWN').toUpperCase(); (groups.get(k) || groups.set(k, []).get(k)).push(s); }
    let open = null;
    for (const [loc, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
      for (const s of list.sort((a, b) => parseFloat(a.number) - parseFloat(b.number))) {
        if (s.eighths > cap) warnings.push(`Scene ${s.number} is ${s.eighths}/8 pages, over the daily cap of ${cap}/8. It gets its own day.`);
        const sameLoc = open && open.locations.has(loc), fits = open && open.eighths + s.eighths <= cap && (sameLoc || open.locations.size < 2);
        if (!fits) { open = { type, scenes: [], eighths: 0, locations: new Set() }; days.push(open); }
        open.scenes.push(s.number); open.eighths += s.eighths; open.locations.add(loc);
        s.characters.forEach(c => (open.cast ||= new Set()).add(c));
      }
    }
  }
  let d = new Date((o.startDate || iso(new Date())) + 'T00:00:00Z');
  const ok = (date, cast) => !(skipWeekends && [0, 6].includes(date.getUTCDay())) && ![...cast].some(c => (unavail[c] || []).includes(iso(date)));
  days.forEach((day, i) => {
    day.cast = [...(day.cast || [])]; day.locations = [...day.locations];
    let tries = 0; while (!ok(d, day.cast) && tries++ < 90) d = new Date(d.getTime() + 864e5);
    if (tries >= 90) warnings.push(`Day ${i + 1}: no date found where all cast are available.`);
    day.number = i + 1; day.date = iso(d); d = new Date(d.getTime() + 864e5);
    if (day.locations.length > 1) warnings.push(`Day ${i + 1} has a company move (${day.locations.join(' to ')}).`);
    const blocked = day.cast.filter(c => (unavail[c] || []).includes(day.date)); if (blocked.length) warnings.push(`Day ${i + 1}: ${blocked.join(', ')} unavailable on ${day.date}.`);
  });
  return { days, warnings };
}
module.exports = { schedule };
