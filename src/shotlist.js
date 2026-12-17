// Starter coverage only. The DP refines it. Rule: master, singles, OTS for two-handers, inserts for props.
const { normalizeShotOrder } = require('./shot_order');
function shotList(scene, elements = [], options = {}) {
  const shots = [], chars = scene.characters || []; let i = 0; const add = (type, subject, note) => shots.push({ id: `${scene.number}${String.fromCharCode(65 + i++)}`, scene: scene.number, type, subject, note });
  add('Master / wide', 'Establish ' + (scene.location || 'location'), /NIGHT/i.test(scene.tod) ? 'Plan night lighting motivation' : 'Check sun position for the scheduled time');
  chars.slice(0, 4).forEach(c => add('Medium single', c, 'Coverage of dialogue and reactions'));
  if (chars.length >= 2) add('Over-the-shoulder pair', `${chars[0]} / ${chars[1]}`, 'Both directions');
  elements.filter(e => e.scene_id === scene.id && e.category === 'props').slice(0, 3).forEach(e => add('Insert', e.name, 'Prop hero shot'));
  if (normalizeShotOrder(options.shotOrder) === 'tight-to-wide') shots.reverse();
  return shots;
}
module.exports = { shotList };
