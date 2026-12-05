// Proactive, deterministic Prep Radar for ADs & Producers.
// Scans schedule days, scenes, elements, and approved documents to surface risks ahead of time.

function analyzeRisks({ days = [], scenes = [], elements = [], docs = [] }) {
  const risks = [];
  const approvedKinds = new Set(docs.filter(d => d.status === 'approved').map(d => d.kind));
  const sceneMap = new Map(scenes.map(s => [String(s.number).toUpperCase(), s]));

  // 1. Turnaround risk: NIGHT day followed immediately by DAY day
  for (let i = 0; i < days.length - 1; i++) {
    const cur = days[i], nxt = days[i + 1];
    if (cur.type === 'NIGHT' && nxt.type === 'DAY') {
      const d1 = new Date(cur.date + 'T00:00:00Z'), d2 = new Date(nxt.date + 'T00:00:00Z');
      const diffDays = Math.round((d2 - d1) / 86400000);
      if (diffDays <= 1) {
        risks.push({
          level: 'high',
          area: 'Turnaround',
          message: `Day ${cur.number} (${cur.date}, NIGHT) is followed immediately by Day ${nxt.number} (${nxt.date}, DAY) — potential turnaround violation.`
        });
      }
    }
  }

  // 2. Exterior scenes without approved permit or insurance
  const hasExt = scenes.some(s => String(s.int_ext || '').toUpperCase().startsWith('EXT'));
  if (hasExt && !approvedKinds.has('permit')) {
    risks.push({ level: 'high', area: 'Permits', message: 'Exterior scenes exist, but no Permit document is approved yet.' });
  }
  if (days.length > 0 && !approvedKinds.has('insurance')) {
    risks.push({ level: 'medium', area: 'Insurance', message: 'Schedule is built, but no Certificate of Insurance (COI) is approved yet.' });
  }

  // 3. Heavy page-count days (> 8 eighths = > 1 page, or > 40 eighths = > 5 pages)
  for (const d of days) {
    if ((d.eighths || 0) > 40) {
      risks.push({
        level: 'medium',
        area: 'Schedule Load',
        message: `Day ${d.number} (${d.date}) has ${(d.eighths / 8).toFixed(1)} pages scheduled — consider splitting or adding a second unit.`
      });
    }
  }

  // 4. Scenes without any breakdown elements
  const scenesWithEls = new Set(elements.map(e => e.scene_id));
  const unparsed = scenes.filter(s => s.id != null && !scenesWithEls.has(s.id));
  if (unparsed.length > 0) {
    risks.push({
      level: 'low',
      area: 'Breakdown',
      message: `${unparsed.length} scene(s) have no breakdown elements yet — run "Break down scenes" in the Scenes tab.`
    });
  }

  // 5. High-risk elements (stunts, water, pyro, minors, animals)
  const hazardRe = /\b(stunt|pyro|fire|water|rain|child|minor|animal|drone|car|vehicle)\b/i;
  for (const e of elements) {
    if (e.status !== 'deleted' && hazardRe.test(`${e.category} ${e.name}`)) {
      const sc = scenes.find(s => s.id === e.scene_id);
      risks.push({
        level: 'medium',
        area: 'Safety / Compliance',
        message: `Scene ${sc ? sc.number : '?'}: "${e.name}" (${e.category}) may require special safety coordinator, permit, or rider.`
      });
    }
  }

  return risks;
}

module.exports = { analyzeRisks };
