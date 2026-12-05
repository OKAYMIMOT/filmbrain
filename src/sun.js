// Sunrise/sunset (Almanac for Computers algorithm). Returns UTC Dates; null for polar day/night.
const R = Math.PI / 180, mod = (a, n) => ((a % n) + n) % n;
function calc(date, lat, lon, rise) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0), N = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / 864e5);
  const lh = lon / 15, t = N + ((rise ? 6 : 18) - lh) / 24, M = 0.9856 * t - 3.289;
  const L = mod(M + 1.916 * Math.sin(M * R) + 0.02 * Math.sin(2 * M * R) + 282.634, 360);
  let RA = mod(Math.atan(0.91764 * Math.tan(L * R)) / R, 360); RA += Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90; RA /= 15;
  const sd = 0.39782 * Math.sin(L * R), cd = Math.cos(Math.asin(sd));
  const ch = (Math.cos(90.833 * R) - sd * Math.sin(lat * R)) / (cd * Math.cos(lat * R)); if (ch > 1 || ch < -1) return null;
  const H = (rise ? 360 - Math.acos(ch) / R : Math.acos(ch) / R) / 15;
  return mod(H + RA - 0.06571 * t - 6.622 - lh, 24);
}
function sunTimes(date, lat, lon) {
  const r = calc(date, lat, lon, true), s = calc(date, lat, lon, false); if (r == null || s == null) return null;
  const base = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return { sunrise: new Date(base + r * 36e5), sunset: new Date(base + (s < r ? s + 24 : s) * 36e5) };
}
module.exports = { sunTimes };
