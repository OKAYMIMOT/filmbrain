const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fmt = (d, tz) => d ? d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: tz || 'UTC', hour12: false }) : 'n/a';
// day: {number,date,type,scenes,locations,cast,eighths}; info: {title,client,callMinutes,castOffset,tz,address,hospital}; sun from sunTimes
function callSheetHTML(day, scenes, info = {}, sun = null) {
  const call = info.callMinutes ?? (day.type === 'night' ? 17 * 60 : 7 * 60), off = info.castOffset ?? 60;
  const rows = scenes.filter(s => day.scenes.includes(s.number)).map(s => `<tr><td>${esc(s.number)}</td><td>${esc(s.heading)}</td><td>${esc(s.int_ext)}</td><td>${esc(s.tod)}</td><td>${s.eighths}/8</td><td>${esc(s.characters.join(', '))}</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><style>body{font:11pt/1.4 Helvetica,Arial,sans-serif;margin:28px;color:#111}h1{margin:0}table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}.draft{color:#a33;font-weight:bold}.g{display:grid;grid-template-columns:1fr 1fr;gap:12px}</style>
<h1>${esc(info.title || 'Untitled production')} - Call Sheet</h1><div>${esc(info.client || '')}</div><p class="draft">DRAFT: review all times, locations and safety details before distribution.</p>
<div class="g"><div><b>Day ${day.number}</b> / ${esc(day.date)} (${esc(day.type)} shoot)<br><b>General crew call:</b> ${hm(call)}<br><b>Sunrise / sunset:</b> ${fmt(sun?.sunrise, info.tz)} / ${fmt(sun?.sunset, info.tz)}</div>
<div><b>Location:</b> ${esc(day.locations.join(' then '))}<br>${esc(info.address || 'Address: TO CONFIRM')}<br><b>Nearest hospital:</b> ${esc(info.hospital || 'TO CONFIRM')}</div></div>
<table><tr><th>Sc</th><th>Heading</th><th>I/E</th><th>Time</th><th>Pgs</th><th>Cast</th></tr>${rows}</table>
<table><tr><th>Cast</th><th>Call</th></tr>${day.cast.map(c => `<tr><td>${esc(c)}</td><td>${hm(call + off)}</td></tr>`).join('') || '<tr><td colspan=2>None</td></tr>'}</table>
<p>Total: ${(day.eighths / 8).toFixed(1)} pages.</p>`;
}
module.exports = { callSheetHTML };
