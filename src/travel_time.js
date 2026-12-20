// Location address extraction and Google Maps GPS travel-time estimation
// for Company Moves on the scheduled weekday and time of day.

const STREET_SUFFIX =
  '(?:St(?:reet)?|Ave(?:nue)?|Blvd|Boulevard|Rd|Road|Dr(?:ive)?|Ln|Lane|Way|Ct|Court|Pl(?:ace)?|Pkwy|Parkway|Cir(?:cle)?|Ter(?:race)?|Hwy|Highway|Pike|Sq(?:uare)?|Trail|Trl|Loop|Run|Pass)';

// Matches US/North American street addresses such as:
// "1234 Sunset Blvd, Los Angeles, CA 90028"
// "500 S Buena Vista St., Suite 200, Burbank, CA 91521"
const ADDRESS_REGEX = new RegExp(
  `\\b(\\d{1,6}\\s+[A-Za-z0-9.#\\-\\s]{2,45}?\\b${STREET_SUFFIX}\\.?(?:\\s*,?\\s*(?:#|Ste\\.?|Suite|Apt\\.?|Unit|Fl\\.?|Floor)\\s*[A-Za-z0-9\\-]+)?(?:\\s*,\\s*[A-Za-z.\\s]{2,35})?(?:\\s*,\\s*[A-Z]{2}(?:\\s+\\d{5}(?:-\\d{4})?)?)?)\\b`,
  'gi'
);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function normalizeLocKey(name) {
  return String(name || '')
    .replace(/^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|INT\.?|EXT\.?)\s+/i, '')
    .replace(/\s*[-–—]\s*(?:DAY|NIGHT|MORNING|AFTERNOON|EVENING|DUSK|DAWN|CONTINUOUS|LATER|SAME)\b.*$/i, '')
    .replace(/[^a-z0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function cleanAddress(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^[,;:\-\s]+|[,;:\-\s]+$/g, '')
    .trim();
}

function findAddressInText(text) {
  if (!text) return '';
  ADDRESS_REGEX.lastIndex = 0;
  const m = ADDRESS_REGEX.exec(String(text));
  return m ? cleanAddress(m[1]) : '';
}

function extractLocationAddresses(docs = [], scenes = []) {
  const map = new Map();
  const knownLocs = new Map();
  for (const s of scenes || []) {
    const loc = String(s?.location || '').trim();
    const key = normalizeLocKey(loc);
    if (key && key !== 'LOCATION TBD') knownLocs.set(key, loc);
    const direct = findAddressInText(loc) || findAddressInText(s?.heading) || findAddressInText(typeof s?.body === 'string' ? s.body : '');
    if (key && direct && !map.has(key)) {
      map.set(key, direct);
    }
  }

  for (const doc of docs || []) {
    const text = String(doc?.text || '');
    if (!text.trim()) continue;
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const addr = findAddressInText(line);
      if (!addr) continue;

      // Case 1: "Location Name: 1234 Main St, City, ST 12345" or "Location Name - 1234 Main St..."
      const beforeAddr = line.slice(0, line.indexOf(addr)).replace(/[\s\-–—:|]+$/, '').trim();
      const labelCandidate = beforeAddr
        .replace(/^(?:location|address|set|site|venue|shoot\s+location)\s*[:\-–—]?\s*/i, '')
        .trim();

      if (labelCandidate && labelCandidate.length >= 2 && !/^(?:address|addr|gps)$/i.test(labelCandidate)) {
        const key = normalizeLocKey(labelCandidate);
        if (key && !map.has(key)) map.set(key, addr);
      }

      // Case 2: Previous line is the location name (e.g. "COFFEE SHOP" followed by "Address: 1234 Sunset Blvd...")
      if (i > 0) {
        const prev = lines[i - 1]
          .replace(/^(?:location|set|site|venue|scene\s+\w+)\s*[:\-–—]?\s*/i, '')
          .trim();
        if (prev && prev.length >= 2 && prev.length <= 80 && !findAddressInText(prev)) {
          const prevKey = normalizeLocKey(prev);
          if (prevKey && !map.has(prevKey)) map.set(prevKey, addr);
        }
      }

      // Case 3: Match against any known scene location name appearing on the same or previous line
      const context = `${i > 0 ? lines[i - 1] : ''} ${line}`.toUpperCase();
      for (const [locKey] of knownLocs) {
        if (locKey.length >= 3 && context.includes(locKey) && !map.has(locKey)) {
          map.set(locKey, addr);
        }
      }
    }
  }

  return map;
}

function resolveAddressForLocation(locationName, addressMap) {
  const direct = findAddressInText(locationName);
  if (direct) return direct;
  if (!addressMap || !locationName) return '';
  const key = normalizeLocKey(locationName);
  if (!key || key === 'LOCATION TBD') return '';
  if (addressMap.has(key)) return addressMap.get(key);

  // Fuzzy token containment fallback (e.g. "EXT. COFFEE SHOP" vs "COFFEE SHOP")
  for (const [k, addr] of addressMap.entries()) {
    if (k.length >= 3 && (key.includes(k) || k.includes(key))) {
      return addr;
    }
  }
  return '';
}

function computeDepartureTimestamp(dateStr, timeStr, nowMs = Date.now()) {
  const dm = String(dateStr || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const tm = String(timeStr || '09:00').match(/^(\d{1,2}):(\d{2})$/);
  const hour = tm ? Number(tm[1]) : 9;
  const minute = tm ? Number(tm[2]) : 0;

  let target;
  if (dm) {
    target = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), hour, minute, 0, 0);
  } else {
    target = new Date(nowMs);
    target.setHours(hour, minute, 0, 0);
  }

  const minFutureMs = nowMs + 5 * 60 * 1000;
  // Google Maps Distance Matrix requires a future departure_time for traffic_model.
  // If the target date/time is in the past, advance by whole weeks (7 days) to preserve
  // the exact weekday and time of day.
  while (target.getTime() < minFutureMs) {
    target = new Date(target.getTime() + 7 * 24 * 60 * 60 * 1000);
  }

  return {
    unixSeconds: Math.floor(target.getTime() / 1000),
    weekday: WEEKDAYS[target.getDay()],
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

function buildGoogleMapsUrl(origin, destination) {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

async function fetchGoogleMapsTravelTime({ origin, destination, date, time, apiKey, fetchImpl = globalThis.fetch, nowMs = Date.now() }) {
  if (!origin || !destination || !apiKey) return null;
  if (typeof fetchImpl !== 'function') return null;

  const dep = computeDepartureTimestamp(date, time, nowMs);
  const url =
    'https://maps.googleapis.com/maps/api/distancematrix/json?' +
    new URLSearchParams({
      origins: origin,
      destinations: destination,
      mode: 'driving',
      departure_time: String(dep.unixSeconds),
      traffic_model: 'best_guess',
      key: apiKey,
    }).toString();

  const res = await fetchImpl(url);
  if (!res || !res.ok) return null;
  const data = await res.json();
  if (data?.status !== 'OK') return null;
  const element = data?.rows?.[0]?.elements?.[0];
  if (!element || element.status !== 'OK') return null;

  const durObj = element.duration_in_traffic || element.duration;
  if (!durObj || typeof durObj.value !== 'number') return null;

  const minutes = Math.max(5, Math.ceil(durObj.value / 60));
  return {
    minutes,
    durationText: durObj.text || `${minutes} mins`,
    distanceText: element.distance?.text || '',
    weekday: dep.weekday,
    departureTime: dep.time,
    fromAddress: origin,
    toAddress: destination,
    mapsUrl: buildGoogleMapsUrl(origin, destination),
    source: 'google_maps',
  };
}

function toMins(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function fromMins(total) {
  const norm = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
}

async function applyGpsTravelTimesToDays(days, addressMap, { apiKey, fetchImpl = globalThis.fetch, nowMs = Date.now() } = {}) {
  const warnings = [];
  if (!Array.isArray(days) || !days.length) return { days: days || [], warnings };
  const cache = new Map();

  for (const day of days) {
    const events = Array.isArray(day.events) ? day.events : [];
    let lastLocation = '';
    let shiftMinutes = 0;

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (shiftMinutes !== 0) {
        const s = toMins(ev.start);
        const e = toMins(ev.end);
        if (s != null) ev.start = fromMins(s + shiftMinutes);
        if (e != null) ev.end = fromMins(e + shiftMinutes);
        if (Array.isArray(ev.scenes)) {
          for (const sc of ev.scenes) {
            const ss = toMins(sc.start);
            const se = toMins(sc.end);
            if (ss != null) sc.start = fromMins(ss + shiftMinutes);
            if (se != null) sc.end = fromMins(se + shiftMinutes);
          }
        }
      }

      if (ev.kind === 'SET' || ev.kind === 'SHOOT') {
        if (ev.location) lastLocation = ev.location;
        continue;
      }

      if (ev.kind === 'Company Move') {
        const fromLoc = lastLocation;
        const toLoc = ev.location || '';
        const fromAddr = resolveAddressForLocation(fromLoc, addressMap);
        const toAddr = resolveAddressForLocation(toLoc, addressMap);

        if (fromAddr && toAddr && fromAddr.toUpperCase() !== toAddr.toUpperCase()) {
          if (!apiKey) {
            ev.travel = {
              fromAddress: fromAddr,
              toAddress: toAddr,
              mapsUrl: buildGoogleMapsUrl(fromAddr, toAddr),
              source: 'addresses_only',
            };
            warnings.push(`Day ${day.number}: Add a Google Maps API key to calculate live traffic time from "${fromAddr}" to "${toAddr}".`);
            continue;
          }

          const cacheKey = `${fromAddr}|${toAddr}|${day.date}|${ev.start}`;
          let travel = cache.get(cacheKey);
          if (travel === undefined) {
            try {
              travel = await fetchGoogleMapsTravelTime({
                origin: fromAddr,
                destination: toAddr,
                date: day.date,
                time: ev.start,
                apiKey,
                fetchImpl,
                nowMs,
              });
            } catch {
              travel = null;
            }
            cache.set(cacheKey, travel);
          }

          if (travel) {
            const startM = toMins(ev.start);
            const oldEndM = toMins(ev.end);
            const oldDur = startM != null && oldEndM != null ? (oldEndM - startM + 1440) % 1440 : 30;
            const delta = travel.minutes - oldDur;
            if (startM != null) {
              ev.end = fromMins(startM + travel.minutes);
            }
            ev.travel = travel;
            shiftMinutes += delta;
          }
        }
      }
    }

    if (shiftMinutes !== 0 && events.length) {
      const firstM = toMins(events[0].start);
      const lastM = toMins(events.at(-1).end);
      if (firstM != null && lastM != null) {
        const span = (lastM - firstM + 1440) % 1440;
        const wrapEv = events.find((e) => e.kind === 'Camera Wrap');
        const crewOutEv = events.find((e) => e.kind === 'Crew Out');
        day.timing = {
          ...(day.timing || {}),
          ...(wrapEv ? { wrap: wrapEv.start } : {}),
          ...(crewOutEv ? { crewOut: crewOutEv.end } : {}),
          totalMinutes: span,
          totalHours: Math.round(span / 6) / 10,
          over12h: span > 720,
        };
      }
    }
  }

  return { days, warnings };
}

async function testGoogleMapsApiKey(apiKey, fetchImpl = globalThis.fetch) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, status: 'MISSING_KEY', reason: 'Paste a Google Maps API key first.' };
  if (typeof fetchImpl !== 'function') return { ok: false, status: 'NO_FETCH', reason: 'Network request is unavailable in this environment.' };

  const url =
    'https://maps.googleapis.com/maps/api/distancematrix/json?' +
    new URLSearchParams({
      origins: 'Burbank, CA',
      destinations: 'Hollywood, CA',
      mode: 'driving',
      key,
    }).toString();

  try {
    const res = await fetchImpl(url);
    if (!res || !res.ok) {
      return { ok: false, status: `HTTP_${res?.status || 0}`, reason: `Google Maps returned HTTP ${res?.status || 'error'}. Check your internet connection.` };
    }
    const data = await res.json();
    if (data?.status === 'OK') {
      const el = data?.rows?.[0]?.elements?.[0];
      if (el?.status === 'OK') {
        return {
          ok: true,
          status: 'OK',
          sampleDuration: el.duration?.text || '',
          sampleDistance: el.distance?.text || '',
        };
      }
    }
    const rawMsg = data?.error_message || '';
    if (data?.status === 'REQUEST_DENIED') {
      if (/billing/i.test(rawMsg)) {
        return { ok: false, status: 'REQUEST_DENIED', reason: 'Google Cloud billing needs to be enabled on this project (Google gives $200/month free credit).' };
      }
      if (/not authorized|not activated|enable/i.test(rawMsg)) {
        return { ok: false, status: 'REQUEST_DENIED', reason: 'Enable the "Distance Matrix API" in Google Cloud Console for this key.' };
      }
      return { ok: false, status: 'REQUEST_DENIED', reason: rawMsg || 'API key was rejected by Google Maps. Double-check the key and make sure Distance Matrix API is enabled.' };
    }
    if (data?.status === 'OVER_QUERY_LIMIT') {
      return { ok: false, status: 'OVER_QUERY_LIMIT', reason: 'Google Maps quota reached. Check billing/quota in Google Cloud Console.' };
    }
    return { ok: false, status: data?.status || 'UNKNOWN', reason: rawMsg || `Google Maps returned status: ${data?.status || 'unknown'}` };
  } catch (err) {
    return { ok: false, status: 'NETWORK_ERROR', reason: `Could not reach Google Maps: ${err.message}` };
  }
}

module.exports = {
  extractLocationAddresses,
  resolveAddressForLocation,
  computeDepartureTimestamp,
  buildGoogleMapsUrl,
  fetchGoogleMapsTravelTime,
  testGoogleMapsApiKey,
  applyGpsTravelTimesToDays,
};
