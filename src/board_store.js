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

function saveUndoStack(db, stack) {
  db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES('llm_undo_stack', ?)").run(
    JSON.stringify((stack || []).slice(-20))
  );
}

module.exports = {
  ensureBoardPanelsTable,
  loadBoardPanels,
  saveBoardPanels,
  loadUndoStack,
  saveUndoStack,
};
