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
    const result = sorted.map((source) => {
      let date = source.date || addDays(cursor.lastDate || cursor.date, cursor.lastDate ? 1 : cursor.offset);
      while (!source.date && date && options.skipWeekends && [0, 6].includes(dateParts(date).getUTCDay())) {
        date = addDays(date, 1);
      }
      cursor.offset++;
      if (date) cursor.lastDate = dateValue(date);
      const byNumber = new Map(
        scenes
          .filter((scene) => Number(scene.day_hint) === Number(source.number))
          .map((scene) => [String(scene.number).toUpperCase(), scene]),
      );
      const events = source.events.map((event) => {
        if (event.kind !== 'SHOOT') return { ...event };
        const refs = [
          ...event.sceneNumbers,
          ...event.shotIds.map((id) => id.split('-')[0]),
        ];
        const shootScenes = [...new Set(refs)]
          .map((number) => byNumber.get(String(number).toUpperCase()))
          .filter(Boolean);
        return {
          ...event,
          sceneNumbers: shootScenes.length ? shootScenes.map((scene) => scene.number) : event.sceneNumbers,
          scenes: shootScenes,
        };
      });
      const locations = [...new Set(events.map((event) => event.location).filter(Boolean))];
      const dayScenes = [...new Map(events.flatMap((event) => event.scenes || []).map((scene) => [scene.number, scene])).values()];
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
      const assigned = new Set(dayScenes.map((scene) => String(scene.number).toUpperCase()));
      const unassigned = scenes
        .filter((scene) => Number(scene.day_hint) === Number(source.number) && !assigned.has(String(scene.number).toUpperCase()))
        .map((scene) => scene.number);
      if (unassigned.length) warnings.push(`Scenes ${unassigned.join(', ')} have no matching source SHOOT block.`);
      if (!actualDate) warnings.push('Shoot date not provided in source or selected start date.');
      return {
        number: source.number,
        date: actualDate || '',
        weekday,
        type: dayScenes.some((scene) => /NIGHT/i.test(scene.tod || '')) ? 'NIGHT' : 'DAY',
        locations,
        scenes: dayScenes.map((scene) => scene.number),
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

  return { parseSheet, parseWorkbook, buildImportedDays, timeValue, dateValue, mapImageAnchorsToShotIds, frameImageFileName };
});
