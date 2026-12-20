// Shot-size classification and ordering for cinematography scheduling.
// Default mode is 'wide-to-tight' (establishing/wide -> medium -> close-up/insert).
// Inverse mode is 'tight-to-wide' (insert/ECU -> close-up -> medium -> wide).

const SHOT_SIZE_TIERS = [
  {
    rank: 1,
    code: 'EWS',
    label: 'Extreme Wide / Establishing',
    patterns: [
      /\b(?:EWS|ELS|XWS|XLS)\b/i,
      /\bextreme\s+(?:wide|long)(?:\s+shot)?\b/i,
      /\b(?:wide\s+)?est(?:ablishing)?(?:\s+shot)?\b/i,
      /\b(?:aerial|drone|helicopter|bird'?s[- ]eye|overhead|top[- ]down)\b/i,
      /\b(?:master\s+wide|panoramic|vista|cityscape|skyline|full\s+room|geography)\b/i,
    ],
  },
  {
    rank: 2,
    code: 'WS',
    label: 'Wide / Master',
    patterns: [
      /\b(?:WS|LS|FS)\b/i,
      /\bwide(?:\s+angle|\s+shot|\s+master)?\b/i,
      /\blong\s+shot\b/i,
      /\bmaster(?:\s+shot)?\b/i,
      /\bfull(?:\s+body|\s+length|\s+figure)?\s+shot\b/i,
      /\bhead[- ]to[- ]toe\b/i,
      /\b(?:group|three|3)[- ]shot\b/i,
      /\b(?:tracking|dolly|steadi(?:cam)?|crane)\s+wide\b/i,
    ],
  },
  {
    rank: 3,
    code: 'MWS',
    label: 'Medium Wide',
    patterns: [
      /\b(?:MWS|MLS|MFS)\b/i,
      /\bmedium\s+(?:wide|long|full)(?:\s+shot)?\b/i,
      /\b(?:cowboy|american|three[- ]quarter|3\/4|knees[- ]up)(?:\s+shot)?\b/i,
    ],
  },
  {
    rank: 4,
    code: 'MS',
    label: 'Medium / OTS',
    patterns: [
      /\b(?:MS|OTS|POV)\b/i,
      /\bmedium\s+shot\b/i,
      /\bmid[- ]shot\b/i,
      /\bwaist(?:[- ]up|\s+shot)\b/i,
      /\bover[- ]the[- ]shoulder\b/i,
      /\bdirty\s+single\b/i,
      /\b(?:two|2)[- ]shot\b/i,
      /\bmedium\b/i,
    ],
  },
  {
    rank: 5,
    code: 'MCU',
    label: 'Medium Close-Up',
    patterns: [
      /\b(?:MCU|MT)\b/i,
      /\bmedium\s+close[- ]?up\b/i,
      /\bmed\.?\s+close[- ]?up\b/i,
      /\bmed(?:ium)?\.?\s+tight\b/i,
      /\b(?:chest[- ]up|chest\s+shot|head\s+and\s+shoulders|shoulders[- ]up|bust\s+shot)\b/i,
    ],
  },
  {
    rank: 6,
    code: 'CU',
    label: 'Close-Up / Tight',
    patterns: [
      /\bCU\b/i,
      /\bclose[- ]?up\b/i,
      /\bclose\s+on\b/i,
      /\btight(?:er|\s+shot|\s+single|\s+on|\s+frame)?\b/i,
      /\bclean\s+single\b/i,
      /\b(?:single|face|profile|reaction|hero|product|pack|beauty)\s+shot\b/i,
    ],
  },
  {
    rank: 7,
    code: 'ECU',
    label: 'Extreme Close-Up / Insert',
    patterns: [
      /\b(?:ECU|XCU|BCU)\b/i,
      /\b(?:extreme|big)\s+close[- ]?up\b/i,
      /\b(?:insert|detail|macro|choker|tabletop|cutaway)(?:\s+shot)?\b/i,
      /\b(?:eyes|hands|fingers|logo|label|phone\s+screen|watch)\s+(?:insert|detail|close[- ]?up)\b/i,
    ],
  },
];

// Check more specific multi-word patterns before shorter ones (e.g. "medium close-up" before "medium" or "close-up").
const DETECTION_ORDER = [
  SHOT_SIZE_TIERS[6], // ECU / Extreme Close-Up / Insert
  SHOT_SIZE_TIERS[4], // MCU / Medium Close-Up
  SHOT_SIZE_TIERS[2], // MWS / Medium Wide
  SHOT_SIZE_TIERS[0], // EWS / Extreme Wide / Establishing
  SHOT_SIZE_TIERS[5], // CU / Close-Up / Tight
  SHOT_SIZE_TIERS[1], // WS / Wide / Master / Full
  SHOT_SIZE_TIERS[3], // MS / Medium / OTS
];

function normalizeShotOrder(order) {
  return String(order || '').toLowerCase() === 'tight-to-wide' ? 'tight-to-wide' : 'wide-to-tight';
}

function tierByRank(rank) {
  return SHOT_SIZE_TIERS.find((t) => t.rank === rank) || null;
}

function classifyShotSize(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  for (const tier of DETECTION_ORDER) {
    for (const pattern of tier.patterns) {
      if (pattern.test(raw)) {
        return { rank: tier.rank, code: tier.code, label: tier.label };
      }
    }
  }
  return null;
}

function textForFrame(frame) {
  if (!frame || typeof frame !== 'object') return String(frame || '');
  return [
    frame.shotType,
    frame.shotSize,
    frame.type,
    frame.frame,
    frame.description,
    frame.caption,
    frame.notes,
    ...(Array.isArray(frame.requirements) ? frame.requirements : []),
  ]
    .filter(Boolean)
    .join(' ');
}

function frameShotInfo(frame) {
  if (frame && typeof frame.shotSizeRank === 'number') {
    const tier = tierByRank(frame.shotSizeRank);
    return {
      rank: frame.shotSizeRank,
      code: frame.shotType || tier?.code || '',
      label: frame.shotSize || tier?.label || '',
    };
  }
  return classifyShotSize(textForFrame(frame));
}

function sortFramesByShotSize(frames, order = 'wide-to-tight') {
  if (!Array.isArray(frames) || frames.length <= 1) return Array.isArray(frames) ? [...frames] : [];
  const mode = normalizeShotOrder(order);
  const decorated = frames.map((frame, index) => {
    const origIdx = typeof frame?._origIdx === 'number' ? frame._origIdx : index;
    const info = frameShotInfo(frame);
    return {
      frame,
      origIdx,
      rank: info ? info.rank : null,
      code: info ? info.code : null,
      label: info ? info.label : null,
    };
  });

  if (!decorated.some((d) => d.rank !== null)) {
    decorated.sort((a, b) => (mode === 'tight-to-wide' ? b.origIdx - a.origIdx : a.origIdx - b.origIdx));
    return decorated.map((d) => ({ ...d.frame, _origIdx: d.origIdx }));
  }

  decorated.sort((a, b) => {
    if (a.rank === null && b.rank === null) return mode === 'tight-to-wide' ? b.origIdx - a.origIdx : a.origIdx - b.origIdx;
    if (a.rank === null) return 1;
    if (b.rank === null) return -1;
    const diff = mode === 'tight-to-wide' ? b.rank - a.rank : a.rank - b.rank;
    return diff !== 0 ? diff : a.origIdx - b.origIdx;
  });

  return decorated.map((d) => ({
    ...d.frame,
    _origIdx: d.origIdx,
    ...(d.rank != null ? { shotSizeRank: d.rank } : {}),
    ...(d.code && !d.frame.shotType ? { shotType: d.code } : {}),
    ...(d.label ? { shotSize: d.label } : {}),
  }));
}

function baseSceneKey(scene) {
  const num = String(scene?.number ?? scene?.scene ?? '').trim();
  const m = num.match(/^(\d+)/);
  return m ? m[1] : num.toUpperCase();
}

function sceneShotStats(scene, order = 'wide-to-tight') {
  const mode = normalizeShotOrder(order);
  const frameRanks = (Array.isArray(scene?.frames) ? scene.frames : [])
    .map((f) => frameShotInfo(f)?.rank)
    .filter((r) => r != null);
  if (frameRanks.length) {
    const primary = mode === 'tight-to-wide' ? Math.max(...frameRanks) : Math.min(...frameRanks);
    const avg = frameRanks.reduce((sum, r) => sum + r, 0) / frameRanks.length;
    return { primary, avg };
  }
  const own = classifyShotSize(
    [scene?.heading, scene?.description, typeof scene?.body === 'string' ? scene.body : ''].filter(Boolean).join(' ')
  );
  return own ? { primary: own.rank, avg: own.rank } : null;
}

function applyShotOrderToScenes(scenes, order = 'wide-to-tight') {
  if (!Array.isArray(scenes)) return [];
  const mode = normalizeShotOrder(order);
  const withOrderedFrames = scenes.map((scene, idx) => {
    if (!scene || typeof scene !== 'object') return scene;
    const origSceneIdx = typeof scene._origSceneIdx === 'number' ? scene._origSceneIdx : idx;
    const orderedFrames = Array.isArray(scene.frames) ? sortFramesByShotSize(scene.frames, mode) : scene.frames;
    return {
      ...scene,
      _origSceneIdx: origSceneIdx,
      frames: orderedFrames,
      shotOrder: mode,
    };
  });

  if (withOrderedFrames.length <= 1) return withOrderedFrames;

  const decorated = withOrderedFrames.map((sc, idx) => {
    const stats = sceneShotStats(sc, mode);
    return {
      sc,
      origIdx: typeof sc?._origSceneIdx === 'number' ? sc._origSceneIdx : idx,
      rank: stats ? stats.primary : null,
      avg: stats ? stats.avg : null,
    };
  });

  if (!decorated.some((d) => d.rank !== null)) {
    decorated.sort((a, b) => (mode === 'tight-to-wide' ? b.origIdx - a.origIdx : a.origIdx - b.origIdx));
    return decorated.map((d) => d.sc);
  }

  decorated.sort((a, b) => {
    if (a.rank === null && b.rank === null) return mode === 'tight-to-wide' ? b.origIdx - a.origIdx : a.origIdx - b.origIdx;
    if (a.rank === null) return 1;
    if (b.rank === null) return -1;
    const diff = mode === 'tight-to-wide' ? b.rank - a.rank : a.rank - b.rank;
    if (diff !== 0) return diff;
    const avgDiff = mode === 'tight-to-wide' ? b.avg - a.avg : a.avg - b.avg;
    if (Math.abs(avgDiff) > 0.001) return avgDiff;
    return a.origIdx - b.origIdx;
  });

  return decorated.map((d) => d.sc);
}

module.exports = {
  SHOT_SIZE_TIERS,
  normalizeShotOrder,
  classifyShotSize,
  frameShotInfo,
  sortFramesByShotSize,
  applyShotOrderToScenes,
};
