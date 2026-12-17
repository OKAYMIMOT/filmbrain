(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.FilmBrainScheduleHtml = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const cleanText = (value) => String(value ?? '')
    .replace(/([A-Za-z])\s+([’'])\s+([A-Za-z])/g, '$1$2$3')
    .replace(/\bP\s*-\s*ost\b/gi, 'Post')
    .replace(/\b([B-HJ-Z])\s+([a-z]{2,})/g, '$1$2')
    .replace(/\b([B-HJ-Z])\s+([A-Z]{2,})/g, '$1$2')
    .replace(/([a-z]{2,})\s+([b-z])\s+([a-z]{2,})/g, '$1$2$3')
    .replace(/(\w+)-\s*\n\s*(\w+)/g, '$1-$2')
    .replace(/[ \t]{2,}/g, ' ');
  const esc = (value) => cleanText(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);

  function time(value) {
    const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return 'TBD';
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return 'TBD';
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')}${hour >= 12 ? 'P' : 'A'}`;
  }

  function dateLabel(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    return match ? `${Number(match[2])}/${Number(match[3])}/${match[1]}` : value || 'TBD';
  }

  function weekdayLabel(day) {
    if (day.weekday) return day.weekday;
    const match = String(day.date || '').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) {
      const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
      }
    }
    return 'TBD';
  }

  function duration(event) {
    const start = time(event.start);
    const end = time(event.end);
    return start === 'TBD' && end === 'TBD' ? 'TBD' : `${start}–${end}`;
  }

  function safeImage(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw)) return raw;
    if (/^[A-Za-z0-9+/=]{64,}$/.test(raw)) return `data:image/png;base64,${raw}`;
    return '';
  }

  function imageFor(frame, artwork) {
    const image = safeImage(frame.imageDataUrl || frame.image?.dataUrl || frame.image || frame.imageData?.dataUrl || frame.imageData || frame.thumbnail || (artwork instanceof Map ? artwork.get(frame.id) : artwork?.[frame.id]));
    return image ? `<img src="${image}" alt="Storyboard frame ${esc(frame.id)}">` : '';
  }

  const frameKey=(id)=>{const m=String(id||'').match(/^(\d+)-(\d+)/);return m?[Number(m[1]),Number(m[2])]:[Infinity,Infinity];};
  const sortFrames=(frames)=>[...(frames||[])].sort((a,b)=>{const ka=frameKey(a.id),kb=frameKey(b.id);return ka[0]-kb[0]||ka[1]-kb[1];});
  function sceneRows(scene, artwork) {
    const frames = scene.shotOrder ? [...(scene.frames || [])] : sortFrames(scene.frames);
    const requirements = [...(scene.requirements || []), ...frames.flatMap((frame) => frame.requirements || [])];
    const wardrobe = requirements.filter((item) => /wardrobe|costume|outfit|look/i.test(item));
    const changes = wardrobe.filter((item) => /wardrobe change/i.test(item));
    const looks = wardrobe.filter((item) => !changes.includes(item));
    const other = requirements.filter((item) => !wardrobe.includes(item));
    const frameIds = frames.map((frame) => frame.id).filter(Boolean);
    const frameMarkup = frames
      .map((frame) => imageFor(frame, artwork))
      .filter(Boolean)
      .map((img) => `<div class="frame-slot">${img}</div>`)
      .join('');
    const description = [
      `<strong>${esc(scene.heading || `Scene ${scene.number || ''}`)}</strong>`,
      ...frames.filter((frame) => frame.description && frame.description !== scene.heading)
        .map((frame) => `<div>${esc(frame.description)}</div>`),
    ].join('');
    const wardrobeMarkup = looks.length ? `<div class="wardrobe">${looks.map(esc).join(' / ')}</div>` : '';
    const changeMarkup = changes.length ? `<div class="wardrobe-change">${changes.map(esc).join(' / ')}</div>` : '';
    return `<tr class="scene">
      <td class="frames">${esc(frameIds.join('\n') || scene.number || '')}</td>
      <td class="art">${frameMarkup}</td>
      <td class="description">${description}${wardrobeMarkup}</td>
      <td class="cast">${esc((scene.characters || []).join('\n'))}</td>
      <td></td>
      <td class="requirements">${other.map((item) => `<div>${esc(item)}</div>`).join('')}${changeMarkup}</td>
    </tr>`;
  }

  function eventRows(day, artwork) {
    return (day.events || []).map((event) => {
      if (['Production Call', 'Breakfast RTS', 'General Crew Call'].includes(event.kind)) {
        return `<tr class="call"><td colspan="4"></td><td>${time(event.start)}</td><td>${esc(event.kind)}</td></tr>`;
      }
      if (event.kind === 'SET' || event.kind === 'SHOOT') {
        const label = event.kind;
        const scenes = event.sceneNumbers?.length ? ` · Scenes ${event.sceneNumbers.map(esc).join(', ')}` : '';
        const band = `<tr class="band ${label === 'SHOOT' ? 'shoot' : ''}"><td colspan="4">${esc(event.location || 'LOCATION TBD')}${scenes}</td><td>${duration(event)}</td><td>${label}</td></tr>`;
        return label === 'SHOOT' ? band + (event.scenes || []).map((scene) => sceneRows(scene, artwork)).join('') : band;
      }
      if (event.kind === 'Company Move') {
        const tr = event.travel;
        const note = tr?.source === 'google_maps'
          ? `GPS: ${esc(tr.durationText)}${tr.distanceText ? ` · ${esc(tr.distanceText)}` : ''} (${esc(tr.weekday)} ${esc(tr.departureTime)})`
          : tr?.toAddress
            ? `Move to ${esc(tr.toAddress)}`
            : 'Move to next setup';
        return `<tr class="move"><td colspan="4">COMPANY MOVE · ${esc(event.location || 'LOCATION TBD')}</td><td>${duration(event)}</td><td>${note}</td></tr>`;
      }
      if (['Lunch', 'Camera Wrap', 'Crew Out'].includes(event.kind)) {
        const clock = event.start === event.end ? time(event.start) : duration(event);
        if (event.kind === 'Lunch') {
          return `<tr class="call lunch"><td colspan="4"></td><td>${clock}</td><td>Lunch</td></tr>`;
        }
        return `<tr class="call"><td colspan="4"></td><td>${clock}</td><td>${esc(event.kind)}</td></tr>`;
      }
      return '';
    }).join('');
  }

  function renderScheduleHtml(days, info = {}, artwork = new Map()) {
    if (!Array.isArray(days) || !days.length) throw new Error('Build a schedule before exporting HTML.');
    const title = esc(cleanText(info.title || 'Shooting Schedule'));
    const pages = days.map((day) => {
      const location = esc((day.locations || []).join(' · ') || 'LOCATION TBD');
      const warnings = day.warnings?.length || 0;
      const logo = safeImage(info.logoDataUrl);
      const imported = day.timingSource === 'imported';
      const source = imported
        ? `SOURCE TIMES IMPORTED${warnings ? ` · ${warnings} SOURCE WARNING(S)` : ''}`
        : '';
      return `<section class="day-page">
        <header class="masthead">
          <div class="meta">DAY: ${esc(weekdayLabel(day))}<br>DATE: ${esc(dateLabel(day.date))}<br>DAY: ${esc(day.number)} of ${days.length}</div>
          <div class="brand">${logo ? `<img src="${logo}" alt="Project logo">` : title}</div>
          <div class="meta right">${location}<br>${esc(info.address || '')}${info.hospital ? `<br>Nearest Hospital: ${esc(info.hospital)}` : ''}</div>
        </header>
        <div class="source${imported ? '' : ' estimated'}">${source}</div>
        ${warnings ? `<div class="warnings">${day.warnings.map(esc).join(' · ')}</div>` : ''}
        <table><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"><col class="c5"><col class="c6"></colgroup>
          <thead><tr><th colspan="2">FRAMES</th><th>SCENE DESCRIPTION</th><th>CAST</th><th>TIMES</th><th>SCENE REQUIREMENTS</th></tr></thead>
          <tbody>${eventRows(day, artwork)}</tbody>
        </table>
        <footer><span></span><span>Page ${esc(day.number)}</span><span></span></footer>
      </section>`;
    }).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
      <style>
        @page{size:letter landscape;margin:.28in}
        *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        body{margin:0;color:#111;font:7.5pt/1.12 Rockwell,Arial,sans-serif;background:#fff}
        .day-page{break-after:page;page-break-after:always}
        .day-page:last-child{break-after:auto;page-break-after:auto}
        .masthead{display:grid;grid-template-columns:23% 45% 32%;align-items:center;min-height:.58in}
        .meta{font-weight:bold;line-height:1.28}.right{text-align:right;word-break:normal;overflow-wrap:normal;hyphens:none}
        .brand{text-align:center;font-size:14pt;font-weight:bold}.brand img{max-width:90%;max-height:.50in;object-fit:contain}
        .source{text-align:center;height:12px;font-size:6pt;font-weight:bold;color:#555}
        .source.estimated{color:#f00}.warnings{color:#8a4b08;font:6pt Arial,sans-serif;padding:0 2px 3px}
        table{width:100%;border-collapse:collapse;table-layout:fixed}
        .c1{width:5%}.c2{width:18%}.c3{width:27%}.c4{width:11%}.c5{width:7%}.c6{width:32%}
        th,td{border:1px solid #111;padding:2.5px 3px;vertical-align:top;white-space:pre-line;word-break:normal;overflow-wrap:break-word}
        th{height:16px;text-align:center;font-weight:bold;font-size:7.5pt}
        tr{break-inside:avoid;page-break-inside:avoid}
        tr.scene{break-inside:auto;page-break-inside:auto}
        .band td,.move td{background:#ccc;font-weight:bold;text-align:center;vertical-align:middle;border-top:2px solid #111;border-bottom:2px solid #111}
        .band td:nth-of-type(2),.move td:nth-of-type(2){font-weight:normal}
        .shoot td{color:#111}
        .shoot td:nth-of-type(2){color:#f00;font-weight:normal}.shoot td:nth-of-type(3){color:#f00;font-weight:bold}
        .call td{height:14px;font-weight:bold;vertical-align:middle}.call td:nth-of-type(2){font-weight:normal}
        .lunch td{background:#F4B183;border-top:2px solid #111;border-bottom:2px solid #111}
        .scene td{min-height:.72in}
        .frames,.cast{text-align:center}
        .description{text-align:center;vertical-align:middle;font-weight:bold}
        .requirements{vertical-align:top;font-weight:bold}
        .frame-slot{min-height:.88in;max-height:1.25in;display:flex;align-items:center;justify-content:center;overflow:hidden;margin-bottom:4px;break-inside:avoid;page-break-inside:avoid}
        .frame-slot:last-child{margin-bottom:0}
        .frame-slot img{width:100%;height:100%;max-height:1.25in;object-fit:contain;border-radius:2px}
        .wardrobe{background:#93c47d;font-weight:bold;text-align:center;margin:3px -2px 0;padding:2px}.wardrobe-change{background:#b6d7a8;font-weight:bold;text-align:center;margin:3px -2px 0;padding:2px}
        footer{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;margin:6px 4px 0;border-top:1px solid #111;padding-top:3px;font-size:8pt}
        footer span:nth-child(2){text-align:center}footer span:last-child{text-align:right}
        @media screen{body{background:#eee}.day-page{background:#fff;margin:16px auto;padding:.28in;width:10.44in;min-height:7.94in;box-shadow:0 2px 12px #0002}}
        @media print{body{background:#fff}.day-page{width:100%;margin:0;padding:0;break-before:page;page-break-before:always;break-after:page;page-break-after:always}.day-page:first-child{break-before:auto;page-break-before:auto}.day-page:last-child{break-after:auto;page-break-after:auto}.frame-slot{min-height:.70in;max-height:1.05in;margin-bottom:3px}.frame-slot img{max-height:1.05in}}
      </style></head><body>${pages}</body></html>`;
  }

  function renderSchedulePageImagesHtml(images, title = 'Shooting Schedule') {
    if (!Array.isArray(images) || !images.length) throw new Error('Export schedule pages from Figma first.');
    const sources = images.map(safeImage);
    if (sources.some(source => !source)) throw new Error('Figma schedule pages must be embedded PNG, JPEG, or WebP images.');
    const pages = sources.map((source, index) => `<section class="page"><img src="${source}" alt="Schedule page ${index + 1}"></section>`).join('');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
      <style>@page{size:letter landscape;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#eee}.page{width:100%;break-after:page;page-break-after:always;background:#fff}.page:last-child{break-after:auto;page-break-after:auto}.page img{display:block;width:100%;height:auto}@media screen{.page{max-width:11in;margin:16px auto;box-shadow:0 2px 12px #0002}}</style></head><body>${pages}</body></html>`;
  }

  return { renderScheduleHtml, renderSchedulePageImagesHtml };
});
