const { estimate, whatIfCut } = require('../budget');
const { checklist } = require('../compliance');
const { diffScenes, revisionColor } = require('../revisions');
const { shotList } = require('../shotlist');
const { parseNotes, previewNoteChanges } = require('../notes');
const { analyzeRisks } = require('../risk');
const { estimateDayTiming } = require('../grading');
const { loadUndoStack, saveUndoStack } = require('../board_store');
const localLlm = require('../local_llm');

function registerReportsAndLlmHandlers({ ipcMain, app, wrap, getDb, db_ready, loadDays, loadScenes, elsByScene, proj }) {
  ipcMain.handle('budget', wrap((cut, crewScale = 1) => {
    const d = loadDays();
    if (!d.length) throw new Error('Build a schedule first.');
    const e = elsByScene(), p = { ...proj(), crewScale: Number(crewScale) || 1 };
    return { est: estimate(d, e, p), cut: cut?.length ? whatIfCut(d, e, cut, p) : null };
  }));

  ipcMain.handle('compliance', wrap(() => checklist(loadScenes(), getDb().prepare('SELECT * FROM elements').all(), loadDays())));

  ipcMain.handle('shotlist', wrap(() => {
    const els = getDb().prepare('SELECT * FROM elements').all();
    return loadScenes().flatMap(s => shotList(s, els));
  }));

  ipcMain.handle('revdiff', wrap((oldId, newId) => {
    const db = getDb();
    const q = db.prepare('SELECT * FROM scenes WHERE doc_id=?');
    const n = db.prepare("SELECT COUNT(*) c FROM documents WHERE kind='script' AND status='approved'").get().c;
    return { ...diffScenes(q.all(oldId), q.all(newId), loadDays()), color: revisionColor(n - 1) };
  }));

  ipcMain.handle('setProject', wrap(p => {
    const s = getDb().prepare('INSERT OR REPLACE INTO settings VALUES(?,?)');
    for (const k of ['hours', 'region', 'overrides']) if (p[k] != null) s.run(k, JSON.stringify(p[k]));
    return true;
  }));

  ipcMain.handle('ratecard', wrap(() => {
    const rc = require('../ratecard'), p = proj(), c = rc.crewDay(p.hours, p.region, p.overrides);
    return { project: p, regions: rc.REGION_LIST, missing: rc.NOT_RESEARCHED, rows: rc.rows(p.region).map(e => ({ ...e, day: c[e.role] })) };
  }));

  ipcMain.handle('risks', wrap(() => {
    const db = getDb();
    return analyzeRisks({
      days: loadDays(),
      scenes: loadScenes(),
      elements: db.prepare('SELECT * FROM elements').all(),
      docs: db.prepare('SELECT id,kind,status FROM documents').all(),
    });
  }));

  ipcMain.handle('previewNotes', wrap(text => {
    const days = loadDays();
    if (!days.length) throw new Error('Build a schedule first before applying notes.');
    return previewNoteChanges(parseNotes(text), days, loadScenes());
  }));

  ipcMain.handle('applyNotes', wrap(({ proposedDays, addedElements }) => {
    db_ready();
    const db = getDb();
    db.exec('DELETE FROM shoot_days');
    const ins = db.prepare('INSERT INTO shoot_days(number,date,json) VALUES(?,?,?)');
    db.transaction(() => proposedDays.forEach(d => ins.run(d.number, d.date, JSON.stringify(d))))();
    if (addedElements?.length) {
      const scRows = db.prepare("SELECT id, number FROM scenes WHERE doc_id IN (SELECT id FROM documents WHERE kind='script' AND status='approved')").all();
      const scId = new Map(scRows.map(r => [String(r.number).toUpperCase(), r.id]));
      const insEl = db.prepare("INSERT INTO elements(scene_id,category,name,note,status) VALUES(?,'props',?,'From AD prep notes','proposed')");
      db.transaction(() => addedElements.forEach(e => { const sid = scId.get(String(e.scene).toUpperCase()); if (sid) insEl.run(sid, e.name); }))();
    }
    db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('applyNotes', `${proposedDays.length} days updated`);
    return true;
  }));

  ipcMain.handle('llmStatus', wrap(() => localLlm.getModelStatus(app.getPath('userData'))));

  ipcMain.handle('llmDownload', wrap(async event => {
    const modelPath = await localLlm.downloadDefaultModel(app.getPath('userData'), progress => {
      try { event.sender.send('llmDownloadProgress', progress); } catch {}
    });
    return { installed: true, modelPath };
  }));

  ipcMain.handle('llmEditSchedule', wrap(async ({ instruction, info } = {}) => {
    db_ready();
    const db = getDb();
    const days = loadDays();
    if (!days.length) throw new Error('Build a schedule first before giving AI directions.');
    const trimmed = String(instruction || '').trim();
    if (!trimmed) throw new Error('Enter an instruction first.');
    const llmUndoStack = loadUndoStack(db);
    if (/^(?:undo|change\s+it\s+back|revert(?:\s+it)?|go\s+back)$/i.test(trimmed)) {
      if (!llmUndoStack.length) {
        return { summary: 'Nothing to undo yet.', applied: [], days, info: info || {} };
      }
      const prev = llmUndoStack.pop();
      saveUndoStack(db, llmUndoStack);
      // Re-hydrate stripped frame images from current days so undo preserves storyboard artwork
      const imgByFrameId = new Map();
      for (const curDay of days) {
        for (const ev of curDay.events || []) {
          for (const sc of ev.scenes || []) {
            for (const fr of sc.frames || []) {
              const fid = String(fr?.id || '').trim().toUpperCase();
              const img = fr?.imageDataUrl || fr?.dataUrl;
              if (fid && img && !imgByFrameId.has(fid)) imgByFrameId.set(fid, img);
            }
          }
        }
      }
      for (const pDay of prev.days || []) {
        for (const ev of pDay.events || []) {
          for (const sc of ev.scenes || []) {
            for (const fr of sc.frames || []) {
              const fid = String(fr?.id || '').trim().toUpperCase();
              if (fid && !fr.imageDataUrl && imgByFrameId.has(fid)) {
                fr.imageDataUrl = imgByFrameId.get(fid);
              }
            }
          }
        }
      }
      db.exec('DELETE FROM shoot_days');
      const ins = db.prepare('INSERT INTO shoot_days(number,date,json) VALUES(?,?,?)');
      db.transaction(() => prev.days.forEach(d => ins.run(d.number, d.date || '', JSON.stringify(d))))();
      db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('llmUndo', 'Reverted last schedule change');
      return { summary: 'Reverted the last schedule change.', applied: ['Reverted last change'], days: prev.days, info: prev.info };
    }
    const snapshot = { days: JSON.parse(JSON.stringify(days)), info: { ...(info || {}) } };
    const { summary, actions } = await localLlm.interpretScheduleInstruction(
      app.getPath('userData'),
      instruction,
      days,
      info || {}
    );
    const prevByDay = new Map(days.map(d => [d.number, (d.scenes || []).map(s => typeof s === 'object' && s ? String(s.number ?? s.scene ?? '') : String(s ?? ''))]));
    const edited = localLlm.applyScheduleEdits(days, info || {}, actions);
    const { recalculateDayEvents } = require('../production_scheduler');
    const els = elsByScene();
    const scMap = new Map(loadScenes().map(s => [String(s.number), s]));
    edited.days.forEach(d => {
      const sceneNums = (d.scenes || []).map(s => typeof s === 'object' && s ? String(s.number ?? s.scene ?? '') : String(s ?? '')).filter(Boolean);
      const sceneObjs = sceneNums.map(n => scMap.get(n) || { number: n }).filter(Boolean);
      if (sceneObjs.length) {
        d.locations = [...new Set(sceneObjs.map(s => String(s.location || '').trim()).filter(Boolean))];
      }
      const prevOrder = prevByDay.get(d.number);
      const sameOrder = prevOrder && prevOrder.length === sceneNums.length && sceneNums.every((n, i) => prevOrder[i] === n);
      if (!(sameOrder && d.timing) && sceneObjs.length) {
        d.timing = estimateDayTiming(sceneObjs, els);
      }
      if ((!sameOrder || d.lunchAfterLocation || d.manualOrder) && Array.isArray(d.events) && d.events.length && sceneNums.length) {
        const richByNum = new Map();
        for (const ev of d.events) {
          for (const s of (ev.scenes || [])) {
            const k = String(s?.number ?? s?.scene ?? '');
            if (k && !richByNum.has(k)) richByNum.set(k, s);
          }
        }
        d.events = recalculateDayEvents(d, sceneObjs, richByNum, { preserveOrder: !!d.manualOrder });
      }
    });
    if (edited.applied && edited.applied.length) {
      llmUndoStack.push(snapshot);
      if (llmUndoStack.length > 20) llmUndoStack.shift();
      saveUndoStack(db, llmUndoStack);
    }
    db.exec('DELETE FROM shoot_days');
    const ins = db.prepare('INSERT INTO shoot_days(number,date,json) VALUES(?,?,?)');
    db.transaction(() => edited.days.forEach(d => ins.run(d.number, d.date || '', JSON.stringify(d))))();
    db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('llmEdit', summary);
    return { summary, applied: edited.applied, days: edited.days, info: edited.info };
  }));
}

module.exports = { registerReportsAndLlmHandlers };
