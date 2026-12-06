(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.FilmBrainRop = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ORDINALS = {
    ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5,
    SIX: 6, SEVEN: 7, EIGHT: 8, NINE: 9, TEN: 10,
  };
  const TIME_PATTERN = /(^|[^\d])(\d{1,2})(?::(\d{2}))?\s*(AM|PM|A|P)?(?=$|[^\w])/gi;
  const SHOT_PATTERN = /^\s*(\d{1,3}[A-Z]?[-.]\d{1,3}[A-Z]?)\s*$/i;

  function text(value) {
    return value == null ? '' : String(value).trim();
  }

  function dayNumber(value) {
    const match = text(value).match(/\b(?:DAY\s*)?(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|\d+)\b/i);
    if (!match) return null;
    return Number(ORDINALS[match[1].toUpperCase()] || match[1]) || null;
  }

  function shotIds(value) {
    return text(value).split(/\r?\n/).map((part) => part.match(SHOT_PATTERN)?.[1].replace('.', '-').toUpperCase()).filter(Boolean);
  }

  function mapImageAnchorsToShotIds(rows, anchorRows) {
    const offsets = new Map();
    return anchorRows.map((anchorRow) => {
      let idRow = -1;
      let ids = [];
      for (let row = Math.min(anchorRow, rows.length - 1); row >= 0 && !ids.length; row--) {
        ids = shotIds(rows[row]?.[0]);
        if (ids.length) idRow = row;
      }
      if (idRow < 0) return '';
      const offset = offsets.get(idRow) || 0;
      const id = ids[offset] || '';
      if (id) offsets.set(idRow, offset + 1);
      return id;
    });
  }

  function shotId(value) {
    return shotIds(value)[0] || '';
  }

  function frameImageFileName(value, extension = 'png') {
    const ids = shotIds(value);
    if (ids.length !== 1) throw new Error('A single scene-shot ID is required for an image filename.');
    const format = String(extension).toLowerCase();
    if (!['png', 'jpg', 'jpeg'].includes(format)) throw new Error(`Unsupported storyboard image extension: .${format}`);
    return `${ids[0]}.${format === 'jpeg' ? 'jpg' : format}`;
  }

  function timeValue(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      const time = `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
      return { start: time, end: time };
    }
    if (typeof value === 'number' && value >= 0 && value < 1) {
      const minutes = Math.round(value * 1440) % 1440;
      const time = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      return { start: time, end: time };
    }

    const input = text(value);
    const matches = [...input.matchAll(TIME_PATTERN)];
    if (!matches.length) return null;
    const convert = (match) => {
      let hour = Number(match[2]);
      const minute = Number(match[3] || 0);
      const suffix = (match[4] || '').toUpperCase();
      if (minute > 59 || (suffix && (hour < 1 || hour > 12)) || (!suffix && hour > 23)) return null;
      if (suffix === 'A' || suffix === 'AM') hour %= 12;
      if (suffix === 'P' || suffix === 'PM') hour = (hour % 12) + 12;
      return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    };
    const start = convert(matches[0]);
    const end = matches.length > 1 ? convert(matches[1]) : start;
    return start && end ? { start, end } : null;
  }

  function dateValue(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
    }
    if (typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 2958465) {
      return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000).toISOString().slice(0, 10);
    }
    const input = text(value);
    const iso = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    const us = input.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
    if (!us) return null;
    const year = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${year}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  }

  function eventKind(row) {
    const label = text(row[5]).toUpperCase();
    const title = text(row[0]).toUpperCase();
    if (/^COMPANY\s+MOVE\b/.test(title) || label === 'COMPANY MOVE') return 'Company Move';
    const kinds = {
      SET: 'SET',
      SHOOT: 'SHOOT',
      'PRODUCTION CALL': 'Production Call',
      'BREAKFAST RTS': 'Breakfast RTS',
      'GENERAL CREW CALL': 'General Crew Call',
      LUNCH: 'Lunch',
      'CAMERA WRAP': 'Camera Wrap',
      'CREW OUT': 'Crew Out',
    };
    return kinds[label] || null;
  }

  function eventLocation(label) {
    return text(label)
      .replace(/\s*[·|]\s*SCENES?\b.*$/i, '')
      .replace(/^COMPANY\s+MOVE\s*[·:–-]?\s*/i, '')
      .trim();
  }

  function eventSceneNumbers(label) {
    const list = text(label).match(/\bSCENES?\b(.*)$/i)?.[1];
    if (!list) return [];
    return [...list.matchAll(/\b(\d{1,3}[A-Z]?)\b/gi)].map((match) => match[1].toUpperCase());
  }

  function parseEvent(row) {
    const kind = eventKind(row);
    if (!kind) return null;
    const clock = timeValue(row[4]);
    const label = text(row[0]);
    return {
      kind,
      start: clock?.start || null,
      end: clock?.end || null,
      rawTime: text(row[4]) || null,
      location: ['SET', 'SHOOT', 'Company Move'].includes(kind) ? eventLocation(label) : '',
      sceneNumbers: eventSceneNumbers(label),
      shotIds: [],
    };
  }

  function parseSheet(rows, sheetName, fallbackDay) {
    let number = dayNumber(sheetName);
    let date = null;
    let weekday = '';
    for (const row of rows.slice(0, 6)) {
      const first = text(row[0]).toUpperCase();
      if (first === 'DATE:') date = dateValue(row[1]) || text(row[1]) || null;
      if (first === 'DAY:' && !number) number = dayNumber(row[1]);
      if (first === 'DAY:' && !weekday) weekday = text(row[1]);
      if (!number && /\bDAY\b/i.test(first)) number = dayNumber(first);
    }
    number ||= fallbackDay;

    const shots = [];
    const events = [];
    let activeShoot = null;
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex] || [];
      const event = parseEvent(row);
      if (event) {
        events.push(event);
        activeShoot = event.kind === 'SHOOT' ? event : null;
        continue;
      }

      const ids = shotIds(row[0]);
      if (!ids.length) continue;
      const block = [row];
      let end = rowIndex + 1;
      while (end < rows.length && !eventKind(rows[end] || []) && !shotIds(rows[end]?.[0]).length) {
        block.push(rows[end]);
        end++;
      }
      const flat = (column) => block.map((item) => text(item[column])).filter(Boolean);
      const descriptions = flat(2);
      const heading = descriptions.find((value) => /^(?:INT|EXT|I\/E)\b/i.test(value)) || descriptions[0] || '';
      const slug = heading.replace(/^(?:INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|INT\.?|EXT\.?|I\/E)\s*/i, '');
      const tod = slug.match(/\b(MORNING|DAY|AFTERNOON|EVENING|NIGHT|DAWN|DUSK|SUNSET|POST-GAME)\b/i)?.[1] || '';
      const location = slug.replace(/\s*[-–]\s*(?:MORNING|DAY|AFTERNOON|EVENING|NIGHT|DAWN|DUSK|SUNSET|POST-GAME).*$/i, '').trim() || 'Location TBD';
      for (const id of ids) {
        shots.push({
          id,
          day: number,
          description: heading,
          location,
          tod,
          cast: flat(3).join('\n'),
          frame: flat(1).join('\n'),
          requirements: flat(5).join('\n'),
        });
      }
      if (activeShoot) activeShoot.shotIds.push(...ids);
      rowIndex = end - 1;
    }

    return {
      number,
      name: text(sheetName),
      date,
      weekday,
      shots,
      events,
      hasSchedule: events.some((event) => ['SET', 'SHOOT'].includes(event.kind)),
    };
  }

  function pdfLines(items) {
    const sorted = (items || [])
      .map((item) => ({ text: text(item.text), x: Number(item.x), y: Number(item.y) }))
      .filter((item) => item.text && Number.isFinite(item.x) && Number.isFinite(item.y))
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of sorted) {
      let line = lines[lines.length - 1];
      if (!line || Math.abs(line.y - item.y) > 1.2) {
        line = { y: item.y, items: [] };
        lines.push(line);
      }
      line.items.push(item);
    }
    return lines;
  }

  function pdfLineText(line) {
    return line.items.map((item) => item.text).join(' ').replace(/\s+/g, ' ').trim();
  }

  function pdfCellText(line, min, max) {
    return line.items
      .filter((item) => item.x >= min && item.x < max)
      .map((item) => item.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pdfSceneNumbers(value) {
    return text(value)
      .split(/[,;/]/)
      .map((part) => {
        const match = part.trim().match(/^([A-Z]{1,6})\.?\s*(\d{1,3}[A-Z]?)$/i);
        return match ? `${match[1].toUpperCase()}${match[2].toUpperCase()}` : part.trim().toUpperCase();
      })
      .filter((part) => /^(?:[A-Z]{1,6})?\d{1,3}[A-Z]?$/.test(part));
  }

  function pdfScheduleLayout(lines) {
    const header = lines.find((line) => {
      const labels = line.items.map((item) => item.text.toUpperCase());
      return ['FRAMES', 'SCENE DESCRIPTION', 'CAST', 'TIMES', 'SCENE REQUIREMENTS']
        .every((label) => labels.some((value) => value.includes(label)));
    });
    if (!header) return null;
    const anchor = (label) => header.items.find((item) => item.text.toUpperCase().includes(label))?.x;
    const frames = anchor('FRAMES');
    const description = anchor('SCENE DESCRIPTION');
    const cast = anchor('CAST');
    const times = anchor('TIMES');
    const requirements = anchor('SCENE REQUIREMENTS');
    const frameEnd = Number.isFinite(frames) && Number.isFinite(description)
      ? (frames + description) / 2
      : 140;
    const castStart = Number.isFinite(cast) ? cast - 20 : 410;
    const eventLabelX = lines
      .flatMap((line) => line.items)
      .filter((item) => /^(?:SET|SHOOT)$/i.test(item.text))
      .map((item) => item.x)
      .sort((a, b) => a - b)[0];
    const requirementsStart = Number.isFinite(eventLabelX)
      ? eventLabelX
      : Number.isFinite(times) && Number.isFinite(requirements)
        ? times + (requirements - times) / 3
        : 534;
    const timeStart = Number.isFinite(times) ? times - 25 : 468;
    return { header, frameEnd, castStart, timeStart, requirementsStart };
  }

  function pdfValueAfter(line, label) {
    const index = line.items.findIndex((item) => item.text.toUpperCase().startsWith(`${label}:`));
    if (index < 0) return '';
    const item = line.items[index].text.replace(new RegExp(`^${label}:`, 'i'), '').trim();
    return item || line.items[index + 1]?.text || '';
  }

  function appendPdfValue(target, key, value) {
    if (!value) return;
    const existing = text(target[key]).split('\n');
    if (!existing.includes(value)) target[key] = [...existing.filter(Boolean), value].join('\n');
  }

  function appendPdfScene(scene, cells) {
    if (cells.frame && scene.frames[0]) appendPdfValue(scene.frames[0], 'frame', cells.frame);
    for (const character of text(cells.cast).split('\n').map((value) => value.trim()).filter(Boolean)) {
      if (!/^BG\s*x?\d/i.test(character) && !scene.characters.includes(character)) scene.characters.push(character);
    }
    for (const requirement of text(cells.requirements).split('\n').map((value) => value.trim()).filter(Boolean)) {
      if (!scene.requirements.includes(requirement)) scene.requirements.push(requirement);
    }
  }

  function pdfLineClock(line, layout) {
    const timeCell = line.items
      .filter((item) => item.x >= layout.timeStart && item.x < layout.requirementsStart)
      .map((item) => item.text)
      .join(' ');
    const timeCellValue = timeValue(timeCell);
    if (timeCellValue) return { value: timeCellValue, raw: timeCell };
    const explicitTime = line.items.find((item) => /(?:\d{1,2}:\d{2}|\d{1,2}\s*(?:AM|PM|A|P)\b)/i.test(item.text));
    return explicitTime ? { value: timeValue(explicitTime.text), raw: explicitTime.text } : { value: null, raw: null };
  }

  function parseSchedulePdf(pages) {
    const days = [];
    let currentDay = null;
    let currentLayout = null;
    let activeShoot = null;
    let currentScenes = [];
    let currentSetTitle = '';
    let pendingScene = { frame: [], cast: [], requirements: [] };
    let recognized = false;

    function resetPendingScene() {
      pendingScene = { frame: [], cast: [], requirements: [] };
    }

    function pendingCells() {
      return {
        frame: pendingScene.frame.join('\n'),
        cast: pendingScene.cast.join('\n'),
        requirements: pendingScene.requirements.join('\n'),
      };
    }

    function flushPendingScene() {
      const cells = pendingCells();
      if (!activeShoot || !Object.values(cells).some(Boolean)) {
        resetPendingScene();
        return;
      }
      let targets = currentScenes;
      if (!targets.length) {
        const scene = {
          number: '',
          sourceKey: `pdf:${currentDay.number}:${currentDay.events.length}:unlabeled`,
          heading: currentSetTitle || cells.frame || 'Unnumbered scene',
          location: activeShoot.location || 'Location TBD',
          tod: '',
          characters: [],
          requirements: [],
          frames: [{ id: '', frame: '' }],
          day_hint: currentDay.number,
        };
        activeShoot.sourceScenes.push(scene);
        targets = [scene];
      }
      for (const scene of targets) appendPdfScene(scene, cells);
      resetPendingScene();
      currentScenes = [];
    }

    for (const page of pages || []) {
      const lines = pdfLines(page.items || page);
      const layout = pdfScheduleLayout(lines);
      if (layout) {
        currentLayout = layout;
        recognized = true;
      }
      if (!currentLayout) continue;

      const metadata = { number: null, date: null, weekday: '' };
      for (const line of lines) {
        const dayValue = pdfValueAfter(line, 'DAY');
        if (dayValue) {
          const number = dayNumber(dayValue);
          if (number && !metadata.number) metadata.number = number;
          else if (!number && !metadata.weekday) metadata.weekday = dayValue;
        }
        const dateText = pdfValueAfter(line, 'DATE');
        if (dateText) metadata.date = dateValue(dateText) || dateText;
      }

      if (metadata.number || metadata.date || (layout && !currentDay)) {
        const nextNumber = metadata.number || days.length + 1;
        const startsNewDay = !currentDay
          || (metadata.number && Number(currentDay.number) !== Number(metadata.number))
          || (metadata.date && currentDay.date && metadata.date !== currentDay.date);
        if (startsNewDay) {
          flushPendingScene();
          currentDay = {
            number: nextNumber,
            name: `PDF Day ${nextNumber}`,
            date: metadata.date,
            weekday: metadata.weekday,
            shots: [],
            events: [],
            hasSchedule: false,
          };
          days.push(currentDay);
          activeShoot = null;
          currentScenes = [];
          currentSetTitle = '';
        } else {
          if (metadata.date) currentDay.date = metadata.date;
          if (metadata.weekday) currentDay.weekday = metadata.weekday;
        }
      }
      if (!currentDay) continue;

      for (const line of lines) {
        if (line === currentLayout.header || /^(?:DAY|DATE):/i.test(line.items[0]?.text || '')) continue;
        const lineText = pdfLineText(line);
        const upper = lineText.toUpperCase();
        let kind = null;
        if (line.items.some((item) => /^SET$/i.test(item.text))) kind = 'SET';
        else if (line.items.some((item) => /^SHOOT$/i.test(item.text))) kind = 'SHOOT';
        else if (/\bPRODUCTION CALL\b/.test(upper)) kind = 'Production Call';
        else if (/\bBREAKFAST RTS\b/.test(upper)) kind = 'Breakfast RTS';
        else if (/\bGENERAL CREW CALL\b/.test(upper)) kind = 'General Crew Call';
        else if (/\bLUNCH\b/.test(upper)) kind = 'Lunch';
        else if (/\bCAMERA WRAP\b/.test(upper)) kind = 'Camera Wrap';
        else if (/\bCREW OUT\b/.test(upper)) kind = 'Crew Out';
        else if (/\bMOVE\b/.test(upper) && pdfLineClock(line, currentLayout).value) kind = 'Company Move';

        if (kind) {
          flushPendingScene();
          const { value: clock, raw: rawTime } = pdfLineClock(line, currentLayout);
          const description = pdfCellText(line, currentLayout.frameEnd, currentLayout.castStart);
          const event = {
            kind,
            start: clock?.start || null,
            end: clock?.end || null,
            rawTime,
            location: ['SHOOT', 'Company Move'].includes(kind) ? description : '',
            sceneNumbers: [],
            shotIds: [],
            ...(kind === 'SHOOT' ? { sourceScenes: [] } : {}),
          };
          if (kind === 'SET') {
            currentSetTitle = description;
            activeShoot = null;
            currentScenes = [];
          } else if (kind === 'SHOOT') {
            const previous = currentDay.events[currentDay.events.length - 1];
            if (previous?.kind === 'SET') previous.location = description;
            activeShoot = event;
            currentScenes = [];
            resetPendingScene();
          } else {
            activeShoot = null;
            currentScenes = [];
          }
          currentDay.events.push(event);
          continue;
        }

        if (!activeShoot) continue;
        const sceneLabels = pdfSceneNumbers(
          line.items.filter((item) => item.x < currentLayout.frameEnd).map((item) => item.text).join(' '),
        );
        const description = pdfCellText(line, currentLayout.frameEnd, currentLayout.castStart);
        const cast = pdfCellText(line, currentLayout.castStart, currentLayout.requirementsStart);
        const requirements = pdfCellText(line, currentLayout.requirementsStart, Number.POSITIVE_INFINITY);
        if (sceneLabels.length) {
          currentScenes = sceneLabels.map((sceneNumber) => {
            const shot = { id: sceneNumber, sceneNumber, day: currentDay.number, description: currentSetTitle || `Scene ${sceneNumber}`, location: activeShoot.location || 'Location TBD', tod: '', cast, frame: description, requirements };
            currentDay.shots.push(shot);
            if (!activeShoot.sceneNumbers.includes(sceneNumber)) activeShoot.sceneNumbers.push(sceneNumber);
            let scene = activeShoot.sourceScenes.find((item) => item.number === sceneNumber);
            if (!scene) {
              scene = {
                number: sceneNumber,
                heading: currentSetTitle || `Scene ${sceneNumber}`,
                location: activeShoot.location || 'Location TBD',
                tod: '',
                characters: [],
                requirements: [],
                frames: [{ id: sceneNumber, frame: '' }],
                day_hint: currentDay.number,
              };
              activeShoot.sourceScenes.push(scene);
            }
            appendPdfScene(scene, pendingCells());
            appendPdfScene(scene, { frame: description, cast, requirements });
            return scene;
          });
          resetPendingScene();
        } else if (currentScenes.length) {
          for (const scene of currentScenes) appendPdfScene(scene, { frame: description, cast, requirements });
        } else if (description || cast || requirements) {
          if (description) pendingScene.frame.push(description);
          if (cast) pendingScene.cast.push(cast);
          if (requirements) pendingScene.requirements.push(requirements);
        }
      }
      currentDay.hasSchedule = currentDay.events.some((event) => ['SET', 'SHOOT'].includes(event.kind));
    }
    flushPendingScene();

    return { recognized, days, shots: days.flatMap((day) => day.shots) };
  }

  function parseWorkbook(sheets) {
    return sheets.map((sheet, index) => parseSheet(sheet.rows, sheet.name, index + 1));
  }

  function dateParts(value) {
    const normalized = dateValue(value);
    if (!normalized) return null;
    const [year, month, day] = normalized.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }

  function addDays(value, days) {
    const date = dateParts(value);
    if (!date) return null;
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function buildImportedDays(sourceDays, scenes, options = {}) {
    const cursor = { date: dateValue(options.startDate), offset: 0, lastDate: null };
    const sorted = [...sourceDays].sort((a, b) => a.number - b.number);
    const sourceDaysByScene = new Map();
    for (const day of sorted) {
      for (const event of day.events || []) {
        for (const scene of event.sourceScenes || []) {
          const number = text(scene.number).toUpperCase();
          if (!number) continue;
          if (!sourceDaysByScene.has(number)) sourceDaysByScene.set(number, new Set());
          sourceDaysByScene.get(number).add(Number(day.number));
        }
      }
    }
    const result = sorted.map((source) => {
      let date = source.date || addDays(cursor.lastDate || cursor.date, cursor.lastDate ? 1 : cursor.offset);
      while (!source.date && date && options.skipWeekends && [0, 6].includes(dateParts(date).getUTCDay())) {
        date = addDays(date, 1);
      }
      cursor.offset++;
      if (date) cursor.lastDate = dateValue(date);
      const matchingScenes = (number) => {
        const key = text(number).toUpperCase();
        const candidates = scenes.filter((scene) => text(scene.number).toUpperCase() === key);
        const sameDay = candidates.filter((scene) => Number(scene.day_hint) === Number(source.number));
        if (sameDay.length) return sameDay;
        const unhinted = candidates.filter((scene) => scene.day_hint == null || scene.day_hint === '');
        return sourceDaysByScene.get(key)?.size === 1 ? unhinted : [];
      };
      const mergeStoryboard = (sourceScene) => {
        const matches = matchingScenes(sourceScene.number);
        if (!matches.length) return sourceScene;
        const mergeUnique = (key) => [...new Set([...(sourceScene[key] || []), ...matches.flatMap((scene) => scene[key] || [])])];
        const frames = new Map();
        for (const frame of [...(sourceScene.frames || []), ...matches.flatMap((scene) => scene.frames || [])]) {
          if (!text(frame.id) && !text(frame.frame) && !frame.imageDataUrl) continue;
          const key = `${text(frame.id).toUpperCase()}|${text(frame.frame).toUpperCase()}`;
          frames.set(key, { ...(frames.get(key) || {}), ...frame });
        }
        return {
          ...sourceScene,
          heading: sourceScene.heading || matches.find((scene) => scene.heading)?.heading || '',
          int_ext: sourceScene.int_ext || matches.find((scene) => scene.int_ext)?.int_ext || '',
          location: sourceScene.location || matches.find((scene) => scene.location)?.location || '',
          tod: sourceScene.tod || matches.find((scene) => scene.tod)?.tod || '',
          characters: mergeUnique('characters'),
          requirements: mergeUnique('requirements'),
          frames: frames.size ? [...frames.values()] : sourceScene.frames || [],
        };
      };
      const events = source.events.map((event) => {
        if (event.kind !== 'SHOOT') return { ...event };
        const sourceScenes = event.sourceScenes || [];
        const refs = [
          ...event.sceneNumbers,
          ...event.shotIds.map((id) => id.split('-')[0]),
        ];
        const shootScenes = sourceScenes.length
          ? sourceScenes.map(mergeStoryboard)
          : [...new Set(refs)]
            .flatMap((number) => matchingScenes(number))
            .filter(Boolean);
        return {
          ...event,
          sceneNumbers: shootScenes.length ? shootScenes.map((scene) => scene.number).filter(Boolean) : event.sceneNumbers,
          scenes: shootScenes,
        };
      });
      const locations = [...new Set(events.map((event) => event.location).filter(Boolean))];
      const dayScenes = [...new Map(events.flatMap((event) => event.scenes || []).map((scene, index) => [
        String(scene.number || scene.sourceKey || `${scene.heading || 'scene'}:${index}`).toUpperCase(),
        scene,
      ])).values()];
      const actualDate = date || source.date;
      const parsedDate = dateParts(actualDate);
      const weekday = source.weekday && !/^\d+(?:\s+of\s+\d+)?$/i.test(source.weekday)
        ? source.weekday
        : parsedDate
          ? parsedDate.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
          : '';
      const warnings = [];
      for (const event of events) {
        if (!event.start || !event.end) warnings.push(`${event.kind}: time not provided in source.`);
        if (event.kind === 'SHOOT' && !event.scenes?.length) {
          warnings.push('A SHOOT block has no matching scene rows.');
        }
      }
      const assigned = new Set(dayScenes.map((scene) => String(scene.number || scene.sourceKey || '').toUpperCase()));
      const unassigned = scenes
        .filter((scene) => Number(scene.day_hint) === Number(source.number) && !assigned.has(String(scene.number || scene.sourceKey || '').toUpperCase()))
        .map((scene) => scene.number);
      if (unassigned.length) warnings.push(`Scenes ${unassigned.join(', ')} have no matching source SHOOT block.`);
      if (!actualDate) warnings.push('Shoot date not provided in source or selected start date.');
      return {
        number: source.number,
        date: actualDate || '',
        weekday,
        type: dayScenes.some((scene) => /NIGHT/i.test(scene.tod || '')) ? 'NIGHT' : 'DAY',
        locations,
        scenes: dayScenes.map((scene) => scene.number || scene.heading || 'Unnumbered scene').filter(Boolean),
        cast: [...new Set(dayScenes.flatMap((scene) => scene.characters || []))],
        events,
        timingSource: 'imported',
        warnings,
      };
    });
    const scheduledDays = new Set(sorted.map((source) => Number(source.number)));
    const withoutSourceDay = scenes
      .filter((scene) => !scheduledDays.has(Number(scene.day_hint)))
      .map((scene) => scene.number);
    if (withoutSourceDay.length && result.length) {
      result[0].warnings.push(`Scenes ${withoutSourceDay.join(', ')} have no imported schedule day.`);
    }
    return result;
  }

  return { parseSheet, parseWorkbook, parseSchedulePdf, buildImportedDays, timeValue, dateValue, mapImageAnchorsToShotIds, frameImageFileName };
});
