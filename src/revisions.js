const COLORS = ['White', 'Blue', 'Pink', 'Yellow', 'Green', 'Goldenrod', 'Buff', 'Salmon', 'Cherry'];
const revisionColor = n => COLORS[n % COLORS.length] + (n >= COLORS.length ? ` (${Math.floor(n / COLORS.length) + 1})` : '');
const norm = t => (t || '').split('\n').map(l => l.trim()).filter(Boolean);
function diffScenes(oldS, newS, days = []) {
  const o = new Map(oldS.map(s => [s.number, s])), n = new Map(newS.map(s => [s.number, s])), out = { added: [], removed: [], changed: [], affectedDays: [] };
  for (const [k, s] of n) { if (!o.has(k)) { out.added.push(k); continue; }
    const a = norm(o.get(k).body), b = norm(s.body), A = new Set(a), B = new Set(b);
    const del = a.filter(l => !B.has(l)).length, ins = b.filter(l => !A.has(l)).length, head = o.get(k).heading !== s.heading;
    if (del || ins || head) out.changed.push({ number: k, linesRemoved: del, linesAdded: ins, headingChanged: head }); }
  for (const k of o.keys()) if (!n.has(k)) out.removed.push(k);
  const touched = new Set([...out.removed, ...out.changed.map(c => c.number)]);
  out.affectedDays = days.filter(d => d.scenes.some(s => touched.has(s))).map(d => d.number); return out;
}
module.exports = { diffScenes, revisionColor };
