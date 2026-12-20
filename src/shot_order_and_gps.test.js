const assert = require('assert');
const { classifyShotSize, sortFramesByShotSize } = require('./shot_order');
const { scheduleProduction } = require('./production_scheduler');
const { shotList } = require('./shotlist');
const {
  extractLocationAddresses,
  resolveAddressForLocation,
  computeDepartureTimestamp,
  testGoogleMapsApiKey,
  applyGpsTravelTimesToDays,
} = require('./travel_time');
const { renderScheduleHtml } = require('../figma-plugin/schedule_html');
const { makeRows } = require('./google');
const { classifyFrameShotSizesWithGemini } = require('./vision_matcher');

(async () => {
  // 1. Shot-size classification
  assert.strictEqual(classifyShotSize('Establishing drone shot of city').rank, 1);
  assert.strictEqual(classifyShotSize('WS diner interior').rank, 2);
  assert.strictEqual(classifyShotSize('Medium wide two actors walking').rank, 3);
  assert.strictEqual(classifyShotSize('MS hero at counter').rank, 4);
  assert.strictEqual(classifyShotSize('MCU reaction').rank, 5);
  assert.strictEqual(classifyShotSize('Tight close-up on eyes').rank, 6);
  assert.strictEqual(classifyShotSize('ECU insert of watch').rank, 7);

  // 2. Default Wide-to-Tight ordering in scheduleProduction
  const scenes = [
    {
      number: '1',
      heading: 'INT. COFFEE SHOP - DAY',
      location: 'Coffee Shop',
      tod: 'DAY',
      day_hint: 1,
      characters: ['ALEX'],
      frames: [
        { id: '1-1', description: 'ECU insert of espresso cup' },
        { id: '1-2', description: 'CU Alex smiling' },
        { id: '1-3', description: 'WS establishing coffee shop' },
        { id: '1-4', description: 'MS Alex at counter' },
      ],
    },
    {
      number: '2',
      heading: 'EXT. STUDIO LOT - DAY',
      location: 'Studio Lot',
      tod: 'DAY',
      day_hint: 1,
      characters: ['ALEX'],
      frames: [
        { id: '2-1', description: 'Close-up on badge' },
        { id: '2-2', description: 'Wide master of studio gate' },
      ],
    },
  ];

  const defaultSched = scheduleProduction(scenes, { startDate: '2026-12-14', crewCall: '07:00' });
  assert.strictEqual(defaultSched.shotOrder, 'wide-to-tight');
  const firstShoot = defaultSched.days[0].events.find((e) => e.kind === 'SHOOT');
  assert.deepStrictEqual(
    firstShoot.scenes[0].frames.map((f) => f.id),
    ['1-3', '1-4', '1-2', '1-1'],
    'Default schedule should order frames Wide -> Medium -> Close-Up -> ECU'
  );

  // 3. Inverse Tight-to-Wide ordering
  const invSched = scheduleProduction(scenes, {
    startDate: '2026-12-14',
    crewCall: '07:00',
    shotOrder: 'tight-to-wide',
  });
  assert.strictEqual(invSched.shotOrder, 'tight-to-wide');
  const invShoot = invSched.days[0].events.find((e) => e.kind === 'SHOOT');
  assert.deepStrictEqual(
    invShoot.scenes[0].frames.map((f) => f.id),
    ['1-1', '1-2', '1-4', '1-3'],
    'Inversed schedule should order frames ECU -> Close-Up -> Medium -> Wide'
  );

  // 3b. Dialogue-only storyboard frames (no WS/CU keywords) reverse cleanly on tight-to-wide and restore on wide-to-tight
  const dialogueFrames = [
    { id: '2-A', description: 'Fernando: But what if I am not me anymore?' },
    { id: '2-B', description: 'Jake, curious, watches Fernando walk off.' },
  ];
  const dWide = sortFramesByShotSize(dialogueFrames, 'wide-to-tight');
  assert.deepStrictEqual(dWide.map((f) => f.id), ['2-A', '2-B']);
  const dTight = sortFramesByShotSize(dWide, 'tight-to-wide');
  assert.deepStrictEqual(dTight.map((f) => f.id), ['2-B', '2-A']);
  const dBackToWide = sortFramesByShotSize(dTight, 'wide-to-tight');
  assert.deepStrictEqual(dBackToWide.map((f) => f.id), ['2-A', '2-B']);

  // 3c. Gemini Vision visual shot-size classification for artwork-only storyboard frames
  const pngTiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const visionFrames = [
    { id: '2-A', description: 'Fernando talks', imageDataUrl: pngTiny },
    { id: '2-B', description: 'Jake reacts', imageDataUrl: pngTiny },
    { id: '2-C', description: 'Wide street view', imageDataUrl: pngTiny },
  ];
  const mockGeminiFetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [{
        content: {
          parts: [{ text: JSON.stringify({ frames: [{ index: 0, shotType: 'CU' }, { index: 1, shotType: 'MS' }, { index: 2, shotType: 'WS' }] }) }],
        },
      }],
    }),
  });
  const visMap = await classifyFrameShotSizesWithGemini(visionFrames, { apiKey: 'TEST_GEMINI', fetchFn: mockGeminiFetch });
  for (const [idx, info] of visMap.entries()) {
    visionFrames[idx].shotType = info.shotType;
    visionFrames[idx].shotSize = info.label;
    visionFrames[idx].shotSizeRank = info.rank;
  }
  assert.deepStrictEqual(sortFramesByShotSize(visionFrames, 'wide-to-tight').map((f) => f.id), ['2-C', '2-B', '2-A']);
  assert.deepStrictEqual(sortFramesByShotSize(visionFrames, 'tight-to-wide').map((f) => f.id), ['2-A', '2-B', '2-C']);

  // 3d. Multiple scenes at the same location shift all frames together Wide -> Tight and Tight -> Wide
  const sameLocScenes = [
    { number: '1', heading: 'EXT. STREET - DAY', location: 'EXT. STREET', tod: 'DAY', day_hint: 1, frames: [{ id: '1-1', description: 'WS two guys walking' }] },
    { number: '2', heading: 'EXT. STREET - DAY', location: 'EXT. STREET', tod: 'DAY', day_hint: 1, frames: [{ id: '2-A', description: 'MS two shot' }, { id: '2-B', description: 'MCU reaction' }] },
  ];
  const locWide = scheduleProduction(sameLocScenes, { startDate: '2026-12-14', crewCall: '07:00', shotOrder: 'wide-to-tight' });
  const locTight = scheduleProduction(sameLocScenes, { startDate: '2026-12-14', crewCall: '07:00', shotOrder: 'tight-to-wide' });
  const wideIds = locWide.days[0].events.find((e) => e.kind === 'SHOOT').scenes.flatMap((s) => s.frames.map((f) => f.id));
  const tightIds = locTight.days[0].events.find((e) => e.kind === 'SHOOT').scenes.flatMap((s) => s.frames.map((f) => f.id));
  assert.deepStrictEqual(wideIds, ['1-1', '2-A', '2-B']);
  assert.deepStrictEqual(tightIds, ['2-B', '2-A', '1-1']);

  // Shotlist helper respects inverse
  const slWide = shotList({ id: 1, number: '1', location: 'Coffee Shop', tod: 'DAY', characters: ['ALEX'] });
  const slTight = shotList({ id: 1, number: '1', location: 'Coffee Shop', tod: 'DAY', characters: ['ALEX'] }, [], { shotOrder: 'tight-to-wide' });
  assert.strictEqual(slWide[0].type, 'Master / wide');
  assert.strictEqual(slTight.at(-1).type, 'Master / wide');

  // 4. Address extraction from documents
  const docs = [
    {
      name: 'locations.txt',
      kind: 'location_info',
      text: [
        'PRODUCTION LOCATIONS',
        'Coffee Shop: 1234 Sunset Blvd, Los Angeles, CA 90028',
        'Studio Lot',
        'Address: 500 S Buena Vista St, Burbank, CA 91521',
      ].join('\n'),
    },
  ];
  const addrMap = extractLocationAddresses(docs, scenes);
  assert.strictEqual(resolveAddressForLocation('Coffee Shop', addrMap), '1234 Sunset Blvd, Los Angeles, CA 90028');
  assert.strictEqual(resolveAddressForLocation('Studio Lot', addrMap), '500 S Buena Vista St, Burbank, CA 91521');

  // 5. Departure timestamp preserves weekday and time of day
  const fixedNow = new Date(2026, 11, 11, 10, 0, 0).getTime(); // Fri Dec 11, 2026 10:00
  const dep = computeDepartureTimestamp('2026-12-07', '08:30', fixedNow); // Past Monday
  assert.strictEqual(dep.weekday, 'Monday');
  assert.strictEqual(dep.time, '08:30');
  assert.ok(dep.unixSeconds * 1000 > fixedNow, 'Departure timestamp must be in the future for Google Maps traffic');

  // 6. Google Maps GPS travel time updates Company Move & cascades subsequent times
  let capturedUrl = '';
  const mockFetch = async (url) => {
    capturedUrl = url;
    return {
      ok: true,
      json: async () => ({
        status: 'OK',
        rows: [
          {
            elements: [
              {
                status: 'OK',
                distance: { text: '11.2 mi', value: 18024 },
                duration: { text: '22 mins', value: 1320 },
                duration_in_traffic: { text: '45 mins', value: 2700 },
              },
            ],
          },
        ],
      }),
    };
  };

  const beforeMove = defaultSched.days[0].events.find((e) => e.kind === 'Company Move');
  assert.ok(beforeMove, 'Expected a Company Move event between Coffee Shop and Studio Lot');
  const beforeWrap = defaultSched.days[0].events.find((e) => e.kind === 'Camera Wrap').start;

  const gpsRes = await applyGpsTravelTimesToDays(defaultSched.days, addrMap, {
    apiKey: 'TEST_KEY',
    fetchImpl: mockFetch,
    nowMs: fixedNow,
  });
  assert.ok(capturedUrl.includes('distancematrix/json'), 'Should query Google Maps Distance Matrix API');
  assert.ok(capturedUrl.includes('traffic_model=best_guess'), 'Should request traffic_model=best_guess');
  assert.ok(capturedUrl.includes('departure_time='), 'Should include weekday/time departure_time');

  const afterMove = gpsRes.days[0].events.find((e) => e.kind === 'Company Move');
  assert.strictEqual(afterMove.travel.source, 'google_maps');
  assert.strictEqual(afterMove.travel.minutes, 45);
  assert.strictEqual(afterMove.travel.weekday, 'Monday');
  assert.strictEqual(afterMove.end, '08:45'); // was 08:00-08:30 (+15 min delta)
  const afterWrap = gpsRes.days[0].events.find((e) => e.kind === 'Camera Wrap').start;
  assert.notStrictEqual(afterWrap, beforeWrap, 'Subsequent events should cascade-shift by travel delta');

  // 7. HTML export preserves shot-size order and renders GPS travel info
  const html = renderScheduleHtml(gpsRes.days, { title: 'Test' });
  assert.ok(html.includes('1-3\n1-4\n1-2\n1-1'), 'HTML export should preserve Wide-to-Tight frame order');
  assert.ok(html.includes('GPS: 45 mins'), 'HTML export should display Google Maps GPS travel duration');

  // 8. Without API key, gracefully attaches addresses_only and warns
  const noKeySched = scheduleProduction(scenes, { startDate: '2026-12-14', crewCall: '07:00' });
  const noKeyRes = await applyGpsTravelTimesToDays(noKeySched.days, addrMap, { apiKey: '' });
  assert.strictEqual(noKeyRes.days[0].events.find((e) => e.kind === 'Company Move').travel.source, 'addresses_only');
  assert.ok(noKeyRes.warnings.some((w) => w.includes('Google Maps API key')));

  // 9. Scene-level tie-breaking: pure-Wide scene places before mixed Wide+CU scene in wide-to-tight;
  //    pure-CU scene places before mixed Wide+CU scene in tight-to-wide, and Gemini shotSizeRank is honored!
  const mixedScenes = [
    {
      number: '10',
      heading: 'INT. STUDIO - DAY',
      location: 'STUDIO',
      tod: 'DAY',
      day_hint: 1,
      frames: [
        { id: '10-1', description: 'Hero walks in', shotSizeRank: 2, shotType: 'WS' },
        { id: '10-2', description: 'Hero reacts', shotSizeRank: 6, shotType: 'CU' },
      ],
    },
    {
      number: '11',
      heading: 'INT. STUDIO - DAY',
      location: 'STUDIO',
      tod: 'DAY',
      day_hint: 1,
      frames: [
        { id: '11-1', description: 'Full room master', shotSizeRank: 2, shotType: 'WS' },
        { id: '11-2', description: 'Head-to-toe dolly wide' },
      ],
    },
    {
      number: '12',
      heading: 'INT. STUDIO - DAY',
      location: 'STUDIO',
      tod: 'DAY',
      day_hint: 1,
      frames: [
        { id: '12-1', description: 'Product hero shot' },
        { id: '12-2', description: 'Logo insert tabletop' },
      ],
    },
  ];
  const mixedWide = scheduleProduction(mixedScenes, { startDate: '2026-12-14', crewCall: '07:00', shotOrder: 'wide-to-tight' });
  const mixedTight = scheduleProduction(mixedScenes, { startDate: '2026-12-14', crewCall: '07:00', shotOrder: 'tight-to-wide' });
  assert.deepStrictEqual(
    mixedWide.days[0].events.find((e) => e.kind === 'SHOOT').scenes.map((s) => s.number),
    ['11', '10', '12'],
    'Wide-to-Tight should place pure-Wide scene (11) before mixed Wide+CU (10) before pure-CU/Insert (12)'
  );
  assert.deepStrictEqual(
    mixedTight.days[0].events.find((e) => e.kind === 'SHOOT').scenes.map((s) => s.number),
    ['12', '10', '11'],
    'Tight-to-Wide should place pure-Insert/CU scene (12) before mixed (10) before pure-Wide (11)'
  );

  // 10. Google Sheets makeRows preserves Wide-to-Tight / Tight-to-Wide frame order (does not re-sort by ID)
  const sheetRowsTight = makeRows(invSched.days[0], { title: 'Test' }, 1);
  const firstSceneRowIdx = sheetRowsTight.styles.indexOf('scene');
  assert.strictEqual(
    sheetRowsTight.rows[firstSceneRowIdx][0],
    '1-1\n1-2\n1-4\n1-3',
    'Google Sheets export should preserve Tight-to-Wide frame order'
  );
  const sheetRowsWide = makeRows(defaultSched.days[0], { title: 'Test' }, 1);
  const firstWideRowIdx = sheetRowsWide.styles.indexOf('scene');
  assert.strictEqual(
    sheetRowsWide.rows[firstWideRowIdx][0],
    '1-3\n1-4\n1-2\n1-1',
    'Google Sheets export should preserve Wide-to-Tight frame order'
  );

  // 11. testGoogleMapsApiKey returns clear diagnostics for OK and REQUEST_DENIED
  const testOk = await testGoogleMapsApiKey('GOOD_KEY', mockFetch);
  assert.strictEqual(testOk.ok, true);
  assert.strictEqual(testOk.sampleDistance, '11.2 mi');
  const testDenied = await testGoogleMapsApiKey('BAD_KEY', async () => ({
    ok: true,
    json: async () => ({ status: 'REQUEST_DENIED', error_message: 'You must enable Billing on the Google Cloud Project' }),
  }));
  assert.strictEqual(testDenied.ok, false);
  assert.ok(testDenied.reason.toLowerCase().includes('billing'));

  console.log('Shot-size ordering and Google Maps GPS travel time OK');
})();
