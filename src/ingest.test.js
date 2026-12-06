const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const initSqlJs = require('sql.js');
const open = require('./db');
const { ingest, figmaStoryboardUrl, refreshHtmlDocument } = require('./ingest');
const { scenesFromSchedule, buildDaysFromSchedule } = require('./schedule_import');
const { makeRows } = require('./google');
const { buildScheduleWorkbook } = require('./schedule_xlsx');
const { renderScheduleHtml } = require('../figma-plugin/schedule_html');

const items = [
  { text: 'DAY:', x: 19, y: 551 }, { text: 'Monday', x: 58, y: 551 },
  { text: 'DAY:', x: 19, y: 533 }, { text: '1 of 1', x: 58, y: 533 },
  { text: 'FRAMES', x: 19, y: 524 }, { text: 'SCENE DESCRIPTION', x: 259, y: 524 },
  { text: 'CAST', x: 428, y: 524 }, { text: 'TIMES', x: 493, y: 524 },
  { text: 'SCENE REQUIREMENTS', x: 613, y: 524 },
  { text: '6:00A', x: 496, y: 507 }, { text: 'Production Call', x: 534, y: 507 },
  { text: '"FIELD SETUP"', x: 243, y: 480 }, { text: '7:00A-7:15A', x: 491, y: 480 }, { text: 'SET', x: 534, y: 480 },
  { text: 'LITTLE LEAGUE FIELD', x: 243, y: 470 }, { text: '7:15A-9A', x: 491, y: 470 }, { text: 'SHOOT', x: 534, y: 470 },
  { text: '1', x: 45, y: 450 }, { text: 'INT. FIELD - DAY', x: 243, y: 450 },
  { text: 'Rory', x: 430, y: 450 }, { text: 'Bat', x: 540, y: 450 },
  { text: '5:45P-6:30P', x: 491, y: 400 }, { text: 'CREW OUT', x: 534, y: 400 },
];

async function run() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filmbrain-rop-import-'));
  const file = path.join(directory, 'source.pdf');
  fs.writeFileSync(file, 'stub PDF data');
  const db = await open(':memory:');
  const pdfParse = async (_buffer, options) => {
    const page = {
      pageNumber: 1,
      view: [0, 0, 792, 612],
      getTextContent: async () => ({ items: items.map(item => ({
        str: item.text,
        transform: [1, 0, 0, 1, item.x, item.y],
      })) }),
    };
    await options.pagerender(page);
    return { text: 'ROP schedule' };
  };
  try {
    const SQL = await initSqlJs();
    const legacy = new SQL.Database();
    legacy.run(`CREATE TABLE documents(
      id INTEGER PRIMARY KEY, name TEXT, path TEXT, hash TEXT UNIQUE, text TEXT,
      kind TEXT, stage TEXT, confidence REAL, reasoning TEXT, summary TEXT,
      status TEXT DEFAULT 'pending', created TEXT DEFAULT CURRENT_TIMESTAMP)`);
    const legacyFile = path.join(directory, 'legacy.db');
    fs.writeFileSync(legacyFile, Buffer.from(legacy.export()));
    legacy.close();
    const migratedDb = await open(legacyFile);
    assert.ok(migratedDb.prepare('PRAGMA table_info(documents)').all().some(column => column.name === 'schedule_json'));
    migratedDb.close();

    const result = await ingest(db, undefined, file, {
      classify: async () => { throw new Error('ROP schedule should bypass AI classification.'); },
    }, { pdfParse });
    const document = db.prepare('SELECT * FROM documents WHERE id=?').get(result.id);
    assert.equal(document.kind, 'storyboard');
    assert.equal(document.status, 'pending');
    const source = JSON.parse(document.schedule_json);
    assert.equal(source.recognized, true);
    assert.deepEqual(source.days[0].events.filter(event => ['SET', 'SHOOT', 'Crew Out'].includes(event.kind))
      .map(({ kind, start, end }) => [kind, start, end]), [
      ['SET', '07:00', '07:15'],
      ['SHOOT', '07:15', '09:00'],
      ['Crew Out', '17:45', '18:30'],
    ]);

    const imported = scenesFromSchedule(source);
    assert.equal(imported.length, 1);
    assert.equal(imported[0].number, '1');
    assert.equal(imported[0].day_hint, 1);
    const storyboardScene = {
      number: '1',
      day_hint: null,
      characters: ['Young Eli'],
      requirements: ['Glove'],
      frames: [{ id: '1-1', frame: 'Close-up', imageDataUrl: 'data:image/png;base64,ZmFrZQ==' }],
    };
    const days = buildDaysFromSchedule(source, [storyboardScene]);
    const shoot = days[0].events.find(event => event.kind === 'SHOOT');
    assert.equal(days[0].timingSource, 'imported');
    assert.equal(shoot.start, '07:15');
    assert.equal(shoot.scenes[0].frames.some(frame => frame.imageDataUrl === storyboardScene.frames[0].imageDataUrl), true);
    assert.deepEqual(shoot.scenes[0].characters, ['Rory', 'Young Eli']);
    assert.ok(days[0].scenes.includes('1'));
    const googleRows = makeRows(days[0], {}, 1).rows.flat().join('\n');
    assert.ok(googleRows.includes('7:15A–9:00A'));
    assert.ok(googleRows.includes('5:45P–6:30P'));
    const html = renderScheduleHtml(days);
    assert.ok(html.includes('SOURCE TIMES IMPORTED'));
    assert.ok(html.includes('5:45P–6:30P'));
    assert.ok((await buildScheduleWorkbook(days)).length > 0);

    const htmlFile = path.join(directory, 'STORYBOARDS 2.0.html');
    fs.writeFileSync(htmlFile, '<iframe src="https://embed.figma.com/proto/board-id/Storyboard"></iframe><p>Travis Hanour</p>');
    const htmlResult = await ingest(db, undefined, htmlFile, {});
    db.prepare('UPDATE documents SET text=? WHERE id=?').run('- Travis Hanour', htmlResult.id);
    const staleDocument = db.prepare('SELECT * FROM documents WHERE id=?').get(htmlResult.id);
    const refreshedHtml = await refreshHtmlDocument(db, staleDocument);
    assert.ok(figmaStoryboardUrl(refreshedHtml.text), 'approving a stale Figma HTML record refreshes its embedded prototype URL');
    assert.ok(figmaStoryboardUrl(db.prepare('SELECT text FROM documents WHERE id=?').get(htmlResult.id).text));

    console.log('Desktop ingestion preserves ROP schedule timings and matches storyboard frames');
  } finally {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
