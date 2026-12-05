const MODEL = 'claude-sonnet-5-5';
async function claude(key, system, user, max = 2000) {
  if (!key) throw new Error('No API key set. Add it in Settings.');
  const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: max, system, messages: [{ role: 'user', content: user }] }) });
  if (!r.ok) throw new Error(`Claude API ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).content.filter(b => b.type === 'text').map(b => b.text).join('');
}
const json = t => JSON.parse(t.replace(/```json|```/g, '').trim());
const KINDS = ['script','storyboard','agency_brief','treatment','cast_list','crew_list','location_info','permit','insurance','contract','budget','schedule','call_sheet','wardrobe','props','reference_images','email','other'];
const STAGES = { script:'development', agency_brief:'development', treatment:'development', budget:'development', storyboard:'pre-production', cast_list:'pre-production', crew_list:'pre-production', location_info:'pre-production', permit:'pre-production', insurance:'pre-production', contract:'pre-production', schedule:'pre-production', wardrobe:'pre-production', props:'pre-production', reference_images:'development', call_sheet:'production', email:'unknown', other:'unknown' };
async function classify(key, name, text) {
  const out = await claude(key,
    `You triage documents for a commercial film production. Reply ONLY with JSON: {"kind":one of ${KINDS.join('|')},"confidence":0-1,"reasoning":"one sentence","summary":"two sentences","affects":["scenes","cast","locations","budget","schedule", ...]}. Be honest about low confidence.`,
    `Filename: ${name}\n\nContent (truncated):\n${text.slice(0, 6000)}`, 600);
  const r = json(out); if (!KINDS.includes(r.kind)) r.kind = 'other';
  r.stage = STAGES[r.kind]; return r;
}
async function breakdownScene(key, scene) {
  const out = await claude(key,
    `You are a 1st AD doing a script breakdown. Reply ONLY with JSON: {"elements":[{"category":one of cast|extras|props|wardrobe|vehicles|sfx|stunts|animals|set_dressing|makeup|sound|vfx|special_equipment|notes,"name":"...","note":"why, quoting no more than a few words"}]}. Include only what the scene text supports; do not invent.`,
    `${scene.heading}\n\n${scene.body}`.slice(0, 8000), 1200);
  return json(out).elements || [];
}
module.exports = { claude, classify, breakdownScene, STAGES };
