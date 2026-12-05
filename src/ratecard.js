// Researched Dec 2026. Rates are union scale minimums unless kind is "market". Verify before contracting.
// NOT included: pension/health and payroll fringes, meal penalties, night premiums, kit rentals, use/holding fees for cast.
const r = (role, kind, rate, basis, source, effective, confidence) => ({ role, kind, rate, basis, source, effective, confidence });
const DGA = 'DGA Commercial Agreement', L600 = 'IATSE Local 600 AICP/CPA scale (LA)', AICP = 'IATSE AICP wage chart';
const LA = [
  r('Director', 'union', 1841, 'daily', DGA, '12/2025-11/2026 (new rates due)', 'medium'), r('UPM', 'union', 1052, 'daily', DGA, '12/2025-11/2026 (new rates due)', 'medium'),
  r('1st AD', 'union', 1280, 'daily', DGA, '12/2025-11/2026 (new rates due)', 'medium'), r('2nd AD', 'union', 750, 'daily', DGA, '12/2025-11/2026 (new rates due)', 'medium'),
  r('Director of Photography', 'union', 154.28, 'hourly', L600, '2025-26', 'medium'), r('Camera Operator', 'union', 94.45, 'hourly', L600, '2025-26', 'medium'),
  r('1st AC', 'union', 68.33, 'hourly', L600, '2025-26', 'medium'), r('2nd AC', 'union', 62.74, 'hourly', L600, '2025-26', 'medium'),
  r('Camera Loader', 'union', 56.56, 'hourly', L600, '2025-26', 'medium'), r('DIT', 'union', 90, 'hourly', L600, '2025-26', 'medium'),
  r('Sound Mixer', 'union', 105.38, 'hourly', L600, '2025-26', 'medium'), r('Boom Operator', 'union', 71.15, 'hourly', L600, '2025-26', 'medium'),
  r('Gaffer', 'union', 68.43, 'hourly', AICP, '2026-10-01', 'high'), r('Key Grip', 'union', 68.43, 'hourly', AICP, '2026-10-01', 'high'),
  r('Grip', 'union', 58.54, 'hourly', AICP, '2026-10-01', 'medium'), r('Key Costumer', 'union', 68.43, 'hourly', AICP, '2026-10-01', 'high'),
  r('Production Designer', 'union', 1169.47, 'daily', 'IATSE AICP chart, 2022-25 agreement (STALE)', '2022-25', 'low'),
  r('Script Supervisor', 'union', 55.36, 'hourly', 'IATSE Local 871 feature scale (commercial likely higher)', '2026-08-02', 'low'),
  r('Craft Service', 'union', 50.26, 'hourly', 'IATSE AICP chart, 2022-25 agreement (STALE)', '2022-25', 'low'),
  r('Transportation Captain', 'union', 63.58, 'hourly', 'Teamsters 399 AICP (secondary source)', 'unknown', 'medium'), r('Driver', 'union', 54.38, 'hourly', 'Teamsters 399 AICP Class A (secondary source)', 'unknown', 'medium'),
  r('Location Manager', 'union', 957.58, 'daily', 'AICP / Teamsters 399', '2026-06-28', 'medium'),
  r('Hair/Makeup (with kit)', 'market', 900, 'flat', 'Freelance peer survey (undated)', 'unknown', 'low'), r('Wardrobe/Prop Stylist', 'market', 1000, 'flat', 'Freelance peer survey (undated)', 'unknown', 'low')];
const NE = 'Northeast corridor commercial rates (secondary summary)';
const REGIONS = { NYC: [r('Director of Photography', 'union', 172.72, 'hourly', NE, '2025-26', 'medium'), r('Camera Operator', 'union', 99.92, 'hourly', NE, '2025-26', 'medium'), r('1st AC', 'union', 96.47, 'hourly', NE, '2025-26', 'medium'),
  r('2nd AC', 'union', 86.43, 'hourly', NE, '2025-26', 'medium'), r('Camera Loader', 'union', 74.34, 'hourly', NE, '2025-26', 'medium'), r('DIT', 'union', 89.99, 'hourly', NE, '2025-26', 'medium'),
  r('Script Supervisor', 'union', 88.69, 'hourly', NE + ', Local 161', '2025-26', 'medium'), r('Location Manager', 'union', 899.89, 'daily', NE, '2025-26', 'medium')] };
const NOT_RESEARCHED = ['Production Assistants (LA)', 'Electrics / Best Boy', 'Rates for regions other than LA and NYC (enter your own)', 'Cast use and holding fees (can exceed session fees many times over)', 'Fringes and payroll taxes'];
const mult = h => Math.min(h, 8) + 1.5 * Math.min(Math.max(h - 8, 0), 4) + 2 * Math.min(Math.max(h - 12, 0), 3);
const cost = (e, hours = 10) => e.basis === 'flat' ? e.rate : (e.basis === 'daily' ? e.rate / 8 : e.rate) * mult(hours);
function rows(region = 'LA') { if (region === 'LA' || !REGIONS[region]) return LA.map(x => ({ ...x }));
  const m = new Map(REGIONS[region].map(x => [x.role, x])); return LA.map(b => m.has(b.role) ? { ...m.get(b.role) } : { ...b, fallback: true, confidence: 'low', source: b.source + ` [LA rate used: no ${region} data]` }); }
const crewDay = (hours = 10, region = 'LA', ov = {}) => Object.fromEntries(rows(region).map(e => [e.role, ov[e.role] != null ? Number(ov[e.role]) : Math.round(cost(e, hours) * 100) / 100]));
module.exports = { rows, NOT_RESEARCHED, mult, crewDay, REGION_LIST: ['LA', ...Object.keys(REGIONS)] };
