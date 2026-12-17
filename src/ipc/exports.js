const path = require('path');
const fs = require('fs');
const { estimate } = require('../budget');
const { sunTimes } = require('../sun');
const { callSheetHTML } = require('../callsheet');
const { fetchWeather } = require('../weather');

function registerExportHandlers({ ipcMain, app, BrowserWindow, dialog, wrap, getDb, db_ready, loadDays, loadScenes, elsByScene, proj }) {
  ipcMain.handle('exportCsv', wrap(type => {
    if (type === 'schedule') {
      const days = loadDays();
      const csv = row => row.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',');
      const lines = [];
      for (const d of days) {
        lines.push(csv([`DAY ${d.storyboardDay || d.number}`, d.date, `${d.type || 'DAY'} SHOOT`, (d.locations || []).join(' · '), '']));
        lines.push(csv(['FRAMES', 'SCENE DESCRIPTION', 'CAST', 'TIMES', 'SCENE REQUIREMENTS']));
        for (const e of d.events || []) {
          if (['Production Call', 'Breakfast RTS', 'General Crew Call', 'Lunch', 'Camera Wrap', 'Crew Out'].includes(e.kind)) {
            lines.push(csv([e.kind, '', '', e.start === e.end ? e.start : `${e.start}–${e.end}`, '']));
          } else if (e.kind === 'Company Move') {
            lines.push(csv(['', `COMPANY MOVE · ${e.location}`, '', `${e.start}–${e.end}`, 'Move to next setup']));
          } else if (e.kind === 'SET' || e.kind === 'SHOOT') {
            lines.push(csv(['', `${e.location} · Scenes ${(e.sceneNumbers || []).join(', ')}`, '', `${e.start}–${e.end}`, e.kind]));
            if (e.kind === 'SHOOT') {
              for (const s of e.scenes || []) {
                lines.push(csv([
                  (s.frames || []).map(f => `${f.id}${f.frame ? ` ${f.frame}` : ''}`).join('\n') || s.number,
                  `${s.number} · ${s.heading || ''}`,
                  (s.characters || []).join('\n'),
                  '',
                  [...(s.requirements || []), ...(s.frames || []).flatMap(f => f.requirements || [])].join('\n'),
                ]));
              }
            }
          }
        }
        lines.push('');
      }
      const out = path.join(app.getPath('documents'), 'FilmBrain_Schedule.csv');
      fs.writeFileSync(out, lines.join('\n'));
      return out;
    }
    const d = loadDays(), e = elsByScene(), est = estimate(d, e, proj());
    const lines = ['Department,Item,Qty,Rate,Total'];
    for (const l of est.lines) lines.push([`"${l.dept}"`, `"${l.item}"`, l.qty, l.rate, l.total].join(','));
    const out = path.join(app.getPath('documents'), 'FilmBrain_Budget.csv');
    fs.writeFileSync(out, lines.join('\n'));
    return out;
  }));

  ipcMain.handle('exportScheduleXlsx', wrap(async info => {
    const days = loadDays();
    if (!days.length) throw new Error('Build a schedule before exporting the styled Excel workbook.');
    const { buildScheduleWorkbook } = require('../schedule_xlsx');
    const out = path.join(app.getPath('documents'), 'FilmBrain_Shooting_Schedule.xlsx');
    const buffer = await buildScheduleWorkbook(days, info || {});
    fs.writeFileSync(out, buffer);
    return out;
  }));

  ipcMain.handle('exportScheduleHtml', wrap(async info => {
    const days = loadDays();
    if (!days.length) throw new Error('Build a schedule before exporting.');
    const { renderScheduleHtml } = require('../../figma-plugin/schedule_html');
    const { buildScheduleWorkbook } = require('../schedule_xlsx');
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Export FilmBrain schedule (HTML, PDF, XLSX)',
      defaultPath: path.join(app.getPath('documents'), 'FilmBrain_Shooting_Schedule.html'),
      filters: [{ name: 'HTML schedule', extensions: ['html'] }],
    });
    if (canceled) return { canceled: true };
    if (!filePath) throw new Error('Could not choose a destination for the schedule.');
    const base = filePath.replace(/\.(html?|pdf|xlsx)$/i, '');
    const htmlPath = `${base}.html`, pdfPath = `${base}.pdf`, xlsxPath = `${base}.xlsx`;
    const html = renderScheduleHtml(days, info || {});
    fs.writeFileSync(htmlPath, html, 'utf8');
    const buffer = await buildScheduleWorkbook(days, info || {});
    fs.writeFileSync(xlsxPath, buffer);
    const win = new BrowserWindow({ show: false, width: 1100, height: 850 });
    try {
      await win.loadFile(htmlPath);
      await win.webContents.executeJavaScript('Promise.all([document.fonts.ready,...Array.from(document.images).map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r;}))])');
      const pdf = await win.webContents.printToPDF({ pageSize: 'Letter', landscape: true, printBackground: true, preferCSSPageSize: true });
      fs.writeFileSync(pdfPath, pdf);
    } finally {
      win.destroy();
    }
    return { filePath: htmlPath, pdfPath, xlsxPath };
  }));

  ipcMain.handle('exportSchedulePdf', wrap(async info => {
    const days = loadDays();
    if (!days.length) throw new Error('Build a schedule before exporting the PDF schedule.');
    const { renderScheduleHtml } = require('../../figma-plugin/schedule_html');
    const html = renderScheduleHtml(days, info || {});
    const win = new BrowserWindow({ show: false, width: 1100, height: 850 });
    try {
      await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      await win.webContents.executeJavaScript('Promise.all([document.fonts.ready,...Array.from(document.images).map(i=>i.complete?Promise.resolve():new Promise(r=>{i.onload=r;i.onerror=r;}))])');
      const pdf = await win.webContents.printToPDF({ pageSize: 'Letter', landscape: true, printBackground: true, preferCSSPageSize: true });
      const out = path.join(app.getPath('documents'), 'FilmBrain_Shooting_Schedule.pdf');
      fs.writeFileSync(out, pdf);
      return out;
    } finally {
      win.destroy();
    }
  }));

  ipcMain.handle('callsheet', wrap(async (num, info) => {
    db_ready();
    const db = getDb();
    const row = db.prepare('SELECT json FROM shoot_days WHERE number=?').get(num);
    if (!row) throw new Error('Day not found.');
    const day = JSON.parse(row.json);
    const sun = (info.lat != null && info.lon != null) ? sunTimes(new Date(day.date + 'T00:00:00Z'), info.lat, info.lon) : null;
    const weather = await fetchWeather(day.date, info.lat, info.lon);
    const html = callSheetHTML(day, loadScenes(), { ...info, weather, totalDays: loadDays().length }, sun);
    const w = new BrowserWindow({ show: false });
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await w.webContents.printToPDF({ pageSize: 'Letter', landscape: true, printBackground: true, margins: { top: 0.27, bottom: 0.27, left: 0.27, right: 0.27 } });
    w.destroy();
    const out = path.join(app.getPath('documents'), `CallSheet_Day${num}_${day.date}.pdf`);
    fs.writeFileSync(out, pdf);
    return out;
  }));
}

module.exports = { registerExportHandlers };
