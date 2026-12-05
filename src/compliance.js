// Keyword rules that raise a checklist of paperwork and safety items. A prompt for humans, not legal advice.
const RULES = [
  { id: 'stunt', re: /\b(stunt|fall|fight|crash|jump|explosion)\b/i, cats: ['stunts'], items: ['Stunt coordinator hired', 'Written stunt plan and safety meeting', 'Insurance rider for stunt work'] },
  { id: 'weapon', re: /\b(gun|pistol|rifle|knife|sword|weapon|firearm)\b/i, items: ['Licensed armorer on set', 'Weapons safety briefing', 'Local notification or permit for prop weapons'] },
  { id: 'animal', re: /\b(dog|cat|horse|animal|bird|snake)\b/i, cats: ['animals'], items: ['Animal wrangler booked', 'Animal welfare compliance check'] },
  { id: 'vehicle', re: /\b(car|truck|vehicle|motorcycle|bus)\b/i, cats: ['vehicles'], items: ['Picture vehicle insurance', 'Driving and parking permits', 'Driver call times'] },
  { id: 'fire', re: /\b(fire|smoke|flame|pyro|burn)\b/i, cats: ['sfx'], items: ['Fire marshal or safety officer', 'SFX operator licensed', 'Fire permit'] },
  { id: 'water', re: /\b(boat|ocean|pool|river|swim|water)\b/i, items: ['Water safety plan and safety diver or lifeguard'] },
  { id: 'drone', re: /\b(drone|aerial|helicopter)\b/i, items: ['Licensed drone pilot and aviation authorization', 'Aerial insurance'] },
  { id: 'minor', re: /\b(child|kid|baby|teen|minor)\b/i, items: ['Minor work permits', 'Studio teacher or guardian on set', 'Reduced working hours schedule'] }];
function checklist(scenes, elements = [], days = []) {
  const out = [];
  for (const r of RULES) { const hit = scenes.filter(s => r.re.test(s.body || '') || elements.some(e => e.scene_id === s.id && ((r.cats || []).includes(e.category) || r.re.test(e.name))));
    if (hit.length) r.items.forEach(item => out.push({ rule: r.id, item, scenes: hit.map(s => s.number), status: 'open' })); }
  const ext = scenes.filter(s => /^EXT/.test(s.int_ext)); if (ext.length) ['Location permits for exterior scenes', 'Neighbor/business notification'].forEach(item => out.push({ rule: 'exterior', item, scenes: ext.map(s => s.number), status: 'open' }));
  const night = ext.filter(s => /NIGHT/i.test(s.tod)); if (night.length) out.push({ rule: 'night', item: 'Noise and lighting notices for night exteriors', scenes: night.map(s => s.number), status: 'open' });
  const m = days.filter(d => d.locations.length > 1); if (m.length) out.push({ rule: 'move', item: 'Company move plan and transport', scenes: [], status: 'open' });
  ['Certificate of insurance for each location', 'Signed location releases', 'Cast and crew deal memos', 'Risk assessment signed off by producer'].forEach(item => out.push({ rule: 'baseline', item, scenes: [], status: 'open' }));
  return out.map(x => ({ ...x, requiresApproval: true }));
}
module.exports = { checklist };
