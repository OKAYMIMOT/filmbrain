// Free, no-key Open-Meteo weather forecast for a shoot date and lat/lon.
async function fetchWeather(date, lat, lon) {
  if (lat == null || lon == null || !date) return null;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&temperature_unit=fahrenheit&start_date=${date}&end_date=${date}&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const j = await res.json();
    const d = j?.daily;
    if (!d || !d.time?.length) return null;
    const hi = Math.round(d.temperature_2m_max[0]), lo = Math.round(d.temperature_2m_min[0]), pop = d.precipitation_probability_max?.[0] ?? 0;
    return { highF: hi, lowF: lo, precipPct: pop, summary: `${lo}–${hi}°F, ${pop}% precip` };
  } catch {
    return null;
  }
}

module.exports = { fetchWeather };
