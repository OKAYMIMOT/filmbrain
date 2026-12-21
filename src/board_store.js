/**
 * SQLite-backed store for storyboard panels (`board_panels` table) and
 * persistent LLM undo stack (`settings.llm_undo_stack`).
 */

function ensureBoardPanelsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS board_panels (
      idx INTEGER PRIMARY KEY,
      panel_json TEXT NOT NULL
    )
  `);
}

function loadBoardPanels(db) {
  ensureBoardPanelsTable(db);
  const rows = db.prepare('SELECT panel_json FROM board_panels ORDER BY idx ASC').all();
  if (rows.length > 0) {
    return rows.map((r) => JSON.parse(r.panel_json));
  }
  // One-time migration from legacy settings.loose_board_panels
  const legacy = db.prepare("SELECT value FROM settings WHERE key='loose_board_panels'").get()?.value;
  if (legacy) {
    try {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed) && parsed.length > 0) {
        saveBoardPanels(db, parsed);
        db.prepare("DELETE FROM settings WHERE key='loose_board_panels'").run();
        return parsed;
      }
    } catch {
      // Ignore malformed legacy payload
    }
  }
  return [];
}

function saveBoardPanels(db, panels) {
  ensureBoardPanelsTable(db);
  const ins = db.prepare('INSERT INTO board_panels(idx, panel_json) VALUES(?, ?)');
  db.transaction(() => {
    db.exec('DELETE FROM board_panels');
    (panels || []).forEach((p, idx) => {
      ins.run(idx, JSON.stringify(p));
    });
  })();
}

function loadUndoStack(db) {
  const raw = db.prepare("SELECT value FROM settings WHERE key='llm_undo_stack'").get()?.value;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function stripHeavyMediaFromSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const days = Array.isArray(snapshot.days)
    ? snapshot.days.map((d) => {
        if (!d || typeof d !== 'object') return d;
        const nextDay = { ...d };
        if (Array.isArray(d.events)) {
          nextDay.events = d.events.map((ev) => {
            if (!ev || typeof ev !== 'object') return ev;
            const nextEv = { ...ev };
            if (Array.isArray(ev.scenes)) {
              nextEv.scenes = ev.scenes.map((sc) => {
                if (!sc || typeof sc !== 'object') return sc;
                const nextSc = { ...sc };
                if (Array.isArray(sc.frames)) {
                  nextSc.frames = sc.frames.map((fr) => {
                    if (!fr || typeof fr !== 'object') return fr;
                    const { imageDataUrl, dataUrl, ...rest } = fr;
                    return rest;
                  });
                }
                return nextSc;
              });
            }
            return nextEv;
          });
        }
        return nextDay;
      })
    : [];
  return { ...snapshot, days };
}

function saveUndoStack(db, stack) {
  const trimmed = (stack || []).slice(-10).map(stripHeavyMediaFromSnapshot);
  while (trimmed.length > 0) {
    try {
      const json = JSON.stringify(trimmed);
      if (json.length <= 8_000_000) {
        db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('llm_undo_stack', ?)").run(json);
        return;
      }
      trimmed.shift();
    } catch {
      trimmed.shift();
    }
  }
  db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('llm_undo_stack', '[]')").run();
}

module.exports = {
  ensureBoardPanelsTable,
  loadBoardPanels,
  saveBoardPanels,
  loadUndoStack,
  saveUndoStack,
};
