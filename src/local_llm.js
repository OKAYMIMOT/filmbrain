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
        applied.push(`Moved scene ${normSceneId(movedScene)} to Day ${dest.number}`);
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
    days: (days || []).map(d => ({
      day: d.number,
      date: d.date || '',
      call: d.call || d.timing?.call || '',
      scenes: (d.scenes || []).map(s =>
        typeof s === 'object' && s
          ? {
              scene: s.number ?? s.scene ?? '',
              location: s.location || '',
              int_ext: s.int_ext || '',
              day_night: s.day_night || ''
            }
          : { scene: String(s ?? ''), location: '', int_ext: '', day_night: '' }
      )
    }))
  };
}

function extractJsonObject(raw) {
  const text = String(raw || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('Local model did not return valid JSON.');
  }
  return JSON.parse(candidate.slice(start, end + 1));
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
  const swapMatch = String(instruction || '').trim().match(/^(?:switch|swap)\s+(?:scenes?\s+)?([a-z0-9-]+)\s+(?:and|with|&)\s+(?:scenes?\s+)?([a-z0-9-]+)$/i);
  if (swapMatch) {
    return {
      summary: `Swapped scene ${swapMatch[1]} and scene ${swapMatch[2]}`,
      actions: [{ type: 'swap_scenes', sceneA: swapMatch[1], sceneB: swapMatch[2] }]
    };
  }
  const { context, session } = await getSession(userDataPath);
  try {
    const summaryJson = JSON.stringify(summarizeScheduleForPrompt(days, info));
    const prompt = [
      'You are FilmBrain\'s expert 1st AD and scheduling assistant.',
      'Your job is to keep the shooting schedule clean, well-formatted, and logically timed:',
      '- Group scenes by location when possible to minimize company moves and save time.',
      '- Respect day/night transitions, crew call times, and total shoot-day hours.',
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
      '- {"type":"update_scene_note","scene":"9","note":"Bring extra batteries"}',
      '',
      'Return ONLY valid JSON. Do not include any extra text.',
      '',
      `Current schedule: ${summaryJson}`,
      `User instruction: ${instruction}`
    ].join('\n');

    const response = await session.prompt(prompt, {
      temperature: 0.1,
      maxTokens: 700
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
  parseTimeToMinutes,
  formatHHMM,
  matchPanelsWithLlm,
  extractJsonObject
};
