// Deterministic rules-first parser for AD prep-phase notes (director, agency, storyboard, cast).
// Proposes schedule & breakdown adjustments for human review without mutating state.

function parseNotes(text) {
  const actions = [];
  const lines = String(text || '').split(/\r?\n|(?<=[.;])\s+/).map(s => s.trim()).filter(Boolean);

  for (const line of lines) {
    let m;
    // 1. Move scene to day: "move scene 4 to day 2", "put sc 2A on day 1"
    if ((m = line.match(/\b(?:move|put|shift|reschedule)\s+(?:scene|sc\.?)\s+([a-z0-9]+)\s+(?:to|on|into)\s+day\s+(\d+)\b/i))) {
      actions.push({ type: 'move_scene', scene: m[1].toUpperCase(), toDay: Number(m[2]), raw: line });
      continue;
    }
    // 2. Cut / omit scene: "cut scene 9", "omit sc 5"
    if ((m = line.match(/\b(?:cut|omit|drop|remove)\s+(?:scene|sc\.?)\s+([a-z0-9]+)\b/i))) {
      actions.push({ type: 'cut_scene', scene: m[1].toUpperCase(), raw: line });
      continue;
    }
    // 3. Cast unavailability: "Sarah is out 2026-12-10", "John unavailable 2026-12-11, 2026-12-12"
    if ((m = line.match(/^([a-z][a-z\s.'-]{1,25}?)\s+(?:is\s+)?(?:out|unavailable|off|booked)\s+(?:on\s+)?(\d{4}-\d{2}-\d{2}(?:\s*,\s*\d{4}-\d{2}-\d{2})*)/i))) {
      const dates = m[2].split(',').map(d => d.trim());
      actions.push({ type: 'cast_unavailable', cast: m[1].trim().toUpperCase(), dates, raw: line });
      continue;
    }
    // 4. Add element/gear/prop: "add rain tower to scene 7", "scene 3 needs steadicam"
    if ((m = line.match(/\badd\s+(.+?)\s+to\s+(?:scene|sc\.?)\s+([a-z0-9]+)\b/i))) {
      actions.push({ type: 'add_element', scene: m[2].toUpperCase(), name: m[1].trim(), raw: line });
      continue;
    }
    if ((m = line.match(/\b(?:scene|sc\.?)\s+([a-z0-9]+)\s+(?:needs|requires|adds?)\s+(.+)$/i))) {
      actions.push({ type: 'add_element', scene: m[1].toUpperCase(), name: m[2].trim(), raw: line });
      continue;
    }
    // 5. Day/Night change: "make scene 5 night", "change scene 2 to day"
    if ((m = line.match(/\b(?:make|change|set)\s+(?:scene|sc\.?)\s+([a-z0-9]+)\s+(?:to\s+)?(day|night)\b/i))) {
      actions.push({ type: 'set_tod', scene: m[1].toUpperCase(), tod: m[2].toUpperCase(), raw: line });
      continue;
    }
  }
  return actions;
}

function previewNoteChanges(actions, days, scenes) {
  const proposedDays = days.map(d => ({ ...d, scenes: [...d.scenes], cast: [...(d.cast || [])], locations: [...(d.locations || [])] }));
  const sceneMap = new Map(scenes.map(s => [String(s.number).toUpperCase(), s]));
  const diff = [];
  const warnings = [];
  const addedElements = [];

  for (const a of actions) {
    if (a.type === 'move_scene') {
      const fromDay = proposedDays.find(d => d.scenes.includes(a.scene));
      const toDay = proposedDays.find(d => d.number === a.toDay);
      if (!toDay) { warnings.push(`Target Day ${a.toDay} does not exist (for Scene ${a.scene}).`); continue; }
      if (!fromDay) { warnings.push(`Scene ${a.scene} is not currently scheduled.`); continue; }
      if (fromDay.number === toDay.number) continue;
      fromDay.scenes = fromDay.scenes.filter(s => s !== a.scene);
      toDay.scenes.push(a.scene);
      const sc = sceneMap.get(a.scene);
      if (sc) {
        fromDay.eighths = Math.max(0, (fromDay.eighths || 0) - (sc.eighths || 0));
        toDay.eighths = (toDay.eighths || 0) + (sc.eighths || 0);
        for (const c of (sc.characters || [])) if (!toDay.cast.includes(c)) toDay.cast.push(c);
      }
      diff.push(`Scene ${a.scene}: Day ${fromDay.number} -> Day ${toDay.number}`);
    } else if (a.type === 'cut_scene') {
      const fromDay = proposedDays.find(d => d.scenes.includes(a.scene));
      if (!fromDay) { warnings.push(`Scene ${a.scene} not found in schedule to cut.`); continue; }
      fromDay.scenes = fromDay.scenes.filter(s => s !== a.scene);
      const sc = sceneMap.get(a.scene);
      if (sc) fromDay.eighths = Math.max(0, (fromDay.eighths || 0) - (sc.eighths || 0));
      diff.push(`Scene ${a.scene}: Cut from Day ${fromDay.number}`);
    } else if (a.type === 'cast_unavailable') {
      for (const d of proposedDays) {
        if (a.dates.includes(d.date) && d.cast.includes(a.cast)) {
          warnings.push(`${a.cast} is scheduled on Day ${d.number} (${d.date}) but marked unavailable.`);
        }
      }
      diff.push(`Cast unavailability noted: ${a.cast} (${a.dates.join(', ')})`);
    } else if (a.type === 'add_element') {
      if (!sceneMap.has(a.scene)) { warnings.push(`Scene ${a.scene} not found for element "${a.name}".`); continue; }
      addedElements.push({ scene: a.scene, name: a.name });
      diff.push(`Scene ${a.scene}: Add element "${a.name}" (proposed)`);
    } else if (a.type === 'set_tod') {
      if (!sceneMap.has(a.scene)) { warnings.push(`Scene ${a.scene} not found.`); continue; }
      diff.push(`Scene ${a.scene}: Time of day -> ${a.tod}`);
    }
  }

  return { proposedDays, addedElements, diff, warnings, actions };
}

module.exports = { parseNotes, previewNoteChanges };
