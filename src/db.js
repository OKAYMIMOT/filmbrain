const fs = require('fs');
const initSqlJs = require('sql.js');

function wrapSqlJs(rawDb, file) {
  let transactionDepth = 0;
  let dirty = false;
  let saveTimer = null;
  let writing = false;
  const writeSyncNow = () => {
    if (file && file !== ':memory:') {
      dirty = false;
      fs.writeFileSync(file, Buffer.from(rawDb.export()));
    }
  };
  const flushAsync = () => {
    saveTimer = null;
    if (!dirty || writing || !file || file === ':memory:') return;
    dirty = false;
    writing = true;
    const buf = Buffer.from(rawDb.export());
    fs.promises.writeFile(file, buf)
      .catch(() => {})
      .finally(() => {
        writing = false;
        if (dirty && !saveTimer) saveTimer = setTimeout(flushAsync, 250);
      });
  };
  const save = () => {
    if (transactionDepth === 0 && file && file !== ':memory:') {
      dirty = true;
      if (!saveTimer) saveTimer = setTimeout(flushAsync, 250);
    }
  };
  return {
    pragma(p) {
      try { rawDb.run(`PRAGMA ${p};`); } catch {}
    },
    exec(sql) {
      rawDb.exec(sql);
      save();
    },
    transaction(fn) {
      return (...args) => {
        rawDb.run('BEGIN');
        transactionDepth++;
        try {
          const res = fn(...args);
          rawDb.run('COMMIT');
          transactionDepth--;
          save();
          return res;
        } catch (e) {
          rawDb.run('ROLLBACK');
          transactionDepth--;
          throw e;
        }
      };
    },
    prepare(sql) {
      return {
        get(...params) {
          const stmt = rawDb.prepare(sql);
          if (params.length) stmt.bind(params);
          const row = stmt.step() ? stmt.getAsObject() : undefined;
          stmt.free();
          return row;
        },
        all(...params) {
          const stmt = rawDb.prepare(sql);
          if (params.length) stmt.bind(params);
          const rows = [];
          while (stmt.step()) rows.push(stmt.getAsObject());
          stmt.free();
          return rows;
        },
        run(...params) {
          rawDb.run(sql, params);
          const changes = rawDb.getRowsModified();
          const idRow = rawDb.exec('SELECT last_insert_rowid() AS id');
          const lastInsertRowid = idRow.length ? idRow[0].values[0][0] : 0;
          save();
          return { changes, lastInsertRowid };
        }
      };
    },
    close() {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (dirty) writeSyncNow();
      rawDb.close();
    }
  };
}

module.exports = async function open(file) {
  const SQL = await initSqlJs();
  const data = file && file !== ':memory:' && fs.existsSync(file) ? fs.readFileSync(file) : null;
  const rawDb = data ? new SQL.Database(data) : new SQL.Database();
  const db = wrapSqlJs(rawDb, file);
  db.pragma('foreign_keys = ON');
  db.exec(`
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS documents(
    id INTEGER PRIMARY KEY, name TEXT, path TEXT, hash TEXT UNIQUE, text TEXT,
    kind TEXT, stage TEXT, confidence REAL, reasoning TEXT, summary TEXT,
    status TEXT DEFAULT 'pending', created TEXT DEFAULT CURRENT_TIMESTAMP,
    schedule_json TEXT);
  CREATE TABLE IF NOT EXISTS scenes(
    id INTEGER PRIMARY KEY, doc_id INTEGER REFERENCES documents(id), number TEXT, heading TEXT,
    int_ext TEXT, location TEXT, tod TEXT, body TEXT, characters TEXT, eighths INTEGER,
    version INTEGER DEFAULT 1, day_hint INTEGER, frames TEXT, requirements TEXT, UNIQUE(doc_id, number));
  CREATE TABLE IF NOT EXISTS elements(
    id INTEGER PRIMARY KEY, scene_id INTEGER REFERENCES scenes(id) ON DELETE CASCADE,
    category TEXT, name TEXT, note TEXT, status TEXT DEFAULT 'proposed', source_doc INTEGER);
  CREATE TABLE IF NOT EXISTS history(
    id INTEGER PRIMARY KEY, at TEXT DEFAULT CURRENT_TIMESTAMP, action TEXT, detail TEXT);`);
  if (!db.prepare('PRAGMA table_info(documents)').all().some(column => column.name === 'schedule_json')) {
    db.exec('ALTER TABLE documents ADD COLUMN schedule_json TEXT');
  }
  return db;
};
