const fs = require('fs');
const path = require('path');
const https = require('https');

const DEFAULT_MODEL_NAME = 'qwen2.5-3b-instruct-q4_k_m.gguf';
const DEFAULT_MODEL_URL =
  'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf';

let cachedLlama = null;
let cachedModel = null;
let cachedModelPath = null;

function modelsDir(userDataPath) {
  return path.join(userDataPath, 'models');
}

function findInstalledModel(userDataPath) {
  const dir = modelsDir(userDataPath);
  if (!fs.existsSync(dir)) return null;
  const preferred = path.join(dir, DEFAULT_MODEL_NAME);
  if (fs.existsSync(preferred) && fs.statSync(preferred).size > 100_000_000) {
    return preferred;
  }
  const files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.gguf'));
  for (const f of files) {
    const full = path.join(dir, f);
    if (fs.statSync(full).size > 100_000_000) return full;
  }
  return null;
}

function getModelStatus(userDataPath) {
  const modelPath = findInstalledModel(userDataPath);
  if (!modelPath) {
    return {
      installed: false,
      modelName: DEFAULT_MODEL_NAME,
      modelPath: path.join(modelsDir(userDataPath), DEFAULT_MODEL_NAME),
      sizeBytes: 0
    };
  }
  return {
    installed: true,
    modelName: path.basename(modelPath),
    modelPath,
    sizeBytes: fs.statSync(modelPath).size
  };
}

function downloadFile(url, destPath, onProgress) {
  return new Promise((resolve, reject) => {
    const dir = path.dirname(destPath);
    fs.mkdirSync(dir, { recursive: true });
    const partPath = `${destPath}.part`;

    const request = (currentUrl, redirects = 0) => {
      if (redirects > 8) return reject(new Error('Too many redirects while downloading model.'));
      https
        .get(currentUrl, { headers: { 'User-Agent': 'FilmBrain/1.0' } }, res => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            return request(res.headers.location, redirects + 1);
          }
          if (res.statusCode !== 200) {
            res.resume();
            return reject(new Error(`Model download failed with HTTP ${res.statusCode}`));
          }
          const total = Number(res.headers['content-length'] || 0);
          let received = 0;
          const out = fs.createWriteStream(partPath);
          res.on('data', chunk => {
            received += chunk.length;
            if (onProgress) {
              const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
              onProgress({ received, total, percent });
            }
          });
          res.pipe(out);
          out.on('finish', () => {
            out.close(() => {
              fs.renameSync(partPath, destPath);
              resolve(destPath);
            });
          });
          out.on('error', err => {
            try { fs.unlinkSync(partPath); } catch {}
            reject(err);
          });
        })
        .on('error', err => {
          try { fs.unlinkSync(partPath); } catch {}
          reject(err);
        });
    };

    request(url);
  });
}

async function downloadDefaultModel(userDataPath, onProgress) {
  const dest = path.join(modelsDir(userDataPath), DEFAULT_MODEL_NAME);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 100_000_000) {
    return dest;
  }
  return downloadFile(DEFAULT_MODEL_URL, dest, onProgress);
}

function cloneDays(days) {
  return JSON.parse(JSON.stringify(Array.isArray(days) ? days : []));
}

function normSceneId(val) {
  if (val && typeof val === 'object') return String(val.number ?? val.scene ?? '').trim().toUpperCase();
  return String(val ?? '').trim().toUpperCase();
}

function parseTimeToMinutes(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = m[2] ? parseInt(m[2], 10) : 0;
  const ap = m[3] ? m[3].toLowerCase() : '';
  if (min < 0 || min > 59 || h < 0 || h > 23) return null;
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h * 60 + min;
}

function formatHHMM(totalMinutes) {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function shiftTimeString(raw, deltaMin) {
  if (!raw || !deltaMin) return raw;
  const parsed = parseTimeToMinutes(raw);
  if (parsed == null) return raw;
  return formatHHMM(parsed + deltaMin);
}

function shiftDayCrewCall(d, rawTime) {
  const newMin = parseTimeToMinutes(rawTime);
  const formatted = newMin != null ? formatHHMM(newMin) : String(rawTime).trim();
  const crewEv = Array.isArray(d.events) ? d.events.find(e => e.kind === 'General Crew Call') : null;
  const oldMin = parseTimeToMinutes(crewEv?.start || d.call || d.crewCall || d.timing?.call);
  const delta = (newMin != null && oldMin != null) ? (newMin - oldMin) : 0;

  d.call = formatted;
  d.crewCall = formatted;
  if (d.timing && typeof d.timing === 'object') {
    d.timing.call = formatted;
    if (delta && Array.isArray(d.timing.slots)) {
      for (const sl of d.timing.slots) {
        if (sl.start) sl.start = shiftTimeString(sl.start, delta);
        if (sl.end) sl.end = shiftTimeString(sl.end, delta);
      }
    }
  }
  if (Array.isArray(d.events)) {
    for (const ev of d.events) {
      if (delta) {
        if (ev.start) ev.start = shiftTimeString(ev.start, delta);
        if (ev.end) ev.end = shiftTimeString(ev.end, delta);
        if (Array.isArray(ev.scenes)) {
          for (const sc of ev.scenes) {
            if (sc.start) sc.start = shiftTimeString(sc.start, delta);
            if (sc.end) sc.end = shiftTimeString(sc.end, delta);
          }
        }
      } else if (ev.kind === 'General Crew Call') {
        ev.start = formatted;
        ev.end = formatted;
      }
    }
  }
  return formatted;
}

function parseCrewCallInstruction(instruction) {
  const text = String(instruction || '').trim();
  // Matches:
  // "change day 2 call time to 8am"
  // "set day 2 crew call to 8:30 AM"
  // "move call time on day 2 to 08:00"
  // "day 2 crew call 8am"
  // "set crew call to 7:30 am"
  const m1 = text.match(/^(?:change|set|move|update|make)?\s*(?:the\s+)?day\s*(\d+)\s+(?:general\s+)?(?:crew\s+)?call(?:\s+time)?\s*(?:to|at|=)?\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i);
  if (m1) {
    const mins = parseTimeToMinutes(m1[2]);
    if (mins != null) return { day: Number(m1[1]), time: formatHHMM(mins), display: m1[2].trim() };
  }
  const m2 = text.match(/^(?:change|set|move|update|make)\s+(?:the\s+)?(?:general\s+)?(?:crew\s+)?call(?:\s+time)?\s+(?:on|for)\s+day\s*(\d+)\s+(?:to|at)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i);
  if (m2) {
    const mins = parseTimeToMinutes(m2[2]);
    if (mins != null) return { day: Number(m2[1]), time: formatHHMM(mins), display: m2[2].trim() };
  }
  const m3 = text.match(/^(?:change|set|move|update|make)\s+(?:the\s+)?(?:all\s+)?(?:general\s+)?(?:crew\s+)?call(?:\s+time)?\s+(?:to|at)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)$/i);
  if (m3) {
    const mins = parseTimeToMinutes(m3[1]);
    if (mins != null) return { day: null, time: formatHHMM(mins), display: m3[1].trim() };
  }
  return null;
}

function applyScheduleEdits(daysInput, infoInput = {}, actions = []) {
  const days = cloneDays(daysInput);
  const info = { ...(infoInput || {}) };
  const applied = [];

  for (const act of Array.isArray(actions) ? actions : []) {
    if (!act || typeof act !== 'object') continue;
    const type = String(act.type || '').trim();

    if (type === 'set_crew_call' && act.time) {
      const rawTime = String(act.time).trim();
      if (act.day != null) {
        const d = days.find(x => Number(x.number) === Number(act.day));
        if (d) {
          const formatted = shiftDayCrewCall(d, rawTime);
          applied.push(`Set Day ${d.number} crew call to ${formatted}`);
        }
      } else {
        const mins = parseTimeToMinutes(rawTime);
        info.call = mins != null ? formatHHMM(mins) : rawTime;
        for (const d of days) {
          shiftDayCrewCall(d, rawTime);
        }
        applied.push(`Set crew call to ${info.call}`);
      }
    } else if (type === 'set_project_title' && act.title) {
      info.title = String(act.title).trim();
      applied.push(`Renamed project to "${info.title}"`);
    } else if (type === 'set_day_date' && act.day != null && act.date) {
      const d = days.find(x => Number(x.number) === Number(act.day));
      if (d) {
        d.date = String(act.date).trim();
        applied.push(`Set Day ${d.number} date to ${d.date}`);
      }
    } else if (type === 'move_scene' && act.scene && act.toDay != null) {
      const targetId = normSceneId(act.scene);
      const toDayNum = Number(act.toDay);
      let movedScene = null;
      for (const d of days) {
        const idx = (d.scenes || []).findIndex(s => normSceneId(s) === targetId);
        if (idx !== -1) {
          movedScene = d.scenes.splice(idx, 1)[0];
          break;
        }
      }
      if (movedScene) {
        let dest = days.find(x => Number(x.number) === toDayNum);
        if (!dest) {
          dest = { number: toDayNum, date: '', scenes: [] };
          days.push(dest);
          days.sort((a, b) => Number(a.number) - Number(b.number));
        }
        dest.scenes = dest.scenes || [];
        let insertIdx = act.position === 'start' ? 0 : dest.scenes.length;
        if (act.afterScene != null) {
          const afterIdx = dest.scenes.findIndex(s => normSceneId(s) === normSceneId(act.afterScene));
          if (afterIdx !== -1) insertIdx = afterIdx + 1;
        } else if (act.beforeScene != null) {
          const beforeIdx = dest.scenes.findIndex(s => normSceneId(s) === normSceneId(act.beforeScene));
          if (beforeIdx !== -1) insertIdx = beforeIdx;
        }
        dest.scenes.splice(insertIdx, 0, movedScene);
        dest.manualOrder = true;
        applied.push(`Moved scene ${normSceneId(movedScene)} to Day ${dest.number}`);
      }
    } else if (type === 'move_frame' && act.frame) {
      const targetFid = String(act.frame || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
      let moved = null;
      for (const d of days) {
        for (const ev of d.events || []) {
          for (const sc of ev.scenes || []) {
            if (!Array.isArray(sc.frames)) continue;
            const idx = sc.frames.findIndex(f => String(f?.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase() === targetFid);
            if (idx !== -1) {
              moved = { frame: sc.frames.splice(idx, 1)[0], sc, d };
              break;
            }
          }
          if (moved) break;
        }
        if (moved) break;
      }
      if (moved) {
        const frames = moved.sc.frames;
        let insertIdx = act.position === 'start' ? 0 : frames.length;
        if (act.beforeFrame) {
          const bf = String(act.beforeFrame).trim().replace(/[.\s]+/g, '-').toUpperCase();
          const bIdx = frames.findIndex(f => String(f?.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase() === bf);
          if (bIdx !== -1) insertIdx = bIdx;
        } else if (act.afterFrame) {
          const af = String(act.afterFrame).trim().replace(/[.\s]+/g, '-').toUpperCase();
          const aIdx = frames.findIndex(f => String(f?.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase() === af);
          if (aIdx !== -1) insertIdx = aIdx + 1;
        } else if (Number.isInteger(act.index)) {
          insertIdx = Math.max(0, Math.min(frames.length, act.index));
        }
        frames.splice(insertIdx, 0, moved.frame);
        moved.d.manualOrder = true;
        applied.push(`Moved frame ${targetFid}`);
      }
    } else if (type === 'swap_scenes' && act.sceneA != null && act.sceneB != null) {
      const idA = normSceneId(act.sceneA);
      const idB = normSceneId(act.sceneB);
      let locA = null;
      let locB = null;
      for (const d of days) {
        for (let i = 0; i < (d.scenes || []).length; i++) {
          const raw = d.scenes[i];
          const sid = normSceneId(typeof raw === 'object' && raw ? (raw.number ?? raw.scene ?? '') : raw);
          if (!locA && sid === idA) locA = { d, i };
          else if (!locB && sid === idB) locB = { d, i };
        }
      }
      if (locA && locB) {
        const tmp = locA.d.scenes[locA.i];
        locA.d.scenes[locA.i] = locB.d.scenes[locB.i];
        locB.d.scenes[locB.i] = tmp;
        applied.push(`Swapped scene ${act.sceneA} and scene ${act.sceneB}`);
      }
    } else if (type === 'swap_days' && act.dayA != null && act.dayB != null) {
      const a = days.find(x => Number(x.number) === Number(act.dayA));
      const b = days.find(x => Number(x.number) === Number(act.dayB));
      if (a && b && a !== b) {
        const tmp = a.scenes;
        a.scenes = b.scenes;
        b.scenes = tmp;
        applied.push(`Swapped Day ${a.number} and Day ${b.number}`);
      }
    } else if (type === 'group_by_location') {
      const targets =
        act.day != null ? days.filter(x => Number(x.number) === Number(act.day)) : days;
      for (const d of targets) {
        const order = [];
        const buckets = new Map();
        for (const s of d.scenes || []) {
          const loc = String(s.location || 'UNKNOWN').trim().toUpperCase();
          if (!buckets.has(loc)) {
            buckets.set(loc, []);
            order.push(loc);
          }
          buckets.get(loc).push(s);
        }
        d.scenes = order.flatMap(loc => buckets.get(loc));
      }
      applied.push(
        act.day != null
          ? `Grouped Day ${act.day} scenes by location`
          : 'Grouped scenes by location'
      );
    } else if (type === 'reorder_locations' && Array.isArray(act.order) && act.order.length) {
      const targets =
        act.day != null ? days.filter(x => Number(x.number) === Number(act.day)) : days;
      const locTokens = (str) =>
        String(str || '')
          .toLowerCase()
          .replace(/\b(?:int\.?|ext\.?|i\/e|the|at|to|in|on|of|and|a|an)\b/g, ' ')
          .replace(/[^a-z0-9]+/g, ' ')
          .trim()
          .split(/\s+/)
          .filter(Boolean);
      const scoreLoc = (actual, wanted) => {
        const a = String(actual || '').toLowerCase();
        const w = String(wanted || '').toLowerCase().trim();
        if (!w) return 0;
        if (a === w) return 100;
        if (a.includes(w) || w.includes(a)) return 80;
        const wt = locTokens(w);
        const at = new Set(locTokens(a));
        if (!wt.length) return 0;
        const hits = wt.filter(t => at.has(t)).length;
        return hits ? Math.round((hits / wt.length) * 60) + hits : 0;
      };
      for (const d of targets) {
        const sceneLocMap = new Map();
        for (const ev of d.events || []) {
          if (!ev || !ev.location) continue;
          for (const sn of ev.sceneNumbers || []) sceneLocMap.set(normSceneId(sn), String(ev.location).trim());
          for (const sc of ev.scenes || []) {
            const sn = normSceneId(sc);
            if (sn) sceneLocMap.set(sn, String(sc.location || ev.location).trim());
          }
        }
        const orderKeys = [];
        const buckets = new Map();
        for (const s of d.scenes || []) {
          const sid = normSceneId(s);
          const rawLoc = (typeof s === 'object' && s && s.location) || sceneLocMap.get(sid) || 'UNKNOWN';
          const key = String(rawLoc).trim().toUpperCase();
          if (!buckets.has(key)) {
            buckets.set(key, { label: String(rawLoc).trim(), items: [] });
            orderKeys.push(key);
          }
          buckets.get(key).items.push(s);
        }
        const remaining = new Set(orderKeys);
        const sortedKeys = [];
        for (const wanted of act.order) {
          let bestKey = null;
          let bestScore = 0;
          for (const key of remaining) {
            const sc = scoreLoc(buckets.get(key).label, wanted);
            if (sc > bestScore) {
              bestScore = sc;
              bestKey = key;
            }
          }
          if (bestKey && bestScore > 0) {
            sortedKeys.push(bestKey);
            remaining.delete(bestKey);
          }
        }
        for (const key of orderKeys) {
          if (remaining.has(key)) sortedKeys.push(key);
        }
        d.scenes = sortedKeys.flatMap(k => buckets.get(k).items);
        d.locations = sortedKeys.map(k => buckets.get(k).label);
      }
      applied.push(
        act.day != null
          ? `Reordered Day ${act.day} locations`
          : 'Reordered locations'
      );
    } else if (type === 'apply_day_plan' && Array.isArray(act.blocks) && act.blocks.length) {
      const targets =
        act.day != null ? days.filter(x => Number(x.number) === Number(act.day)) : days;
      for (const d of targets) {
        const sceneLocMap = new Map();
        const frameToScene = new Map();
        const allFramesOrdered = [];
        for (const ev of d.events || []) {
          if (!ev || !ev.location) continue;
          for (const sn of ev.sceneNumbers || []) sceneLocMap.set(normSceneId(sn), String(ev.location).trim());
          for (const sc of ev.scenes || []) {
            const sn = normSceneId(sc);
            if (sn) sceneLocMap.set(sn, String(sc.location || ev.location).trim());
            for (const fr of sc.frames || []) {
              const fid = String(fr.id || '').trim().toUpperCase();
              if (fid) {
                frameToScene.set(fid, sn);
                allFramesOrdered.push({ id: fid, scene: sn });
              }
            }
          }
        }
        const orderKeys = [];
        const buckets = new Map();
        for (const s of d.scenes || []) {
          const sid = normSceneId(s);
          const rawLoc = (typeof s === 'object' && s && s.location) || sceneLocMap.get(sid) || 'UNKNOWN';
          const key = String(rawLoc).trim().toUpperCase();
          if (!buckets.has(key)) {
            buckets.set(key, { label: String(rawLoc).trim(), items: [] });
            orderKeys.push(key);
          }
          buckets.get(key).items.push(s);
        }
        const remaining = new Set(orderKeys);
        const sortedKeys = [];
        let hasExplicitFrameOrder = false;
        let resolvedLunchLoc = '';

        for (const blk of act.blocks) {
          if (!blk || !blk.location) continue;
          const key = String(blk.location).trim().toUpperCase();
          if (!buckets.has(key)) continue;
          if (remaining.has(key)) {
            sortedKeys.push(key);
            remaining.delete(key);
          }
          if (act.lunchAfterLocation && String(act.lunchAfterLocation).trim().toUpperCase() === key) {
            resolvedLunchLoc = buckets.get(key).label;
          }
          if (Array.isArray(blk.frames) && blk.frames.length) {
            hasExplicitFrameOrder = true;
            const bucket = buckets.get(key);
            const wantedSceneOrder = [];
            const seenWanted = new Set();
            for (const ref of blk.frames) {
              const raw = String(ref || '').trim().toUpperCase();
              if (!raw) continue;
              // Match directly against scene ID in this bucket or across day
              let matchedScene = null;
              if (bucket.items.some(s => normSceneId(s) === raw)) {
                matchedScene = raw;
              } else if (frameToScene.has(raw)) {
                matchedScene = frameToScene.get(raw);
              } else if (/^\d+$/.test(raw)) {
                const fIdx = Number(raw) - 1;
                if (fIdx >= 0 && fIdx < allFramesOrdered.length) {
                  matchedScene = allFramesOrdered[fIdx].scene;
                }
              }
              if (matchedScene && !seenWanted.has(matchedScene)) {
                seenWanted.add(matchedScene);
                wantedSceneOrder.push(matchedScene);
              }
            }
            if (wantedSceneOrder.length) {
              const rank = new Map(wantedSceneOrder.map((id, idx) => [id, idx]));
              bucket.items.sort((a, b) => {
                const ra = rank.has(normSceneId(a)) ? rank.get(normSceneId(a)) : 999999;
                const rb = rank.has(normSceneId(b)) ? rank.get(normSceneId(b)) : 999999;
                return ra - rb;
              });
            }
          }
        }
        for (const key of orderKeys) {
          if (remaining.has(key)) sortedKeys.push(key);
        }
        d.scenes = sortedKeys.flatMap(k => buckets.get(k).items);
        d.locations = sortedKeys.map(k => buckets.get(k).label);
        if (hasExplicitFrameOrder) d.manualOrder = true;
        if (resolvedLunchLoc) d.lunchAfterLocation = resolvedLunchLoc;
      }
      const planDesc = act.blocks
        .map(b => (b.frames && b.frames.length ? `${b.location} (${b.frames.join(', ')})` : b.location))
        .join(' → ');
      applied.push(
        `Applied day plan: ${planDesc}${act.lunchAfterLocation ? ` (Lunch after ${act.lunchAfterLocation})` : ''}`
      );
    } else if (type === 'update_scene_note' && act.scene && act.note != null) {
      const targetId = normSceneId(act.scene);
      for (const d of days) {
        const sc = (d.scenes || []).find(s => normSceneId(s.number) === targetId);
        if (sc) {
          sc.notes = String(act.note).trim();
          applied.push(`Updated note on scene ${sc.number}`);
          break;
        }
      }
    }
  }

  const cleanedDays = days
    .filter(d => Array.isArray(d.scenes) && d.scenes.length > 0)
    .map((d, i) => ({ ...d, number: i + 1 }));

  return { days: cleanedDays, info, applied };
}

function summarizeScheduleForPrompt(days, info) {
  return {
    project: {
      title: info?.title || '',
      call: info?.call || '',
      date: info?.date || ''
    },
    days: (days || []).map(d => {
      const locByScene = new Map();
      for (const ev of d.events || []) {
        if (!ev || !ev.location) continue;
        for (const sn of ev.sceneNumbers || []) locByScene.set(normSceneId(sn), String(ev.location).trim());
        for (const sc of ev.scenes || []) {
          const sn = normSceneId(sc);
          if (sn) locByScene.set(sn, String(sc.location || ev.location).trim());
        }
      }
      return {
        day: d.number,
        date: d.date || '',
        call: d.call || d.timing?.call || '',
        locations: d.locations || [],
        scenes: (d.scenes || []).map(s =>
          typeof s === 'object' && s
            ? {
                scene: s.number ?? s.scene ?? '',
                location: s.location || locByScene.get(normSceneId(s)) || '',
                int_ext: s.int_ext || '',
                day_night: s.day_night || ''
              }
            : {
                scene: String(s ?? ''),
                location: locByScene.get(normSceneId(s)) || '',
                int_ext: '',
                day_night: ''
              }
        )
      };
    })
  };
}

function resolveFrameOrSceneRef(ref, kind, days) {
  const raw = String(ref || '').trim().toUpperCase();
  if (!raw) return null;
  // Build ordered list of all frames across days for 1-based "Frame #N" lookups
  const allFrames = [];
  for (const d of days || []) {
    for (const ev of d.events || []) {
      if (ev.kind !== 'SHOOT') continue;
      for (const sc of ev.scenes || []) {
        const scNum = normSceneId(sc);
        for (const fr of sc.frames || []) {
          allFrames.push({ id: String(fr.id || '').trim().toUpperCase(), scene: scNum, day: d.number });
        }
      }
    }
  }
  const byFrameId = allFrames.find(f => f.id === raw);
  if (byFrameId) return { scene: byFrameId.scene, day: byFrameId.day };
  if (/^frame$/i.test(kind || '') && /^\d+$/.test(raw)) {
    const idx = Number(raw) - 1;
    if (idx >= 0 && idx < allFrames.length) {
      return { scene: allFrames[idx].scene, day: allFrames[idx].day };
    }
  }
  const sceneKey = raw.includes('-') ? raw.split('-')[0] : raw;
  for (const d of days || []) {
    if ((d.scenes || []).some(s => normSceneId(s) === sceneKey)) {
      return { scene: sceneKey, day: d.number };
    }
  }
  return null;
}

function parseMoveSceneOrFrameInstruction(instruction, days) {
  const text = String(instruction || '').trim();
  // 1. "move frame 8-A before/after [frame/scene/shot] 3-B"
  const mRel = text.match(/\b(?:move|put|place|shift)\b.*?\b(scene|frame|shot)s?\s*#?\s*([a-z0-9-]+)\b.*?\b(before|after)\b\s*(?:(scene|frame|shot)s?\s*)?#?\s*([a-z0-9-]+)\b/i);
  if (mRel) {
    const srcKind = mRel[1];
    const srcRef = mRel[2];
    const rel = mRel[3].toLowerCase();
    const dstKind = mRel[4] || srcKind;
    const dstRef = mRel[5];
    const src = resolveFrameOrSceneRef(srcRef, srcKind, days);
    const dst = resolveFrameOrSceneRef(dstRef, dstKind, days);
    if (!src || !dst) return null;
    if (src.scene === dst.scene) {
      return {
        summary: `Moved ${srcKind.toLowerCase()} ${srcRef} ${rel} ${dstRef}`,
        actions: [{
          type: 'move_frame',
          frame: srcRef,
          ...(rel === 'before' ? { beforeFrame: dstRef } : { afterFrame: dstRef })
        }]
      };
    }
    return {
      summary: `Moved ${srcKind.toLowerCase()} ${srcRef} (Scene ${src.scene}) ${rel} ${dstKind.toLowerCase()} ${dstRef} (Scene ${dst.scene})`,
      actions: [{
        type: 'move_scene',
        scene: src.scene,
        toDay: dst.day,
        ...(rel === 'before' ? { beforeScene: dst.scene } : { afterScene: dst.scene })
      }]
    };
  }
  // 2. "move frame 8-A to the start/beginning/top/end/bottom/last"
  const mEdge = text.match(/\b(?:move|put|place|shift)\b.*?\b(scene|frame|shot)s?\s*#?\s*([a-z0-9-]+)\b.*?\b(?:to|at)\s+(?:the\s+)?(start|beginning|top|first|end|bottom|last)\b/i);
  if (mEdge) {
    const src = resolveFrameOrSceneRef(mEdge[2], mEdge[1], days);
    if (!src) return null;
    const pos = /^(?:start|beginning|top|first)$/i.test(mEdge[3]) ? 'start' : 'end';
    return {
      summary: `Moved ${mEdge[1].toLowerCase()} ${mEdge[2]} to ${pos} of Day ${src.day}`,
      actions: [{ type: 'move_scene', scene: src.scene, toDay: src.day, position: pos }]
    };
  }
  // 3. "move frame 8-A to position/spot/# 3"
  const mPos = text.match(/\b(?:move|put|place|shift)\b.*?\b(scene|frame|shot)s?\s*#?\s*([a-z0-9-]+)\b.*?\b(?:to|into)\s+(?:the\s+)?(?:position|spot|slot|place|#)\s*#?\s*(\d+)\b/i);
  if (mPos) {
    const src = resolveFrameOrSceneRef(mPos[2], mPos[1], days);
    if (!src) return null;
    const targetDay = (days || []).find(d => Number(d.number) === Number(src.day));
    const idx = Math.max(0, Number(mPos[3]) - 1);
    const targetScene = targetDay?.scenes?.[idx];
    const targetSceneId = targetScene ? normSceneId(targetScene) : null;
    return {
      summary: `Moved ${mPos[1].toLowerCase()} ${mPos[2]} to position #${mPos[3]}`,
      actions: [{
        type: 'move_scene',
        scene: src.scene,
        toDay: src.day,
        ...(idx === 0 ? { position: 'start' } : targetSceneId && targetSceneId !== src.scene ? { beforeScene: targetSceneId } : { position: 'end' })
      }]
    };
  }
  // 4. "move frame 8-A to day 2"
  const mDay = text.match(/\b(?:move|put|place|shift)\b.*?\b(scene|frame|shot)s?\s*#?\s*([a-z0-9-]+)\b.*?\bto\s+day\s*(\d+)\b/i);
  if (mDay) {
    const src = resolveFrameOrSceneRef(mDay[2], mDay[1], days);
    if (!src) return null;
    const toDay = Number(mDay[3]);
    return {
      summary: `Moved ${mDay[1].toLowerCase()} ${mDay[2]} (Scene ${src.scene}) to Day ${toDay}`,
      actions: [{ type: 'move_scene', scene: src.scene, toDay, position: 'end' }]
    };
  }
  return null;
}

const LOCATION_SYNONYMS = [
  ['street', 'strip', 'walkway', 'sidewalk', 'road', 'alley', 'outside'],
  ['pool', 'day club', 'dayclub', 'poolside', 'cabana'],
  ['casino', 'blackjack', 'gaming', 'floor', 'tables'],
  ['hotel', 'suite', 'hotel suite', 'penthouse', 'room']
];

function matchLocationFromList(segment, allLocs) {
  const seg = String(segment || '').toLowerCase().replace(/\./g, ' ');
  const stop = new Set(['int', 'ext', 'location', 'tbd', 'the', 'and', 'of', 'at', 'in', 'to', 'on', 'a', 'an', 'scene', 'scenes', 'frame', 'frames', 'shot', 'shots', 'day', 'order', 'move', 'into', 'up', 'for', 'start', 'go', 'end']);
  const locCandidates = (loc) => {
    const clean = loc.replace(/^(?:INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|INT\.?|EXT\.?|I\/E)\s*/i, '').trim();
    const phrases = clean.split(/[\/,&-]+/).map(p => p.trim().toLowerCase()).filter(p => p.length >= 3);
    const words = clean.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !stop.has(w));
    return [...new Set([clean.toLowerCase(), ...phrases, ...words])].sort((a, b) => b.length - a.length);
  };
  let bestLoc = null;
  let bestScore = 0;
  for (const loc of allLocs) {
    const cands = locCandidates(loc);
    for (const c of cands) {
      if (seg.includes(c) && c.length * 10 > bestScore) {
        bestScore = c.length * 10;
        bestLoc = loc;
      }
    }
    // Synonym matching (e.g. "street" -> "EXT. LAS VEGAS STRIP / WALKWAY", "pool" -> "EXT. DAY CLUB / POOL")
    const locLower = loc.toLowerCase();
    for (const group of LOCATION_SYNONYMS) {
      const segHas = group.some(term => new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i').test(seg));
      const locHas = group.some(term => new RegExp(`\\b${term.replace(/\s+/g, '\\s+')}\\b`, 'i').test(locLower));
      if (segHas && locHas && 25 > bestScore) {
        bestScore = 25;
        bestLoc = loc;
      }
    }
  }
  return bestLoc;
}

function extractFrameListFromClause(clause) {
  const s = String(clause || '').trim();
  // Match explicit frame/scene/order lists like:
  // "in this order 9a, 9b, 8 at pool"
  // "ext. street frames 3, 5, 4"
  // "casino for frames 19,20,18,17,15,14,16"
  const m =
    s.match(/\b(?:frames?|scenes?|shots?|order)\s*:?\s*([0-9]+[a-z]?(?:-[0-9a-z]+)?(?:\s*,\s*[0-9]+[a-z]?(?:-[0-9a-z]+)?)+)/i) ||
    s.match(/\b([0-9]+[a-z]?(?:-[0-9a-z]+)?(?:\s*,\s*[0-9]+[a-z]?(?:-[0-9a-z]+)?)+)\b/i);
  if (!m) return [];
  return m[1]
    .split(/\s*,\s*/)
    .map(x => x.trim().toUpperCase())
    .filter(Boolean);
}

function parseDirectorDayPlan(instruction, days) {
  const text = String(instruction || '').trim();
  if (!text) return null;
  // Trigger when instruction looks like a sequential day plan (start... then..., break for lunch, frames list, etc.)
  const hasSequenceCue = /\b(?:start|begin|then|break\s+for\s+lunch|lunch\s+break|end\s+(?:the\s+)?day|move\s+(?:to|into|up\s+to)|go\s+to)\b/i.test(text);
  if (!hasSequenceCue) return null;

  const dayMatch = text.match(/\bday\s+(\d+)\b/i);
  const targetDay = dayMatch ? Number(dayMatch[1]) : null;
  const targetDays = targetDay != null ? (days || []).filter(d => Number(d.number) === targetDay) : (days || []);

  const locSet = new Set();
  for (const d of targetDays) {
    for (const l of d.locations || []) if (l) locSet.add(String(l).trim());
    for (const ev of d.events || []) if (ev?.location) locSet.add(String(ev.location).trim());
  }
  const allLocs = [...locSet];
  if (allLocs.length < 2) return null;

  // Split into sequential clauses while keeping comma-separated frame numbers intact
  // Protect "ext." / "int." abbreviations before splitting on sentence periods
  const normalized = text
    .replace(/\b(ext|int)\.\s*/gi, '$1 ')
    .replace(/\s*,\s*(?=(?:then|break\s+for\s+lunch|take\s+lunch|lunch\s+break|end\s+(?:the\s+)?day|move\s+(?:to|into|up\s+to)|go\s+to)\b)/gi, ' | ')
    .replace(/\s*\.\s+/g, ' | ')
    .replace(/\s+\bthen\b\s+/gi, ' | ');

  const clauses = normalized
    .split(/\s*\|\s*/)
    .map(c => c.trim())
    .filter(Boolean);

  if (clauses.length < 2) return null;

  const blocks = [];
  let lunchAfterLocation = null;

  for (const clause of clauses) {
    const isLunch = /\b(?:break\s+for\s+lunch|lunch\s+break|take\s+lunch|have\s+lunch|stop\s+for\s+lunch|^lunch$)\b/i.test(clause);
    if (isLunch) {
      if (blocks.length > 0) {
        lunchAfterLocation = blocks[blocks.length - 1].location;
      }
      continue;
    }
    const loc = matchLocationFromList(clause, allLocs);
    const frames = extractFrameListFromClause(clause);
    if (loc) {
      const existing = blocks.find(b => b.location === loc);
      if (existing) {
        if (frames.length) existing.frames.push(...frames);
      } else {
        blocks.push({ location: loc, frames });
      }
    }
  }

  if (blocks.length < 2) return null;

  const hasExplicitFrames = blocks.some(b => b.frames.length > 0);
  const summaryParts = blocks.map(b =>
    b.frames.length ? `${b.location} (${b.frames.join(', ')})` : b.location
  );
  if (!hasExplicitFrames && !lunchAfterLocation) {
    return {
      summary: `Reordered shooting order: ${blocks.map(b => b.location).join(' → ')}`,
      actions: [
        {
          type: 'reorder_locations',
          ...(targetDay != null ? { day: targetDay } : {}),
          order: blocks.map(b => b.location)
        }
      ]
    };
  }
  return {
    summary: `Reordered day plan: ${summaryParts.join(' → ')}${lunchAfterLocation ? ` · Lunch after ${lunchAfterLocation}` : ''}`,
    actions: [
      {
        type: 'apply_day_plan',
        ...(targetDay != null ? { day: targetDay } : {}),
        blocks,
        ...(lunchAfterLocation ? { lunchAfterLocation } : {})
      }
    ]
  };
}

function parseLocationOrderInstruction(instruction, days) {
  const text = String(instruction || '').trim();
  if (!text) return null;
  const dayMatch = text.match(/\bday\s+(\d+)\b/i);
  const targetDay = dayMatch ? Number(dayMatch[1]) : null;
  const targetDays = targetDay != null ? (days || []).filter(d => Number(d.number) === targetDay) : (days || []);

  const locSet = new Set();
  for (const d of targetDays) {
    for (const l of d.locations || []) if (l) locSet.add(String(l).trim());
    for (const ev of d.events || []) if (ev?.location) locSet.add(String(ev.location).trim());
  }
  const allLocs = [...locSet];
  if (allLocs.length < 2) return null;

  const lower = text.toLowerCase();
  const stop = new Set(['int', 'ext', 'location', 'tbd', 'the', 'and', 'of', 'at', 'in', 'to', 'on', 'a', 'an']);
  const locCandidates = (loc) => {
    const clean = loc.replace(/^(?:INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|INT\.?|EXT\.?|I\/E)\s*/i, '').trim();
    const phrases = clean.split(/[\/,&-]+/).map(p => p.trim().toLowerCase()).filter(p => p.length >= 3);
    const words = clean.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !stop.has(w));
    return [...new Set([clean.toLowerCase(), ...phrases, ...words])].sort((a, b) => b.length - a.length);
  };
  const findLocIn = (segment) => {
    const seg = String(segment || '').toLowerCase();
    let bestLoc = null;
    let bestLen = 0;
    for (const loc of allLocs) {
      for (const c of locCandidates(loc)) {
        if (seg.includes(c) && c.length > bestLen) {
          bestLen = c.length;
          bestLoc = loc;
        }
      }
    }
    return bestLoc;
  };

  // 1. Swap two locations: "switch the pool location with the blackjack table"
  const swapLocMatch = text.match(/\b(?:switch|swap)\s+(.+?)\s+(?:with|and|&)\s+(.+)$/i);
  if (swapLocMatch) {
    const locA = findLocIn(swapLocMatch[1]);
    const locB = findLocIn(swapLocMatch[2]);
    if (locA && locB && locA !== locB) {
      const order = [...allLocs];
      const idxA = order.indexOf(locA);
      const idxB = order.indexOf(locB);
      order[idxA] = locB;
      order[idxB] = locA;
      return {
        day: targetDay,
        order,
        summary: `Swapped ${locA} with ${locB}`
      };
    }
  }

  // 2. Move location before/after another location: "move the pool location to before the las vegas strip"
  const moveRelMatch = text.match(/\b(?:move|put|place|shift)\s+(.+?)\s+(?:to\s+)?(before|after)\s+(.+)$/i);
  if (moveRelMatch) {
    const locA = findLocIn(moveRelMatch[1]);
    const rel = moveRelMatch[2].toLowerCase();
    const locB = findLocIn(moveRelMatch[3]);
    if (locA && locB && locA !== locB) {
      const order = allLocs.filter(l => l !== locA);
      const targetIdx = order.indexOf(locB);
      const insertIdx = rel === 'before' ? targetIdx : targetIdx + 1;
      order.splice(insertIdx, 0, locA);
      return {
        day: targetDay,
        order,
        summary: `Moved ${locA} ${rel} ${locB}`
      };
    }
  }

  // 3. Start / End constraints: "start the day at the pool and end the day ext las vegas strip"
  const startEndMatch = text.match(/\b(?:start|begin)(?:\s+the\s+day)?\s+(?:at|with|in)?\s*(.+?)\s+(?:and\s+)?(?:end|finish|wrap)(?:\s+the\s+day)?\s+(?:at|with|in)?\s*(.+)$/i);
  if (startEndMatch) {
    const startLoc = findLocIn(startEndMatch[1]);
    const endLoc = findLocIn(startEndMatch[2]);
    if (startLoc || endLoc) {
      const middle = allLocs.filter(l => l !== startLoc && l !== endLoc);
      const order = [
        ...(startLoc ? [startLoc] : []),
        ...middle,
        ...(endLoc && endLoc !== startLoc ? [endLoc] : [])
      ];
      return {
        day: targetDay,
        order,
        summary: `Reordered shooting order: ${order.join(' → ')}`
      };
    }
  }

  // 3. General ordered sequence: "start at the day club, then move to the vegas strip, then casino..."
  if (!/\b(?:rearrange|reorder|order|start|begin|end|finish|move\s+to|then\s+(?:go|move|shoot|head|to)|followed\s+by|first.*then)\b/i.test(text)) {
    return null;
  }
  const hits = [];
  for (const loc of allLocs) {
    let bestPos = Infinity;
    for (const c of locCandidates(loc)) {
      const idx = lower.indexOf(c);
      if (idx !== -1 && idx < bestPos) {
        bestPos = idx;
      }
    }
    if (bestPos < Infinity) {
      hits.push({ loc, pos: bestPos });
    }
  }
  if (hits.length < 2) return null;
  hits.sort((a, b) => a.pos - b.pos);
  const order = hits.map(h => h.loc);
  return {
    day: targetDay,
    order,
    summary: `Reordered shooting order: ${order.join(' → ')}`
  };
}

function extractJsonObject(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  if (start === -1) {
    throw new Error('Local model did not return valid JSON.');
  }
  const end = candidate.lastIndexOf('}');
  const slice = end > start ? candidate.slice(start, end + 1) : candidate.slice(start);
  try {
    return JSON.parse(slice);
  } catch {
    // Repair common small-LLM JSON syntax errors (trailing commas, missing commas between objects, truncated arrays)
    let repaired = slice
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/}\s*{/g, '},{');
    try {
      return JSON.parse(repaired);
    } catch {
      const lastObjEnd = repaired.lastIndexOf('}');
      if (lastObjEnd > 0) {
        const truncated = repaired.slice(0, lastObjEnd + 1).replace(/,\s*$/, '');
        const openBraces = (truncated.match(/{/g) || []).length - (truncated.match(/}/g) || []).length;
        const openBrackets = (truncated.match(/\[/g) || []).length - (truncated.match(/\]/g) || []).length;
        const closed = truncated + ']'.repeat(Math.max(0, openBrackets)) + '}'.repeat(Math.max(0, openBraces));
        try {
          return JSON.parse(closed);
        } catch {}
      }
      throw new Error('Local model returned malformed JSON. Try phrasing the direction more concisely.');
    }
  }
}

async function getSession(userDataPath) {
  const modelPath = findInstalledModel(userDataPath);
  if (!modelPath) {
    throw new Error('Local model is not installed yet. Click "Download Local AI" first.');
  }
  const { getLlama, LlamaChatSession } = await import('node-llama-cpp');
  if (!cachedLlama) cachedLlama = await getLlama();
  if (!cachedModel || cachedModelPath !== modelPath) {
    if (cachedModel) await cachedModel.dispose().catch(() => {});
    cachedModel = await cachedLlama.loadModel({ modelPath });
    cachedModelPath = modelPath;
  }
  const context = await cachedModel.createContext({ contextSize: 4096 });
  return {
    context,
    session: new LlamaChatSession({ contextSequence: context.getSequence() })
  };
}

async function interpretScheduleInstruction(userDataPath, instruction, days, info) {
  const callCmd = parseCrewCallInstruction(instruction);
  if (callCmd) {
    return {
      summary: callCmd.day != null
        ? `Set Day ${callCmd.day} crew call to ${callCmd.time}`
        : `Set crew call to ${callCmd.time}`,
      actions: [{ type: 'set_crew_call', ...(callCmd.day != null ? { day: callCmd.day } : {}), time: callCmd.time }]
    };
  }
  const swapMatch = String(instruction || '').trim().match(/^(?:switch|swap)\s+(?:(?:scenes?|frames?|shots?)\s+)?([a-z0-9-]+)\s+(?:and|with|&)\s+(?:(?:scenes?|frames?|shots?)\s+)?([a-z0-9-]+)$/i);
  if (swapMatch) {
    const toSceneId = (val) => {
      const raw = String(val || '').trim().toUpperCase();
      const exists = (days || []).some(d => (d.scenes || []).some(s => normSceneId(s) === raw));
      if (!exists && raw.includes('-')) return raw.split('-')[0];
      return raw;
    };
    const sceneA = toSceneId(swapMatch[1]);
    const sceneB = toSceneId(swapMatch[2]);
    return {
      summary: `Swapped ${swapMatch[1]} and ${swapMatch[2]}`,
      actions: [{ type: 'swap_scenes', sceneA, sceneB }]
    };
  }
  const moveFrameCmd = parseMoveSceneOrFrameInstruction(instruction, days);
  if (moveFrameCmd) {
    return moveFrameCmd;
  }
  const dayPlanCmd = parseDirectorDayPlan(instruction, days);
  if (dayPlanCmd) {
    return dayPlanCmd;
  }
  const locOrderCmd = parseLocationOrderInstruction(instruction, days);
  if (locOrderCmd) {
    return {
      summary: locOrderCmd.summary || `Reordered shooting order: ${locOrderCmd.order.join(' → ')}`,
      actions: [{ type: 'reorder_locations', ...(locOrderCmd.day != null ? { day: locOrderCmd.day } : {}), order: locOrderCmd.order }]
    };
  }
  const { context, session } = await getSession(userDataPath);
  try {
    const summaryJson = JSON.stringify(summarizeScheduleForPrompt(days, info));
    const prompt = [
      'You are FilmBrain\'s expert 1st Assistant Director (1st AD) and commercial/film scheduling assistant.',
      'Apply professional 1st AD production scheduling rules:',
      '- Minimize company moves by grouping all scenes at the same location together.',
      '- Respect the 6-hour meal rule (lunch within 6 hours of General Crew Call to avoid meal penalties).',
      '- Schedule EXT. DAY scenes during daylight hours and INT./EXT. NIGHT scenes at the end of the day (or split to a night shoot).',
      '- Keep total shoot days under 12 hours (Crew Call to Camera Wrap + 30–60m Crew Out).',
      '- Understand references to scenes, storyboard frames/shots (e.g. 2-A, 3-B), and locations (e.g. Pool, Blackjack Table, Vegas Strip).',
      '- Keep scene numbers, location names, and notes cleanly formatted (no broken words or messy spacing).',
      'Convert the user\'s instruction into a JSON object with this exact shape:',
      '{"summary":"short description of changes","actions":[...]}',
      '',
      'Allowed action types:',
      '- {"type":"set_crew_call","time":"7:30 AM","day":1} (omit "day" to apply to all days)',
      '- {"type":"set_project_title","title":"New Title"}',
      '- {"type":"set_day_date","day":1,"date":"2026-05-12"}',
      '- {"type":"move_scene","scene":"9","toDay":2,"afterScene":"35","beforeScene":"17","position":"end"} (use "afterScene" or "beforeScene" for exact placement, or "position":"start"/"end")',
      '- {"type":"swap_scenes","sceneA":"15","sceneB":"10"}',
      '- {"type":"swap_days","dayA":1,"dayB":2}',
      '- {"type":"group_by_location","day":1} (omit "day" to group all days)',
      '- {"type":"reorder_locations","day":1,"order":["EXT. DAY CLUB / POOL","EXT. LAS VEGAS STRIP / WALKWAY"]} (use this to rearrange location shooting order)',
      '- {"type":"apply_day_plan","day":1,"blocks":[{"location":"EXT. DAY CLUB / POOL","frames":["9A","9B","8"]},{"location":"EXT. STREET","frames":["3","5","4"]}],"lunchAfterLocation":"INT. CASINO"} (use this when the director gives a step-by-step day order with specific frames and/or a lunch break)',
      '- {"type":"update_scene_note","scene":"9","note":"Bring extra batteries"}',
      '',
      'Examples of how the director speaks:',
      'Input: "start the day in this order 9a, 9b, 8 at pool, then move to ext. street frames 3, 5, 4. then move into casino for frames 19,20,18,17,15,14,16, then break for lunch."',
      'Output: {"summary":"Set shooting order: Pool (9A, 9B, 8) -> Street (3, 5, 4) -> Casino (19, 20, 18, 17, 15, 14, 16) -> Lunch","actions":[{"type":"apply_day_plan","blocks":[{"location":"EXT. DAY CLUB / POOL","frames":["9A","9B","8"]},{"location":"EXT. STREET","frames":["3","5","4"]},{"location":"INT. CASINO","frames":["19","20","18","17","15","14","16"]}],"lunchAfterLocation":"INT. CASINO"}]}',
      'Input: "start day at the ext day club, then move to ext.street scene, then move to int. casino, break for lunch. move up to hotel suite."',
      'Output: {"summary":"Set shooting order: Day Club -> Street -> Casino -> Lunch -> Hotel Suite","actions":[{"type":"apply_day_plan","blocks":[{"location":"EXT. DAY CLUB / POOL","frames":[]},{"location":"EXT. STREET","frames":[]},{"location":"INT. CASINO","frames":[]},{"location":"INT. HOTEL SUITE","frames":[]}],"lunchAfterLocation":"INT. CASINO"}]}',
      'Input: "start at pool, then go to street, then move to casino, end day in hotel suite."',
      'Output: {"summary":"Set shooting order: Pool -> Street -> Casino -> Hotel Suite","actions":[{"type":"apply_day_plan","blocks":[{"location":"EXT. DAY CLUB / POOL","frames":[]},{"location":"EXT. STREET","frames":[]},{"location":"INT. CASINO","frames":[]},{"location":"INT. HOTEL SUITE","frames":[]}]}]}',
      '',
      'Return ONLY valid JSON. Do not include any extra text.',
      '',
      `Current schedule: ${summaryJson}`,
      `User instruction: ${instruction}`
    ].join('\n');

    const response = await session.prompt(prompt, {
      temperature: 0.1,
      maxTokens: 1200
    });
    const parsed = extractJsonObject(response);
    return {
      summary: String(parsed.summary || 'Applied schedule edits'),
      actions: Array.isArray(parsed.actions) ? parsed.actions : []
    };
  } finally {
    await context.dispose().catch(() => {});
  }
}

async function matchPanelsWithVision(panels, scenes) {
  const withImages = panels.map((p, i) => ({ ...p, index: i })).filter(p => p.dataUrl);
  if (!withImages.length) return null;
  const url = process.env.FILMBRAIN_VISION_URL || 'http://127.0.0.1:11434/v1/chat/completions';
  const model = process.env.FILMBRAIN_VISION_MODEL || 'qwen2.5vl';
  const allMatches = [];
  const usedScenes = new Set();
  const batchSize = 4;

  for (let i = 0; i < withImages.length; i += batchSize) {
    const batch = withImages.slice(i, i + batchSize);
    const remainingScenes = scenes
      .filter(s => !usedScenes.has(String(s.number || '').trim().toUpperCase()))
      .map(s => ({ number: s.number, location: s.location || '', description: String(s.description || s.heading || '').slice(0, 140) }));
    if (!remainingScenes.length) break;

    const content = [
      { type: 'text', text: `Match each storyboard panel image (labeled by panelIndex) to the best matching scene number. Each scene can only be matched once.\nReturn ONLY valid JSON: {"matches":[{"panelIndex":0,"scene":"9-1"}]}\nScenes: ${JSON.stringify(remainingScenes)}` },
      ...batch.flatMap(p => [
        { type: 'text', text: `panelIndex ${p.index}${p.shotId ? ` (shotId: ${p.shotId})` : ''}${p.caption ? ` (caption: ${p.caption})` : ''}:` },
        { type: 'image_url', image_url: { url: p.dataUrl } }
      ])
    ];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, temperature: 0.1, max_tokens: 800, messages: [{ role: 'user', content }] }),
        signal: AbortSignal.timeout(30000)
      });
      if (!res.ok) return allMatches.length ? allMatches : null;
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content || '';
      const parsed = extractJsonObject(text);
      if (Array.isArray(parsed.matches)) {
        for (const m of parsed.matches) {
          const scKey = String(m.scene || '').trim().toUpperCase();
          if (scKey && !usedScenes.has(scKey)) {
            usedScenes.add(scKey);
            allMatches.push(m);
          }
        }
      }
    } catch {
      if (i === 0) return null;
      break;
    }
  }
  return allMatches.length ? allMatches : null;
}

async function matchPanelsWithLlm(userDataPath, panels, scenes, options = {}) {
  if (!panels?.length || !scenes?.length) return null;
  // Tier 2A: Gemini 2.5 Flash Holistic Vision (Two-Pass Describe -> Align -> Self-Verify + Correction Memory)
  if (options.geminiApiKey) {
    try {
      const { matchPanelsWithGemini } = require('./vision_matcher');
      const geminiMatches = await matchPanelsWithGemini(options.geminiApiKey, panels, scenes, {
        memoryExamples: options.memoryExamples || []
      });
      if (geminiMatches?.length) return geminiMatches;
    } catch (e) {
      console.warn('[FilmBrain] Gemini Vision fallback:', e.message);
    }
  }
  // Tier 2B: Local Ollama Vision (if installed and running at 127.0.0.1:11434)
  const visionMatches = await matchPanelsWithVision(panels, scenes);
  if (visionMatches?.length) return visionMatches;
  // Tier 2C: Local 4-Signal CLIP Fusion (0$ offline)
  try {
    const { matchPanelsWithClip } = require('./clip_matcher');
    const clipMatches = await matchPanelsWithClip(userDataPath, panels, scenes);
    if (clipMatches?.length) return clipMatches;
  } catch {}
  if (!findInstalledModel(userDataPath)) return null;
  const { context, session } = await getSession(userDataPath);
  try {
    const panelList = panels.map((p, i) => ({
      index: i,
      shotId: p.shotId || '',
      caption: p.caption || ''
    }));
    const sceneList = scenes.map(s => ({
      number: s.number,
      location: s.location || '',
      description: String(s.description || s.heading || '').slice(0, 140)
    }));
    const prompt = [
      'Match each storyboard panel to the best matching scene number.',
      'Return ONLY valid JSON: {"matches":[{"panelIndex":0,"scene":"9-1"}]}',
      `Panels: ${JSON.stringify(panelList)}`,
      `Scenes: ${JSON.stringify(sceneList)}`
    ].join('\n');
    const response = await session.prompt(prompt, { temperature: 0.1, maxTokens: 500 });
    const parsed = extractJsonObject(response);
    return Array.isArray(parsed.matches) ? parsed.matches : null;
  } catch {
    return null;
  } finally {
    await context.dispose().catch(() => {});
  }
}

module.exports = {
  DEFAULT_MODEL_NAME,
  getModelStatus,
  downloadDefaultModel,
  applyScheduleEdits,
  interpretScheduleInstruction,
  parseCrewCallInstruction,
  parseDirectorDayPlan,
  parseTimeToMinutes,
  formatHHMM,
  matchPanelsWithLlm,
  extractJsonObject
};
