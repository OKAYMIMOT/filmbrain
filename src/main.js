const { app, BrowserWindow, ipcMain, safeStorage, shell, dialog, nativeImage } = require('electron'); const path = require('path'), fs = require('fs');
const open = require('./db'), ai = require('./ai'), rules = require('./rules'), { ingest, figmaStoryboardUrl, refreshHtmlDocument } = require('./ingest'), { parseScript } = require('./script');
const google = require('./google');
const { parseStoryboard, isStoryboard, namedImageShot, attachWorkbookImages } = require('./production_input');
const { scenesFromSchedule, buildDaysFromSchedule } = require('./schedule_import');
const { loadBoardPanels, saveBoardPanels, loadUndoStack, saveUndoStack } = require('./board_store');
const hybrid = { classify: async (k, n, t) => { const r = rules.classify(n, t); if (!k || r.confidence >= 0.8) return r; try { return await ai.classify(k, n, t); } catch { return r; } } };
let db; const key = () => {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const v = db.prepare("SELECT value FROM settings WHERE key='api_key'").get()?.value;
  if (!v) return undefined;
  if (v.startsWith('enc:') && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
  return v;
};
const geminiKey = () => {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try {
    const envPath = path.join(__dirname, '..', '.env.local');
    if (fs.existsSync(envPath)) {
      const m = fs.readFileSync(envPath, 'utf8').match(/^\s*GEMINI_API_KEY\s*=\s*(.+)\s*$/m);
      if (m && m[1]) return m[1].trim().replace(/^['"]|['"]$/g, '');
    }
  } catch {}
  const v = db.prepare("SELECT value FROM settings WHERE key='gemini_api_key'").get()?.value;
  if (!v) return undefined;
  if (v.startsWith('enc:') && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
  return v;
};
const googleMapsKey = () => {
  if (process.env.GOOGLE_MAPS_API_KEY) return process.env.GOOGLE_MAPS_API_KEY;
  try {
    const envPath = path.join(__dirname, '..', '.env.local');
    if (fs.existsSync(envPath)) {
      const m = fs.readFileSync(envPath, 'utf8').match(/^\s*GOOGLE_MAPS_API_KEY\s*=\s*(.+)\s*$/m);
      if (m && m[1]) return m[1].trim().replace(/^['"]|['"]$/g, '');
    }
  } catch {}
  const v = db.prepare("SELECT value FROM settings WHERE key='google_maps_api_key'").get()?.value;
  if (!v) return undefined;
  if (v.startsWith('enc:') && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
  return v;
};
const STAGES = ['development', 'pre-production', 'production', 'wrap'];
const REQUIRED = { development: ['script', 'agency_brief'], 'pre-production': ['storyboard', 'cast_list', 'location_info', 'permit', 'insurance', 'schedule'], production: ['call_sheet'], wrap: [] };

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  db = await open(path.join(app.getPath('userData'), 'project.db'));
  for (const sql of ['ALTER TABLE scenes ADD COLUMN day_hint INTEGER','ALTER TABLE scenes ADD COLUMN frames TEXT','ALTER TABLE scenes ADD COLUMN requirements TEXT']) { try { db.exec(sql); } catch {} }
  const win = new BrowserWindow({ width: 1280, height: 820, show:false, backgroundColor:'#f6f7f9', webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  win.once('ready-to-show',()=>win.show());
  await win.loadFile(path.join(__dirname, '../renderer/index.html'));
  win.webContents.on('console-message',(_event,level,message,source,line)=> {
    if(level>=2) console.error(`[renderer] ${message} (${source}:${line})`);
  });
});
const wrap = fn => async (_e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: e.message }; } };
ipcMain.handle('setKey', wrap(k => {
  const val = k && safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(k).toString('base64') : k;
  return db.prepare("INSERT OR REPLACE INTO settings VALUES('api_key',?)").run(val) && true;
}));
ipcMain.handle('setGeminiKey', wrap(k => {
  const cleaned = String(k || '').trim();
  if (!cleaned) {
    db.prepare("DELETE FROM settings WHERE key='gemini_api_key'").run();
    return { configured: !!process.env.GEMINI_API_KEY };
  }
  const val = safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(cleaned).toString('base64') : cleaned;
  db.prepare("INSERT OR REPLACE INTO settings VALUES('gemini_api_key',?)").run(val);
  return { configured: true };
}));
ipcMain.handle('geminiKeyStatus', wrap(() => ({ configured: !!geminiKey() })));
ipcMain.handle('setGoogleMapsKey', wrap(k => {
  const cleaned = String(k || '').trim();
  if (!cleaned) {
    db.prepare("DELETE FROM settings WHERE key='google_maps_api_key'").run();
    return { configured: !!process.env.GOOGLE_MAPS_API_KEY };
  }
  const val = safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(cleaned).toString('base64') : cleaned;
  db.prepare("INSERT OR REPLACE INTO settings VALUES('google_maps_api_key',?)").run(val);
  return { configured: true };
}));
ipcMain.handle('googleMapsKeyStatus', wrap(() => ({ configured: !!googleMapsKey() })));
ipcMain.handle('getShotOrder', wrap(() => {
  const { normalizeShotOrder } = require('./shot_order');
  return { shotOrder: normalizeShotOrder(setting('shot_order', 'wide-to-tight')) };
}));
async function classifyUnlabeledFramesInDays(days) {
  const apiKey = geminiKey();
  if (!apiKey || !Array.isArray(days) || !days.length) return false;
  const { classifyShotSize } = require('./shot_order');
  const { classifyFrameShotSizesWithGemini } = require('./vision_matcher');
  const targets = [];
  for (const d of days) {
    for (const ev of d.events || []) {
      if (ev.kind !== 'SHOOT') continue;
      for (const sc of ev.scenes || []) {
        for (const fr of sc.frames || []) {
          if (!fr || !fr.imageDataUrl) continue;
          if (typeof fr.shotSizeRank === 'number' || fr.shotType) continue;
          const textInfo = classifyShotSize([fr.frame, fr.description, fr.caption].filter(Boolean).join(' '));
          if (textInfo) {
            fr.shotSizeRank = textInfo.rank;
            fr.shotSize = textInfo.label;
            continue;
          }
          targets.push(fr);
        }
      }
    }
  }
  if (!targets.length) return false;
  const classified = await classifyFrameShotSizesWithGemini(targets, { apiKey });
  let updated = false;
  for (const [idx, info] of classified.entries()) {
    const fr = targets[idx];
    if (fr && info) {
      fr.shotType = info.shotType;
      fr.shotSize = info.label;
      fr.shotSizeRank = info.rank;
      updated = true;
    }
  }
  return updated;
}

ipcMain.handle('setShotOrder', wrap(async order => {
  const { normalizeShotOrder, applyShotOrderToScenes } = require('./shot_order');
  const shotOrder = normalizeShotOrder(order);
  db.prepare("INSERT OR REPLACE INTO settings VALUES('shot_order',?)").run(JSON.stringify(shotOrder));
  const days = loadDays();
  if (days.length) {
    await classifyUnlabeledFramesInDays(days).catch(() => {});
    const upd = db.prepare('UPDATE shoot_days SET json=? WHERE number=?');
    db.transaction(() => {
      for (const d of days) {
        d.shotOrder = shotOrder;
        const orderedSceneNums = [];
        for (const ev of d.events || []) {
          if (ev.kind === 'SHOOT' && Array.isArray(ev.scenes)) {
            ev.scenes = applyShotOrderToScenes(ev.scenes, shotOrder);
            ev.sceneNumbers = ev.scenes.map(s => s.number);
            orderedSceneNums.push(...ev.sceneNumbers);
          }
        }
        if (orderedSceneNums.length) d.scenes = orderedSceneNums;
        upd.run(JSON.stringify(d), d.number);
      }
    })();
  }
  return { shotOrder, days };
}));
// Desktop OAuth clients are public identifiers; never put a client secret in this app.
const googleClientId = () => process.env.FILMBRAIN_GOOGLE_CLIENT_ID || '820418244904-40ppqip1tdkhcsvfh2t4rh820dljkv0t.apps.googleusercontent.com';
const googleClientSecret = () => process.env.FILMBRAIN_GOOGLE_CLIENT_SECRET || setting('google_client_secret', '');
const saveGoogleAuth = auth => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure token storage is unavailable on this device.');
  db.prepare("INSERT OR REPLACE INTO settings VALUES('google_auth',?)").run('enc:' + safeStorage.encryptString(JSON.stringify(auth)).toString('base64'));
};
const readGoogleAuth = () => {
  const v = db.prepare("SELECT value FROM settings WHERE key='google_auth'").get()?.value;
  if (!v) return null;
  if (!v.startsWith('enc:') || !safeStorage.isEncryptionAvailable()) throw new Error('Saved Google sign-in cannot be securely read on this device. Reconnect Google Sheets.');
  return JSON.parse(safeStorage.decryptString(Buffer.from(v.slice(4),'base64')));
};
ipcMain.handle('googleStatus', wrap(() => ({ connected:!!readGoogleAuth(), configured:!!googleClientId() })));
ipcMain.handle('googleConnect', wrap(async () => {
  const auth = await google.connect(googleClientId(), url => shell.openExternal(url), googleClientSecret());
  if (!auth.refresh_token) throw new Error('Google did not return an offline refresh token. Disconnect FilmBrain in your Google Account settings, then connect again.');
  saveGoogleAuth({ ...auth, expires_at:Date.now() + auth.expires_in * 1000 });
  return { connected:true };
}));
ipcMain.handle('googleDisconnect', wrap(async () => {
  const auth = readGoogleAuth();
  if (auth?.refresh_token) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(auth.refresh_token)}`, {method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'}}).catch(()=>{});
  db.prepare("DELETE FROM settings WHERE key='google_auth'").run(); db.prepare("DELETE FROM settings WHERE key='google_sheet_id'").run(); return true;
}));
ipcMain.handle('googleWriteSchedule', wrap(async ({days,info}={}) => {
  const fullDays = loadDays();
  const targetDays = fullDays.length ? fullDays : days;
  if(!Array.isArray(targetDays) || !targetDays.length)throw new Error('Build a schedule before saving it to Google Sheets.');
  const auth = readGoogleAuth(); if (!auth) throw new Error('Connect Google Sheets first.');
  const currentId = db.prepare("SELECT value FROM settings WHERE key='google_sheet_id'").get()?.value;
  const result = await google.writeSchedule(auth, googleClientId(), currentId, targetDays, info||{}, googleClientSecret());
  saveGoogleAuth(result.auth);
  db.prepare("INSERT OR REPLACE INTO settings VALUES('google_sheet_id',?)").run(result.spreadsheetId);
  await shell.openExternal(result.url); return { url:result.url };
}));
ipcMain.handle('ingest', wrap(async files => { const out = []; for (const f of files) { try { out.push({ file: f, ...await ingest(db, key(), f, hybrid) }); } catch (e) { out.push({ file: f, error: e.message }); } } return out; }));
ipcMain.handle('docs', wrap(() => db.prepare('SELECT id,name,kind,stage,confidence,reasoning,summary,status,created FROM documents ORDER BY id DESC').all()));
ipcMain.handle('clearDocs', wrap(() => { db.exec("DELETE FROM elements; DELETE FROM scenes; DELETE FROM documents; DELETE FROM shoot_days; DELETE FROM settings WHERE key='loose_board_panels';"); return true; }));
ipcMain.handle('getBoardPanels', wrap(() => {
  const loose = loadBoardPanels(db);
  const { compareScriptOrder } = require('./clip_matcher');
  const frameMap = new Map();
  const scenePanels = [];
  const sceneRows = db.prepare('SELECT id, number, location, heading, tod, frames FROM scenes ORDER BY CAST(number AS INTEGER), id').all();
  for (const s of sceneRows) {
    let frs = [];
    try { frs = JSON.parse(s.frames || '[]'); } catch {}
    if (frs.length) {
      for (const f of frs) {
        const fid = String(f.id || '').trim();
        if (fid && !frameMap.has(fid.toUpperCase())) {
          frameMap.set(fid.toUpperCase(), { id: s.id, number: fid, sceneNumber: String(s.number), heading: s.heading || '', location: f.description || s.location || s.heading || '' });
        }
        if (f.imageDataUrl) {
          scenePanels.push({
            sceneId: s.id,
            sceneNumber: String(s.number),
            sceneHeading: s.heading || '',
            sceneLocation: s.location || '',
            shotId: fid,
            matchedId: fid,
            caption: f.description || '',
            dataUrl: f.imageDataUrl,
            fromScene: true,
          });
        }
      }
    } else if (s.number && !frameMap.has(String(s.number).toUpperCase())) {
      frameMap.set(String(s.number).toUpperCase(), { id: s.id, number: String(s.number), sceneNumber: String(s.number), heading: s.heading || '', location: s.location || s.heading || '' });
    }
  }
  const scheduleOrder = new Map();
  const frameOrder = new Map();
  const frameShotMeta = new Map();
  try {
    let pos = 0;
    let fPos = 0;
    for (const d of loadDays()) {
      for (const s of d.scenes || []) {
        const key = String(typeof s === 'object' && s ? (s.number ?? s.scene ?? '') : (s ?? '')).trim().toUpperCase();
        if (key && !scheduleOrder.has(key)) scheduleOrder.set(key, pos++);
      }
      for (const ev of d.events || []) {
        if (ev.kind !== 'SHOOT') continue;
        for (const sc of ev.scenes || []) {
          for (const fr of sc.frames || []) {
            const fk = String(fr.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
            if (fk && !frameOrder.has(fk)) {
              frameOrder.set(fk, fPos++);
              if (fr.shotType || fr.shotSize) {
                frameShotMeta.set(fk, { shotType: fr.shotType || '', shotSize: fr.shotSize || '' });
              }
            }
          }
        }
      }
    }
  } catch {}
  const orderOf = (sceneNum) => {
    const k = String(sceneNum || '').trim().toUpperCase();
    return scheduleOrder.has(k) ? scheduleOrder.get(k) : 999999;
  };
  const frameOrderOf = (panel) => {
    const fk = String(panel.matchedId || panel.shotId || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
    return fk && frameOrder.has(fk) ? frameOrder.get(fk) : 999999;
  };
  const scenes = [...frameMap.values()].sort((a, b) => compareScriptOrder(a.number, b.number));
  const rawPanels = loose.length ? loose : scenePanels;
  const sortedPanels = rawPanels
    .map((p, origIndex) => {
      const fk = String(p.matchedId || p.shotId || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
      const meta = fk ? frameShotMeta.get(fk) : null;
      return { ...p, origIndex, ...(meta || {}) };
    })
    .sort((a, b) => {
      const fDiff = frameOrderOf(a) - frameOrderOf(b);
      if (fDiff !== 0) return fDiff;
      const scA = a.sceneNumber || String(a.matchedId || a.shotId || '').split('-')[0];
      const scB = b.sceneNumber || String(b.matchedId || b.shotId || '').split('-')[0];
      const diff = orderOf(scA) - orderOf(scB);
      if (diff !== 0) return diff;
      return compareScriptOrder(a.matchedId || a.shotId || 'ZZZ', b.matchedId || b.shotId || 'ZZZ');
    });
  const editableScenes = sceneRows
    .map(s => ({ id: s.id, number: String(s.number), heading: s.heading || `Scene ${s.number}`, location: s.location || '', tod: s.tod || '' }))
    .sort((a, b) => orderOf(a.number) - orderOf(b.number) || compareScriptOrder(a.number, b.number));
  return { panels: sortedPanels, scenes, editableScenes };
}));
const ensureMatchMemory = () => db.exec("CREATE TABLE IF NOT EXISTS panel_match_memory(id INTEGER PRIMARY KEY, panel_caption TEXT, visual_summary TEXT, scene_number TEXT, scene_desc TEXT, created DATETIME DEFAULT CURRENT_TIMESTAMP)");
ipcMain.handle('assignBoardPanel', wrap(({ index, scene }) => {
  ensureMatchMemory();
  const panels = loadBoardPanels(db);
  if (index < 0 || index >= panels.length) throw Error('Invalid panel index');
  const shotId = scene ? String(scene).trim() : '';
  panels[index] = { ...panels[index], shotId, matchedId: '' };
  saveBoardPanels(db, panels);
  if (shotId) {
    const scRow = db.prepare('SELECT number, location, heading FROM scenes WHERE number=? LIMIT 1').get(shotId);
    const sceneDesc = scRow ? [scRow.location, scRow.heading].filter(Boolean).join(' - ') : '';
    db.prepare('INSERT INTO panel_match_memory(panel_caption, visual_summary, scene_number, scene_desc) VALUES(?,?,?,?)')
      .run(String(panels[index].caption || ''), String(panels[index].visualSummary || ''), shotId, sceneDesc);
  }
  return { ok: true, index, shotId };
}));
ipcMain.handle('reclassify', wrap((id, kind) => db.prepare("UPDATE documents SET kind=?, confidence=1, reasoning='Set by you.' WHERE id=?").run(kind, id) && true));
ipcMain.handle('reject', wrap(id => db.prepare("UPDATE documents SET status='rejected' WHERE id=?").run(id) && true));
function findGutterSegments(length, isGutterFn, minSegmentSize) {
  const segments = [];
  let inSeg = false;
  let start = 0;
  for (let i = 0; i < length; i++) {
    const gutter = isGutterFn(i);
    if (!gutter && !inSeg) {
      inSeg = true;
      start = i;
    } else if (gutter && inSeg) {
      inSeg = false;
      if (i - start >= minSegmentSize) segments.push([start, i]);
    }
  }
  if (inSeg && length - start >= minSegmentSize) segments.push([start, length]);
  return segments;
}

function detectStoryboardPanels(img) {
  const { width, height } = img.getSize();
  if (!width || !height) return [];
  const buf = img.toBitmap();
  if (!buf || buf.length < width * height * 4) return [];

  const isBg = (x, y) => {
    const idx = (y * width + x) * 4;
    const b = buf[idx], g = buf[idx + 1], r = buf[idx + 2], a = buf[idx + 3];
    return a < 24 || (r > 235 && g > 235 && b > 235);
  };

  const rowIsGutter = y => {
    let bg = 0;
    const step = Math.max(1, Math.floor(width / 200));
    let total = 0;
    for (let x = 0; x < width; x += step) {
      total++;
      if (isBg(x, y)) bg++;
    }
    return total > 0 && bg / total >= 0.96;
  };

  const rowBands = findGutterSegments(height, rowIsGutter, Math.max(40, Math.floor(height * 0.12)));
  const boxes = [];
  for (const [y0, y1] of rowBands) {
    const colIsGutter = x => {
      let bg = 0;
      const step = Math.max(1, Math.floor((y1 - y0) / 120));
      let total = 0;
      for (let y = y0; y < y1; y += step) {
        total++;
        if (isBg(x, y)) bg++;
      }
      return total > 0 && bg / total >= 0.96;
    };
    const colBands = findGutterSegments(width, colIsGutter, Math.max(40, Math.floor(width * 0.1)));
    for (const [x0, x1] of colBands) {
      boxes.push({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
    }
  }
  return boxes;
}

async function sliceStoryboardImage(filePath) {
  const img = nativeImage.createFromPath(filePath);
  if (img.isEmpty()) return [];
  const { width, height } = img.getSize();
  if (!width || !height) return [];
  const panels = [];
  const detected = detectStoryboardPanels(img);
  if (detected.length > 0) {
    for (const box of detected) {
      const crop = img.crop(box);
      if (!crop.isEmpty()) panels.push({ crop, box, w: box.width, h: box.height });
    }
  } else if (width <= height * 1.4) {
    panels.push({ crop: img, box: { x: 0, y: 0, width, height }, w: width, h: height });
  } else {
    const cols = Math.min(4, Math.max(2, Math.round(width / (height * 0.8))));
    const rows = height >= 500 ? 2 : 1;
    const panelW = Math.floor(width / cols), panelH = Math.floor(height / rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const w = c === cols - 1 ? width - c * panelW : panelW, h = r === rows - 1 ? height - r * panelH : panelH;
        const padX = Math.round(w * 0.03), padY = Math.round(h * 0.03);
        const box = { x: c * panelW + padX, y: r * panelH + padY, width: Math.max(20, w - padX * 2), height: Math.max(20, h - padY * 2) };
        const crop = img.crop(box);
        if (!crop.isEmpty()) panels.push({ crop, box, w: box.width, h: box.height });
      }
    }
  }
  let worker = null;
  try {
    const { createWorker } = require('tesseract.js');
    worker = await createWorker('eng');
    const { extractShotIdsFromText } = require('./clip_matcher');
    const out = [];
    for (const p of panels) {
      let shotId = '', caption = '', contextDataUrl = '';
      try {
        const b = p.box;
        // Find vertical neighbor bounds in the same column so header/footer margins never bleed across rows
        const sameCol = detected.filter(o => o !== b && Math.min(o.x + o.width, b.x + b.width) > Math.max(o.x, b.x));
        const prevBottom = sameCol.filter(o => o.y + o.height <= b.y).reduce((m, o) => Math.max(m, o.y + o.height), 0);
        const nextTop = sameCol.filter(o => o.y >= b.y + b.height).reduce((m, o) => Math.min(m, o.y), height);

        // Label strip ABOVE the artwork box (where frame numbers like "1-1", "2-6" sit)
        const aboveGap = b.y - prevBottom;
        const aboveH = Math.min(aboveGap > 8 ? Math.max(18, Math.round(aboveGap * 0.45)) : 0, Math.max(36, Math.round(b.height * 0.22)));
        const aboveY = Math.max(prevBottom, b.y - aboveH);
        const xPad = Math.max(0, b.x - 8);
        const wPad = Math.min(width - xPad, b.width + 16);

        // Caption strip BELOW the artwork box (where printed scene descriptions sit)
        const belowGap = nextTop - (b.y + b.height);
        const belowH = nextTop < height
          ? Math.max(0, Math.min(belowGap - Math.max(22, Math.round(belowGap * 0.35)), Math.max(60, Math.round(b.height * 0.42))))
          : Math.min(height - (b.y + b.height), Math.max(60, Math.round(b.height * 0.42)));
        const belowY = b.y + b.height;

        let hText = '', fText = '';
        if (aboveH >= 10) {
          const headerCrop = img.crop({ x: xPad, y: aboveY, width: Math.min(wPad, Math.max(140, Math.round(wPad * 0.6))), height: aboveH });
          if (!headerCrop.isEmpty()) {
            const up = headerCrop.resize({ width: headerCrop.getSize().width * 2 });
            const { data: { text } } = await worker.recognize(up.toPNG());
            hText = String(text || '');
          }
        }
        if (belowH >= 14) {
          const footerCrop = img.crop({ x: xPad, y: belowY, width: wPad, height: belowH });
          if (!footerCrop.isEmpty()) {
            const up = footerCrop.resize({ width: footerCrop.getSize().width * 2 });
            const { data: { text } } = await worker.recognize(up.toPNG());
            fText = String(text || '');
          }
        }
        // Fallback: if no outside margins exist (single full-bleed panel), scan inside top/bottom
        if (!hText.trim() && !fText.trim()) {
          const innerH = p.crop.crop({ x: 0, y: 0, width: p.w, height: Math.min(p.h, Math.max(36, Math.round(p.h * 0.18))) });
          const { data: { text } } = await worker.recognize(innerH.toPNG());
          hText = String(text || '');
        }
        const headerIds = extractShotIdsFromText(hText);
        const footerIds = extractShotIdsFromText(fText);
        shotId = headerIds[0] || footerIds[0] || '';
        caption = String(fText || hText || '').replace(/\s+/g, ' ').trim();

        // Save full-margin context crop (artwork + label above + caption below) for Gemini Vision fallback if shotId is empty
        const ctxY = aboveY;
        const ctxH = Math.min(height - ctxY, (belowY + belowH) - ctxY);
        if (ctxH > b.height + 10) {
          const ctxCrop = img.crop({ x: xPad, y: ctxY, width: wPad, height: ctxH });
          if (!ctxCrop.isEmpty()) contextDataUrl = ctxCrop.toDataURL();
        }
      } catch {}
      out.push({ shotId, caption, dataUrl: p.crop.toDataURL(), ...(contextDataUrl ? { contextDataUrl } : {}) });
    }
    return out;
  } catch {
    return panels.map(p => ({ shotId: '', dataUrl: p.crop.toDataURL() }));
  } finally {
    if (worker) await worker.terminate().catch(() => {});
  }
}
ipcMain.handle('approve', wrap(async id => {
  let d = await refreshHtmlDocument(db, db.prepare('SELECT * FROM documents WHERE id=?').get(id));
  if (!d) throw new Error('Document not found.');
  if (d.schedule_json) {
    const items = scenesFromSchedule(JSON.parse(d.schedule_json));
    const ins = db.prepare('INSERT INTO scenes(doc_id,number,heading,int_ext,location,tod,body,characters,eighths,day_hint,frames,requirements) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(doc_id,number) DO UPDATE SET heading=excluded.heading,int_ext=excluded.int_ext,location=excluded.location,tod=excluded.tod,body=excluded.body,characters=excluded.characters,day_hint=excluded.day_hint,frames=excluded.frames,requirements=excluded.requirements,version=version+1');
    db.transaction(() => items.forEach(s => ins.run(id,s.number,s.heading,s.int_ext,s.location,s.tod,s.body,JSON.stringify(s.characters),s.eighths,s.day_hint,JSON.stringify(s.frames),JSON.stringify(s.requirements))))();
    db.prepare("UPDATE documents SET kind='storyboard',stage='pre-production',status='approved' WHERE id=?").run(id);
    db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('approve', `${d.name} (source schedule)`);
    return true;
  }
  if (figmaStoryboardUrl(d.text)) {
    db.prepare("UPDATE documents SET kind='storyboard',stage='pre-production',status='approved',reasoning='Figma storyboard link saved. Frame import requires Figma access.' WHERE id=?").run(id);
    db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('approve', `${d.name} (Figma storyboard link)`);
    return true;
  }
  const docExt=path.extname(d.path||'').toLowerCase();
  if(['.png','.jpg','.jpeg','.webp'].includes(docExt) && !namedImageShot(d.name)){
    const panels=await sliceStoryboardImage(d.path);
    const existing = loadBoardPanels(db);
    saveBoardPanels(db, [...existing, ...panels]);
    db.prepare("UPDATE documents SET kind='storyboard',stage='pre-production',status='approved',reasoning=? WHERE id=?").run(`Sliced into ${panels.length} storyboard panel(s).`,id);
    return true;
  }
  if (d.kind === 'storyboard' || isStoryboard(d.name,d.text)) {
    const ext=docExt;
    let pdfPanels=[];
    if(ext==='.pdf' && d.path){
      try{ pdfPanels=await require('./pdf_storyboard').extractPdfStoryboardPanels(d.path); }catch{}
    }
    let items=parseStoryboard(d.text,d.name);
    if(!items.length && pdfPanels.length){
      items=require('./pdf_storyboard').panelsToScenes(pdfPanels,d.name);
      pdfPanels=[];
    }
    if(!items.length && ext==='.pdf'){
      const scriptScenes=d.text && d.text.trim() ? parseScript(d.text) : [];
      if(scriptScenes.length){
        items=scriptScenes.map((s,idx)=>({
          number:String(s.number||idx+1),
          heading:s.heading||`Scene ${s.number||idx+1}`,
          location:s.location||'Location TBD',
          tod:s.tod||'DAY',
          characters:s.characters||[],
          frames:[{id:`${s.number||idx+1}-1`,description:s.heading||`Scene ${s.number||idx+1}`}]
        }));
      }else{
        const base=path.basename(d.name,ext)||'Storyboard';
        items=[{
          number:'1',
          heading:base,
          location:'Location TBD',
          tod:'DAY',
          characters:[],
          frames:[{id:'1-1',description:(d.text||'').trim().slice(0,240)||base}]
        }];
      }
    }
    if(!items.length)throw new Error('No scene/shot IDs could be matched. Use IDs such as 1-1 in the storyboard rows, or name each loose image with its matching ID (for example 1-1.jpg).');
    if(pdfPanels.length){
      const allFrames=items.flatMap(scene=>scene.frames||[]);
      const unmatchedPdf=[];
      for(const p of pdfPanels){
        const hit=p.shotId && allFrames.find(f=>!f.imageDataUrl && String(f.id||'').trim().replace(/[.\s]+/g,'-').toUpperCase()===p.shotId.toUpperCase());
        if(hit) hit.imageDataUrl=p.dataUrl;
        else unmatchedPdf.push(p);
      }
      if(unmatchedPdf.length){
        const existing = loadBoardPanels(db);
        saveBoardPanels(db, [...existing, ...unmatchedPdf]);
      }
    }
    if(['.xlsx','.xlsm'].includes(ext))items=await attachWorkbookImages(d.path,items);
    if(['.png','.jpg','.jpeg','.webp'].includes(ext)){
      const shot=namedImageShot(d.name),mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}[ext];
      const frame=items.flatMap(scene=>scene.frames).find(item=>item.id===shot);
      if(frame)frame.imageDataUrl=`data:${mime};base64,${fs.readFileSync(d.path).toString('base64')}`;
    }
    if(['.html','.htm'].includes(ext)){
      const htmlImgs=[...String(d.text||'').matchAll(/^__HTML_IMAGE__\t([^\t]+)\t(.+)$/gm)].map(m=>({key:m[1].trim(),dataUrl:m[2].trim()}));
      const allFrames=items.flatMap(scene=>scene.frames||[]);
      for(const img of htmlImgs){
        const hit=allFrames.find(f=>!f.imageDataUrl&&String(f.id||'').toUpperCase()===img.key.toUpperCase());
        if(hit)hit.imageDataUrl=img.dataUrl;
      }
    }
    if(d.kind!=='storyboard') db.prepare("UPDATE documents SET kind='storyboard',stage='pre-production' WHERE id=?").run(id);
    const ins=db.prepare('INSERT INTO scenes(doc_id,number,heading,int_ext,location,tod,body,characters,eighths,day_hint,frames,requirements) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(doc_id,number) DO UPDATE SET heading=excluded.heading,location=excluded.location,tod=excluded.tod,body=excluded.body,characters=excluded.characters,day_hint=excluded.day_hint,frames=excluded.frames,requirements=excluded.requirements,version=version+1');
    db.transaction(()=>items.forEach(s=>ins.run(id,s.number,s.heading,s.int_ext,s.location,s.tod,s.body,JSON.stringify(s.characters),0,s.day_hint,JSON.stringify(s.frames),JSON.stringify(s.requirements))))();
  } else if (d.kind === 'script') {
    const scenes = parseScript(d.text); if (!scenes.length) throw new Error('No scene headings found (expected INT./EXT. lines).');
    db.prepare("UPDATE documents SET status='superseded' WHERE kind='script' AND status='approved' AND id!=?").run(id);
    const ins = db.prepare('INSERT INTO scenes(doc_id,number,heading,int_ext,location,tod,body,characters,eighths) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(doc_id,number) DO UPDATE SET body=excluded.body, heading=excluded.heading, version=version+1');
    db.transaction(() => scenes.forEach(s => ins.run(id, s.number, s.heading, s.int_ext, s.location, s.tod, s.body, JSON.stringify(s.characters), s.eighths)))();
  }
  db.prepare("UPDATE documents SET status='approved' WHERE id=?").run(id);
  db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('approve', `${d.name} (${d.kind})`); return true; }));
ipcMain.handle('scenes', wrap(() => db.prepare("SELECT * FROM scenes WHERE doc_id IN (SELECT id FROM documents WHERE kind IN ('script','storyboard') AND status='approved') ORDER BY CAST(number AS INTEGER), number").all().map(s => ({ ...s, characters: JSON.parse(s.characters || '[]'), elements: db.prepare('SELECT * FROM elements WHERE scene_id=?').all(s.id) }))));
ipcMain.handle('updateScene', wrap((id, updates) => {
  if(!updates || !Number.isInteger(Number(id)))throw new Error('Scene update is invalid.');
  const scene=db.prepare('SELECT * FROM scenes WHERE id=?').get(id);
  if(!scene)throw new Error('Scene not found.');
  const number=String(updates.number||scene.number).trim();
  if(!number)throw new Error('Scene/shot number is required.');
  const conflict=db.prepare('SELECT id FROM scenes WHERE doc_id=? AND number=? AND id!=?').get(scene.doc_id,number,id);
  if(conflict)throw new Error(`Scene ${number} already exists in this source.`);
  const heading=String(updates.heading||scene.heading||`Scene ${number}`).trim();
  const location=String(updates.location||scene.location||'Location TBD').trim();
  const tod=String(updates.tod||scene.tod||'').trim().toUpperCase();
  const dayHint=updates.dayHint===''||updates.dayHint==null?null:Number(updates.dayHint);
  if(dayHint!==null&&!Number.isInteger(dayHint))throw new Error('Day assignment must be a whole number.');
  const characters=Array.isArray(updates.characters)?updates.characters.map(x=>String(x).trim()).filter(Boolean):typeof updates.characters==='string'?updates.characters.split(/[,\n|]/).map(x=>x.trim()).filter(Boolean):JSON.parse(scene.characters||'[]');
  db.prepare('UPDATE scenes SET number=?,heading=?,location=?,tod=?,characters=?,day_hint=? WHERE id=?').run(number,heading,location,tod,JSON.stringify(characters),dayHint,id);
  db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('edit',`Scene ${number} updated in review`);
  let updatedDays = [];
  try {
    const days = loadDays();
    if (days.length) {
      const { recalculateDayEvents } = require('./production_scheduler');
      const scMap = new Map(loadScenes().map(s => [String(s.number), s]));
      const upd = db.prepare('UPDATE shoot_days SET json=? WHERE number=?');
      db.transaction(() => {
        for (const d of days) {
          let changed = false;
          const richByNum = new Map();
          for (const ev of d.events || []) {
            for (const sc of ev.scenes || []) {
              const k = String(sc.number ?? sc.scene ?? '');
              if (k === String(scene.number)) {
                sc.number = number;
                sc.heading = heading;
                sc.location = location;
                changed = true;
              }
              if (k && !richByNum.has(k)) richByNum.set(k, sc);
            }
          }
          if (changed) {
            const sceneNums = (d.scenes || []).map(s => typeof s === 'object' && s ? String(s.number ?? s.scene ?? '') : String(s ?? '')).filter(Boolean);
            const sceneObjs = sceneNums.map(n => scMap.get(n) || { number: n });
            d.locations = [...new Set(sceneObjs.map(s => String(s.location || '').trim()).filter(Boolean))];
            if (Array.isArray(d.events) && d.events.length && sceneObjs.length) {
              d.events = recalculateDayEvents(d, sceneObjs, richByNum);
            }
            upd.run(JSON.stringify(d), d.number);
          }
        }
      })();
      updatedDays = days;
    }
  } catch {}
  return {...scene,number,heading,location,tod,characters,day_hint:dayHint,days:updatedDays};
}));
ipcMain.handle('updateScenesBatch', wrap((edits) => {
  if (!Array.isArray(edits) || !edits.length) return { count: 0, days: loadDays() };
  const updScene = db.prepare('UPDATE scenes SET heading=?,location=? WHERE id=?');
  const getScene = db.prepare('SELECT id,number,heading,location FROM scenes WHERE id=?');
  const changedByNum = new Map();
  db.transaction(() => {
    for (const item of edits) {
      const id = Number(item?.id);
      const val = String(item?.location || item?.heading || '').trim();
      if (!Number.isInteger(id) || !val) continue;
      const sc = getScene.get(id);
      if (!sc) continue;
      updScene.run(val, val, id);
      changedByNum.set(String(sc.number), val);
    }
  })();
  let updatedDays = [];
  if (changedByNum.size) {
    try {
      const days = loadDays();
      if (days.length) {
        const { recalculateDayEvents } = require('./production_scheduler');
        const scMap = new Map(loadScenes().map(s => [String(s.number), s]));
        const upd = db.prepare('UPDATE shoot_days SET json=? WHERE number=?');
        db.transaction(() => {
          for (const d of days) {
            let changed = false;
            const richByNum = new Map();
            for (const ev of d.events || []) {
              for (const sc of ev.scenes || []) {
                const k = String(sc.number ?? sc.scene ?? '');
                if (changedByNum.has(k)) {
                  const val = changedByNum.get(k);
                  sc.heading = val;
                  sc.location = val;
                  changed = true;
                }
                if (k && !richByNum.has(k)) richByNum.set(k, sc);
              }
            }
            if (changed) {
              const sceneNums = (d.scenes || []).map(s => typeof s === 'object' && s ? String(s.number ?? s.scene ?? '') : String(s ?? '')).filter(Boolean);
              const sceneObjs = sceneNums.map(n => scMap.get(n) || { number: n });
              d.locations = [...new Set(sceneObjs.map(s => String(s.location || '').trim()).filter(Boolean))];
              if (Array.isArray(d.events) && d.events.length && sceneObjs.length) {
                d.events = recalculateDayEvents(d, sceneObjs, richByNum);
              }
              upd.run(JSON.stringify(d), d.number);
            }
          }
        })();
        updatedDays = days;
      }
    } catch {}
    db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('edit', `Updated ${changedByNum.size} scene location(s) in review`);
  }
  return { count: changedByNum.size, days: updatedDays };
}));
const setting = (k, d) => { const v = db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value; return v == null ? d : JSON.parse(v); };
ipcMain.handle('breakdown', wrap(async mode => {
  const todo = mode === 'ai' ? db.prepare('SELECT * FROM scenes').all() : db.prepare('SELECT * FROM scenes WHERE id NOT IN (SELECT scene_id FROM elements)').all(); let n = 0;
  for (let i = 0; i < todo.length; i += 3) await Promise.all(todo.slice(i, i + 3).map(async s => {
    let els = mode === 'ai' ? await ai.breakdownScene(key(), s) : rules.breakdown({ ...s, characters: JSON.parse(s.characters || '[]') }, setting('dict', {}));
    const have = new Set(db.prepare('SELECT category||":"||lower(name) k FROM elements WHERE scene_id=?').all(s.id).map(x => x.k)); els = els.filter(e => !have.has(e.category + ':' + String(e.name).toLowerCase()));
    const ins = db.prepare('INSERT INTO elements(scene_id,category,name,note,source_doc) VALUES(?,?,?,?,?)');
    db.transaction(() => els.forEach(e => ins.run(s.id, e.category, e.name, e.note, s.doc_id)))(); n++; }));
  return n; }));
ipcMain.handle('element', wrap((id, status) => status === 'deleted' ? db.prepare('DELETE FROM elements WHERE id=?').run(id) && true : db.prepare('UPDATE elements SET status=? WHERE id=?').run(status, id) && true));
ipcMain.handle('addElement', wrap((sceneId, category, name) => db.prepare("INSERT INTO elements(scene_id,category,name,note,status) VALUES(?,?,?,'Added by AD','approved')").run(sceneId, category || 'props', name).lastInsertRowid));
ipcMain.handle('getDict', wrap(() => setting('dict', { always: [], never: [] })));
ipcMain.handle('setDict', wrap(dict => db.prepare("INSERT OR REPLACE INTO settings VALUES('dict',?)").run(JSON.stringify(dict)) && true));
ipcMain.handle('history', wrap(() => db.prepare('SELECT * FROM history ORDER BY id DESC LIMIT 20').all()));
ipcMain.handle('exportCsv', wrap(type => {
  if (type === 'schedule') {
    const days = loadDays();
    const csv = row => row.map(v => `"${String(v??'').replace(/"/g,'""')}"`).join(',');
    const lines = [];
    for (const d of days) {
      lines.push(csv([`DAY ${d.storyboardDay||d.number}`,d.date,`${d.type||'DAY'} SHOOT`,(d.locations||[]).join(' · '),'']));
      lines.push(csv(['FRAMES','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS']));
      for(const e of d.events||[]) {
        if(['Production Call','Breakfast RTS','General Crew Call','Lunch','Camera Wrap','Crew Out'].includes(e.kind)) lines.push(csv([e.kind,'','',e.start===e.end?e.start:`${e.start}–${e.end}`,'']));
        else if(e.kind==='Company Move') lines.push(csv(['',`COMPANY MOVE · ${e.location}`,'',`${e.start}–${e.end}`,'Move to next setup']));
        else if(e.kind==='SET'||e.kind==='SHOOT') {
          lines.push(csv(['',`${e.location} · Scenes ${(e.sceneNumbers||[]).join(', ')}`,'',`${e.start}–${e.end}`,e.kind]));
          if(e.kind==='SHOOT') for(const s of e.scenes||[]) lines.push(csv([(s.frames||[]).map(f=>`${f.id}${f.frame?` ${f.frame}`:''}`).join('\n')||s.number,`${s.number} · ${s.heading||''}`,(s.characters||[]).join('\n'),'',[...(s.requirements||[]),...(s.frames||[]).flatMap(f=>f.requirements||[])].join('\n')]));
        }
      }
      lines.push('');
    }
    const out = path.join(app.getPath('documents'), 'FilmBrain_Schedule.csv');
    fs.writeFileSync(out, lines.join('\n'));
    return out;
  }
  const d = loadDays(), e = elsByScene(), est = estimate(d, e, proj());
  const lines = ['Department,Item,Qty,Rate,Total'];
  for (const l of est.lines) lines.push([`"${l.dept}"`, `"${l.item}"`, l.qty, l.rate, l.total].join(','));
  const out = path.join(app.getPath('documents'), 'FilmBrain_Budget.csv');
  fs.writeFileSync(out, lines.join('\n'));
  return out;
}));
ipcMain.handle('exportScheduleXlsx', wrap(async info => {
  const days=loadDays();
  if(!days.length)throw new Error('Build a schedule before exporting the styled Excel workbook.');
  const {buildScheduleWorkbook}=require('./schedule_xlsx');
  const out=path.join(app.getPath('documents'),'FilmBrain_Shooting_Schedule.xlsx');
  const buffer=await buildScheduleWorkbook(days,info||{});fs.writeFileSync(out,buffer);return out;
}));
ipcMain.handle('exportScheduleHtml', wrap(async info => {
  const days=loadDays();
  if(!days.length)throw new Error('Build a schedule before exporting.');
  const {renderScheduleHtml}=require('../figma-plugin/schedule_html');
  const {buildScheduleWorkbook}=require('./schedule_xlsx');
  const {canceled,filePath}=await dialog.showSaveDialog({
    title:'Export FilmBrain schedule (HTML, PDF, XLSX)',
    defaultPath:path.join(app.getPath('documents'),'FilmBrain_Shooting_Schedule.html'),
    filters:[{name:'HTML schedule',extensions:['html']}],
  });
  if(canceled)return {canceled:true};
  if(!filePath)throw new Error('Could not choose a destination for the schedule.');
  const base=filePath.replace(/\.(html?|pdf|xlsx)$/i,'');
  const htmlPath=`${base}.html`, pdfPath=`${base}.pdf`, xlsxPath=`${base}.xlsx`;
  const html=renderScheduleHtml(days,info||{});
  fs.writeFileSync(htmlPath,html,'utf8');
  const buffer=await buildScheduleWorkbook(days,info||{});
  fs.writeFileSync(xlsxPath,buffer);
  const win=new BrowserWindow({show:false,width:1100,height:850});
  try{
    await win.loadFile(htmlPath);
    await win.webContents.executeJavaScript('Promise.all([document.fonts.ready,...Array.from(document.images).map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r;}))])');
    const pdf=await win.webContents.printToPDF({pageSize:'Letter',landscape:true,printBackground:true,preferCSSPageSize:true});
    fs.writeFileSync(pdfPath,pdf);
  }finally{win.destroy();}
  return {filePath:htmlPath,pdfPath,xlsxPath};
}));
ipcMain.handle('exportSchedulePdf', wrap(async info => {
  const days=loadDays();
  if(!days.length)throw new Error('Build a schedule before exporting the PDF schedule.');
  const {renderScheduleHtml}=require('../figma-plugin/schedule_html');
  const html=renderScheduleHtml(days,info||{}),window=new BrowserWindow({show:false,width:1100,height:850});
  try{
    await window.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html));
    await window.webContents.executeJavaScript('Promise.all([document.fonts.ready,...Array.from(document.images).map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r;}))])');
    const pdf=await window.webContents.printToPDF({pageSize:'Letter',landscape:true,printBackground:true,preferCSSPageSize:true});
    const out=path.join(app.getPath('documents'),'FilmBrain_Shooting_Schedule.pdf');fs.writeFileSync(out,pdf);return out;
  }finally{window.destroy();}
}));
ipcMain.handle('stage', wrap(() => {
  const have = new Set(db.prepare("SELECT kind FROM documents WHERE status='approved'").all().map(r => r.kind));
  const rows = STAGES.map(s => ({ stage: s, required: REQUIRED[s].map(k => ({ kind: k, have: have.has(k) })) }));
  const current = rows.find(r => r.required.some(x => !x.have))?.stage || 'wrap'; return { current, rows }; }));

// ---- Phase 2/3: scheduling and call sheets ----
const { schedule } = require('./scheduler'), { sunTimes } = require('./sun'), { callSheetHTML } = require('./callsheet'), { fetchWeather } = require('./weather'), { estimateDayTiming } = require('./grading');
const db_ready = () => db.exec("CREATE TABLE IF NOT EXISTS shoot_days(id INTEGER PRIMARY KEY, number INTEGER, date TEXT, json TEXT)");
const loadScenes = () => db.prepare("SELECT s.*,d.kind source_kind,d.name source_name FROM scenes s JOIN documents d ON d.id=s.doc_id WHERE d.status='approved' AND d.kind IN ('script','storyboard') ORDER BY d.id,s.id").all().map(s => ({ ...s, characters: JSON.parse(s.characters || '[]'), frames:JSON.parse(s.frames||'[]'), requirements:JSON.parse(s.requirements||'[]') }));
  ipcMain.handle('schedule', wrap(async o => { db_ready(); let sc = loadScenes(); const importedDoc=db.prepare("SELECT id,schedule_json FROM documents WHERE status='approved' AND schedule_json IS NOT NULL ORDER BY id DESC LIMIT 1").get();
  if (!sc.length && !importedDoc) {
    const looseForBuild = loadBoardPanels(db);
    const approvedDoc = db.prepare("SELECT * FROM documents WHERE status='approved' ORDER BY id DESC LIMIT 1").get();
    if (looseForBuild.length && approvedDoc) {
      const synthesized = require('./pdf_storyboard').panelsToScenes(looseForBuild, approvedDoc.name);
      const insScene = db.prepare('INSERT INTO scenes(doc_id,number,heading,int_ext,location,tod,eighths,characters,body,day_hint,frames,requirements) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
      db.transaction(() => {
        for (const s of synthesized) {
          insScene.run(approvedDoc.id, s.number, s.heading, s.int_ext || '', s.location, s.tod, 0, JSON.stringify(s.characters), s.body, s.day_hint || 1, JSON.stringify(s.frames), JSON.stringify(s.requirements));
        }
      })();
      sc = loadScenes();
    } else if (approvedDoc) {
      const ext = path.extname(approvedDoc.path || approvedDoc.name || '').toLowerCase();
      const base = path.basename(approvedDoc.name || 'Storyboard', ext) || 'Storyboard';
      const parsedScript = approvedDoc.text && approvedDoc.text.trim() ? parseScript(approvedDoc.text) : [];
      const fallbackScenes = parsedScript.length
        ? parsedScript.map((s, idx) => ({
            number: String(s.number || idx + 1),
            heading: s.heading || `Scene ${s.number || idx + 1}`,
            int_ext: s.int_ext || '',
            location: s.location || 'Location TBD',
            tod: s.tod || 'DAY',
            characters: s.characters || [],
            frames: [{ id: `${s.number || idx + 1}-1`, description: s.heading || `Scene ${s.number || idx + 1}` }],
            requirements: [],
          }))
        : [{
            number: '1',
            heading: base,
            int_ext: '',
            location: 'Location TBD',
            tod: 'DAY',
            characters: [],
            frames: [{ id: '1-1', description: (approvedDoc.text || '').trim().slice(0, 240) || base }],
            requirements: [],
          }];
      const insScene = db.prepare('INSERT INTO scenes(doc_id,number,heading,int_ext,location,tod,eighths,characters,body,day_hint,frames,requirements) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
      db.transaction(() => {
        for (const s of fallbackScenes) {
          insScene.run(approvedDoc.id, s.number, s.heading, s.int_ext || '', s.location, s.tod, 0, JSON.stringify(s.characters), JSON.stringify({ frames: s.frames, requirements: s.requirements }), 1, JSON.stringify(s.frames), JSON.stringify(s.requirements));
        }
      })();
      sc = loadScenes();
    }
  }
  if (!sc.length&&!importedDoc) throw new Error('Add production attachments and approve them. A screenplay is optional.');
  const hasBoards=sc.some(s=>s.source_kind==='storyboard');
  const { normalizeShotOrder, applyShotOrderToScenes } = require('./shot_order');
  const shotOrder = normalizeShotOrder(o?.shotOrder || 'wide-to-tight');
  db.prepare("INSERT OR REPLACE INTO settings VALUES('shot_order',?)").run(JSON.stringify(shotOrder));
  const schedOpts = { ...(o || {}), shotOrder };
  let r;
  if(importedDoc){
    const importedScenes=sc.filter(s=>Number(s.doc_id)!==Number(importedDoc.id));
    const days=buildDaysFromSchedule(JSON.parse(importedDoc.schedule_json),importedScenes,schedOpts);
    for (const d of days) {
      d.shotOrder = shotOrder;
      for (const ev of d.events || []) {
        if (ev.kind === 'SHOOT' && Array.isArray(ev.scenes)) {
          ev.scenes = applyShotOrderToScenes(ev.scenes, shotOrder);
        }
      }
    }
    r={days,warnings:days.flatMap(d=>(d.warnings||[]).map(w=>`Day ${d.number}: ${w}`)),shotOrder};
  }
  else if(hasBoards){const {scheduleProduction}=require('./production_scheduler');const uniq=new Map();for(const s of sc.filter(x=>x.source_kind==='storyboard')){const key=`${s.day_hint||'?'}/${String(s.number).toUpperCase()}`;if(!uniq.has(key))uniq.set(key,{...s});else{const v=uniq.get(key);v.frames=[...new Map([...v.frames,...s.frames].map(f=>[`${f.id}|${f.description}|${f.frame}`,f])).values()];v.requirements=[...new Set([...v.requirements,...s.requirements])];v.characters=[...new Set([...v.characters,...s.characters])];}}r=scheduleProduction([...uniq.values()],schedOpts)}
  else {r=schedule(sc,schedOpts);r.shotOrder=shotOrder;const els=elsByScene(),scMap=new Map(sc.map(s=>[String(s.number),s]));r.days.forEach(d=>{d.shotOrder=shotOrder;d.timing=estimateDayTiming(d.scenes.map(n=>scMap.get(String(n))).filter(Boolean),els)})}
  try {
    const { extractLocationAddresses, applyGpsTravelTimesToDays } = require('./travel_time');
    const allDocs = db.prepare("SELECT name, kind, text FROM documents WHERE status!='rejected'").all();
    const addressMap = extractLocationAddresses(allDocs, sc);
    if (addressMap.size) {
      const gps = await applyGpsTravelTimesToDays(r.days, addressMap, { apiKey: googleMapsKey() });
      r.days = gps.days;
      if (gps.warnings.length) r.warnings = [...(r.warnings || []), ...gps.warnings];
    }
  } catch {}
  const loosePanels = loadBoardPanels(db);
  if (loosePanels.length) {
    const words = s => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2));
    // Collect all valid frame IDs in this shooting schedule so garbled OCR IDs (e.g. "4C-2") aren't trapped in byId
    const scheduleFrameIds = new Set();
    for (const d of r.days || []) {
      for (const ev of d.events || []) {
        if (ev.kind !== 'SHOOT') continue;
        for (const scItem of ev.scenes || []) {
          for (const fr of scItem.frames || []) {
            const k = String(fr.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
            if (k) scheduleFrameIds.add(k);
          }
        }
      }
    }
    const byId = new Map();
    const pool = [];
    for (const p of loosePanels) {
      const item = typeof p === 'string' ? { shotId: '', caption: '', dataUrl: p } : p;
      const normId = String(item.shotId || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
      if (normId && scheduleFrameIds.has(normId) && !byId.has(normId)) byId.set(normId, item.dataUrl);
      else if (item.dataUrl) pool.push({ ...item, used: false, words: words(item.caption) });
    }
    if (pool.length) {
      const allFrames = [];
      for (const d of r.days || []) {
        for (const ev of d.events || []) {
          if (ev.kind !== 'SHOOT') continue;
          for (const scItem of ev.scenes || []) {
            for (const fr of scItem.frames || []) {
              if (!fr.imageDataUrl && fr.id) {
                const bodyText = typeof scItem.body === 'string' && !scItem.body.trim().startsWith('{') ? scItem.body : '';
                allFrames.push({
                  number: fr.id,
                  heading: scItem.heading || '',
                  int_ext: scItem.int_ext || '',
                  location: scItem.location || scItem.heading || '',
                  tod: scItem.tod || '',
                  characters: Array.isArray(scItem.characters) ? scItem.characters : [],
                  frameNotes: fr.frame || '',
                  requirements: Array.isArray(fr.requirements) && fr.requirements.length ? fr.requirements : (Array.isArray(scItem.requirements) ? scItem.requirements : []),
                  description: fr.description || bodyText || ''
                });
              }
            }
          }
        }
      }
      ensureMatchMemory();
      const memoryExamples = db.prepare('SELECT panel_caption, visual_summary, scene_number, scene_desc FROM panel_match_memory ORDER BY id DESC LIMIT 12').all();
      const llmMatches = await require('./local_llm').matchPanelsWithLlm(app.getPath('userData'), pool, allFrames, {
        geminiApiKey: geminiKey(),
        memoryExamples
      });
      if (Array.isArray(llmMatches)) {
        let updatedSummaries = false;
        for (const m of llmMatches) {
          const cand = pool[m.panelIndex];
          const key = String(m.scene || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
          if (cand) {
            const orig = loosePanels.find(lp => lp && typeof lp === 'object' && lp.dataUrl === cand.dataUrl);
            if (m.visualSummary) {
              cand.visualSummary = m.visualSummary;
              if (orig && !orig.visualSummary) { orig.visualSummary = m.visualSummary; updatedSummaries = true; }
            }
            if (key && orig && orig.matchedId !== m.scene) {
              orig.matchedId = m.scene;
              updatedSummaries = true;
            }
          }
          if (cand && !cand.used && key && !byId.has(key)) {
            byId.set(key, cand.dataUrl);
            cand.used = true;
          }
        }
        if (updatedSummaries) {
          saveBoardPanels(db, loosePanels);
        }
      }
    }
    const nums = s => new Set(String(s || '').toLowerCase().match(/\b\d+[a-z]?\b/g) || []);
    for (const cand of pool) cand.nums = nums(cand.caption);
    const unmatchedFrames = [];
    for (const d of r.days || []) {
      for (const ev of d.events || []) {
        if (ev.kind !== 'SHOOT') continue;
        for (const sc of ev.scenes || []) {
          const scWords = words(`${sc.heading || ''} ${(sc.frames || []).map(f => f.description || '').join(' ')}`);
          for (const fr of sc.frames || []) {
            if (fr.imageDataUrl) continue;
            const key = String(fr.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
            if (key && byId.has(key)) { fr.imageDataUrl = byId.get(key); continue; }
            unmatchedFrames.push({ fr, key, scWords, sceneNum: key.split('-')[0].toLowerCase() });
          }
        }
      }
    }
    // Pass 2: global best-score assignment so earlier frames never steal keyword/scene matches from later frames
    const pairs = [];
    for (let fi = 0; fi < unmatchedFrames.length; fi++) {
      const { scWords, sceneNum } = unmatchedFrames[fi];
      for (let pi = 0; pi < pool.length; pi++) {
        const cand = pool[pi];
        if (cand.used) continue;
        let score = 0;
        for (const w of scWords) if (cand.words.has(w)) score += 2;
        if (sceneNum && cand.nums.has(sceneNum)) score += 3;
        if (score > 0) pairs.push({ fi, pi, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    for (const { fi, pi } of pairs) {
      const item = unmatchedFrames[fi];
      const cand = pool[pi];
      if (item.fr.imageDataUrl || cand.used) continue;
      cand.used = true;
      item.fr.imageDataUrl = cand.dataUrl;
    }
    // Pass 3: sequential fallback only for frames still unmatched
    for (const { fr } of unmatchedFrames) {
      if (fr.imageDataUrl) continue;
      const next = pool.find(c => !c.used);
      if (next) { next.used = true; fr.imageDataUrl = next.dataUrl; }
    }
  }
  await classifyUnlabeledFramesInDays(r.days).catch(() => {});
  for (const d of r.days || []) {
    d.shotOrder = shotOrder;
    const orderedSceneNums = [];
    for (const ev of d.events || []) {
      if (ev.kind === 'SHOOT' && Array.isArray(ev.scenes)) {
        ev.scenes = applyShotOrderToScenes(ev.scenes, shotOrder);
        ev.sceneNumbers = ev.scenes.map(s => s.number);
        orderedSceneNums.push(...ev.sceneNumbers);
      }
    }
    if (orderedSceneNums.length) d.scenes = orderedSceneNums;
  }
  db.exec('DELETE FROM shoot_days'); const ins = db.prepare('INSERT INTO shoot_days(number,date,json) VALUES(?,?,?)');
  db.transaction(() => r.days.forEach(d => ins.run(d.number, d.date, JSON.stringify(d))))();
  db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('schedule', `${r.days.length} days, ${r.warnings.length} warnings`); return r; }));
ipcMain.handle('callsheet', wrap(async (num, info) => { db_ready(); const row = db.prepare('SELECT json FROM shoot_days WHERE number=?').get(num); if (!row) throw new Error('Day not found.');
  const day = JSON.parse(row.json), sun = (info.lat != null && info.lon != null) ? sunTimes(new Date(day.date + 'T00:00:00Z'), info.lat, info.lon) : null;
  const weather = await fetchWeather(day.date, info.lat, info.lon);
  const html = callSheetHTML(day, loadScenes(), { ...info, weather, totalDays:loadDays().length }, sun), w = new BrowserWindow({ show: false });
  await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); const pdf = await w.webContents.printToPDF({ pageSize: 'Letter',landscape:true,printBackground:true,margins:{top:0.27,bottom:0.27,left:0.27,right:0.27} }); w.destroy();
  const out = path.join(app.getPath('documents'), `CallSheet_Day${num}_${day.date}.pdf`); fs.writeFileSync(out, pdf); return out; }));

// ---- Phases 4-7 (no-plugin parts): budget, compliance, revisions, shot lists ----
const proj = () => ({ hours: setting('hours', 10), region: setting('region', 'LA'), overrides: setting('overrides', {}) });
const { estimate, whatIfCut } = require('./budget'), { checklist } = require('./compliance'), { diffScenes, revisionColor } = require('./revisions'), { shotList } = require('./shotlist');
const loadDays = () => { db_ready(); return db.prepare('SELECT json FROM shoot_days ORDER BY number').all().map(r => JSON.parse(r.json)); };
const elsByScene = () => { const m = {}; for (const e of db.prepare("SELECT e.*, s.number sn FROM elements e JOIN scenes s ON s.id=e.scene_id WHERE e.status!='rejected'").all()) (m[e.sn] ||= []).push(e); return m; };
ipcMain.handle('budget', wrap((cut, crewScale = 1) => { const d = loadDays(); if (!d.length) throw new Error('Build a schedule first.'); const e = elsByScene(), p = { ...proj(), crewScale: Number(crewScale) || 1 }; return { est: estimate(d, e, p), cut: cut?.length ? whatIfCut(d, e, cut, p) : null }; }));
ipcMain.handle('compliance', wrap(() => checklist(loadScenes(), db.prepare('SELECT * FROM elements').all(), loadDays())));
ipcMain.handle('shotlist', wrap(() => { const els = db.prepare('SELECT * FROM elements').all(); return loadScenes().flatMap(s => shotList(s, els)); }));
ipcMain.handle('revdiff', wrap((oldId, newId) => { const q = db.prepare('SELECT * FROM scenes WHERE doc_id=?'); const n = db.prepare("SELECT COUNT(*) c FROM documents WHERE kind='script' AND status='approved'").get().c;
  return { ...diffScenes(q.all(oldId), q.all(newId), loadDays()), color: revisionColor(n - 1) }; }));
ipcMain.handle('setProject', wrap(p => { const s = db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)'); for (const k of ['hours', 'region', 'overrides']) if (p[k] != null) s.run(k, JSON.stringify(p[k])); return true; }));
ipcMain.handle('ratecard', wrap(() => { const rc = require('./ratecard'), p = proj(), c = rc.crewDay(p.hours, p.region, p.overrides); return { project: p, regions: rc.REGION_LIST, missing: rc.NOT_RESEARCHED, rows: rc.rows(p.region).map(e => ({ ...e, day: c[e.role] })) }; }));

// ---- AD Prep Notes-to-Schedule & Prep Radar ----
const { parseNotes, previewNoteChanges } = require('./notes');
const { analyzeRisks } = require('./risk');
ipcMain.handle('risks', wrap(() => analyzeRisks({
  days: loadDays(),
  scenes: loadScenes(),
  elements: db.prepare('SELECT * FROM elements').all(),
  docs: db.prepare('SELECT id,kind,status FROM documents').all()
})));
ipcMain.handle('previewNotes', wrap(text => {
  const days = loadDays();
  if (!days.length) throw new Error('Build a schedule first before applying notes.');
  return previewNoteChanges(parseNotes(text), days, loadScenes());
}));
ipcMain.handle('applyNotes', wrap(({ proposedDays, addedElements }) => {
  db_ready();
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

// ---- Local LLM Schedule Direction ----
const localLlm = require('./local_llm');
ipcMain.handle('llmStatus', wrap(() => localLlm.getModelStatus(app.getPath('userData'))));
ipcMain.handle('llmDownload', wrap(async event => {
  const modelPath = await localLlm.downloadDefaultModel(app.getPath('userData'), progress => {
    try { event.sender.send('llmDownloadProgress', progress); } catch {}
  });
  return { installed: true, modelPath };
}));
ipcMain.handle('llmEditSchedule', wrap(async ({ instruction, info } = {}) => {
  db_ready();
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
  const { recalculateDayEvents } = require('./production_scheduler');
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
    if (!sameOrder && Array.isArray(d.events) && d.events.length && sceneNums.length) {
      const richByNum = new Map();
      for (const ev of d.events) {
        for (const s of (ev.scenes || [])) {
          const k = String(s?.number ?? s?.scene ?? '');
          if (k && !richByNum.has(k)) richByNum.set(k, s);
        }
      }
      d.events = recalculateDayEvents(d, sceneObjs, richByNum);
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
