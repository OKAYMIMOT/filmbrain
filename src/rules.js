// Free, offline classifier and breakdown. Runs first; AI is optional. Personal dictionary: {never:[words], always:[{word,category}]}
const { parseScript } = require('./script');
const { isStoryboard } = require('./production_input');
const K = { permit: /\b(film permit|permit no|permit number|filmla|permit)\b/gi, insurance: /\b(certificate of insurance|general liability|policy number|additional insured)\b/gi,
  contract: /\b(hereby|deal memo|location release|talent release|agreement|indemnif\w+)\b/gi, call_sheet: /\b(call sheet|crew call|general call|nearest hospital)\b/gi,
  schedule: /\b(shooting schedule|stripboard|day \d+ of \d+|company move)\b/gi, budget: /\b(top sheet|estimate|subtotal|fringes|grand total)\b/gi,
  agency_brief: /\b(creative brief|key message|target audience|deliverables|usage|tone and manner|call to action)\b/gi, storyboard: /\b(storyboard|frame \d+|board \d+|animatic)\b/gi,
  location_info: /\b(location|parking|scout|base camp|address)\b/gi, wardrobe: /\b(wardrobe|costume|fitting)\b/gi, props: /\b(prop list|props|hero prop)\b/gi, treatment: /\b(treatment|director'?s approach)\b/gi };
const STAGE = { script: 'development', agency_brief: 'development', treatment: 'development', budget: 'development', storyboard: 'pre-production', cast_list: 'pre-production', crew_list: 'pre-production', location_info: 'pre-production', permit: 'pre-production', insurance: 'pre-production', contract: 'pre-production', schedule: 'pre-production', wardrobe: 'pre-production', props: 'pre-production', call_sheet: 'production', other: 'unknown' };
function classify(name, text) {
  const done = (kind, confidence, reasoning) => ({ kind, confidence, reasoning, stage: STAGE[kind] || 'unknown', summary: '', source: 'rules' });
  if(isStoryboard(name,text)) return done('storyboard',0.96,'Found day headings and storyboard scene/shot identifiers.');
  const sc = parseScript(text || ''); if (sc.length >= 3) return done('script', 0.92, `Found ${sc.length} scene headings.`);
  const head = (text || '').split('\n')[0].toLowerCase();
  if (/,|\t/.test(head) && /(name)/.test(head) && /(phone|email|agent)/.test(head)) return /(character|actor|agent|cast)/.test(head) ? done('cast_list', 0.8, 'Table with names, contact info and actor/character columns.') : /(department|position|role)/.test(head) ? done('crew_list', 0.8, 'Table with names, contact info and department/position columns.') : done('other', 0.3, 'Contact table, unclear whether cast or crew.');
  let best = null; for (const [k, re] of Object.entries(K)) { const hits = new Set(((text || '').match(re) || []).map(x => x.toLowerCase())).size + (new RegExp(k.replace('_', '[ _-]?'), 'i').test(name) ? 2 : 0); if (hits && (!best || hits > best.hits)) best = { k, hits }; }
  if (sc.length >= 1 && (!best || best.hits < 2)) return done('script', 0.55, 'One or two scene headings found.');
  return best ? done(best.k, Math.min(0.85, 0.35 + 0.15 * best.hits), `${best.hits} matching keyword(s) or filename hint.`) : done('other', 0, 'No recognizable markers.');
}
const L = { vehicles: 'car truck van suv motorcycle bus taxi cab bicycle limo pickup', props: 'phone laptop coffee cup glass bottle knife gun pistol bag suitcase keys wallet camera watch tablet menu package', wardrobe: 'jacket coat dress suit hat uniform shoes boots sunglasses apron scarf',
  animals: 'dog cat horse bird snake', sfx: 'fire smoke rain explosion fog snow flames', stunts: 'fall jump crash fight chase tumbles', extras: 'crowd customers diners passersby pedestrians audience', makeup: 'blood scar wound bruise', sound: 'radio music siren', special_equipment: 'drone crane helicopter' };
function breakdown(scene, dict = {}) {
  const out = [], seen = new Set(), never = new Set((dict.never || []).map(x => x.toLowerCase())), lines = (scene.body || '').split('\n');
  const add = (category, name, note) => { const k = category + ':' + name.toLowerCase(); if (!seen.has(k) && !never.has(name.toLowerCase())) { seen.add(k); out.push({ category, name, note }); } };
  (scene.characters || []).forEach(c => add('cast', c, 'Speaking character'));
  const table = Object.entries(L).flatMap(([cat, w]) => w.split(' ').map(x => [x, cat])).concat((dict.always || []).map(a => [a.word.toLowerCase(), a.category]));
  for (const [w, cat] of table) { const re = new RegExp(`\\b${w}s?\\b`, 'i'); const ln = lines.find(l => re.test(l)); if (ln) add(cat, w, ln.trim().slice(0, 80)); }
  return out;
}
module.exports = { classify, breakdown };
