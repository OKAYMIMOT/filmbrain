const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { namedImageShot } = require('./production_input');
const { parseSchedulePdf } = require('../figma-plugin/rop_schedule');
const { extractPageImages } = require('./pdf_images');
function extractHtmlText(html, baseDir = '') {
  const figma = [...String(html).matchAll(/<iframe\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/gi)]
    .map(m => m[2].replace(/&amp;/g, '&'))
    .find(src => /(?:figma\.com|figma\.com\/proto)/i.test(src));
  const images = [...String(html).matchAll(/<img\b([^>]*)>/gi)].map((m, idx) => {
    const attrs = m[1];
    const src = attrs.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2]?.trim() || '';
    const alt = attrs.match(/\balt\s*=\s*(["'])(.*?)\1/i)?.[2]?.trim() || '';
    let dataUrl = /^data:image\//i.test(src) ? src : '';
    if (!dataUrl && src && baseDir && !/^https?:\/\//i.test(src)) {
      const resolved = path.resolve(baseDir, src);
      if (fs.existsSync(resolved)) {
        const ext = path.extname(resolved).toLowerCase().replace('.', '') || 'png';
        dataUrl = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${fs.readFileSync(resolved).toString('base64')}`;
      }
    }
    if (!dataUrl) return '';
    const shotMatch = `${alt} ${src}`.match(/\b(\d{1,3}[A-Z]?[-.\s]\d{1,3}[A-Z]?)\b/i);
    const key = shotMatch ? shotMatch[1].replace(/[.\s]+/g, '-').toUpperCase() : `IMG_${idx + 1}`;
    return `__HTML_IMAGE__\t${key}\t${dataUrl}`;
  }).filter(Boolean).join('\n');
  const visible = String(html).replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:iframe|svg)\b[^>]*>[\s\S]*?<\/(?:iframe|svg)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  return `${figma ? `__FIGMA_STORYBOARD_URL__\t${figma}\n` : ''}${images ? `${images}\n` : ''}${visible}`;
}
const figmaStoryboardUrl = text => String(text || '').match(/^__FIGMA_STORYBOARD_URL__\t(.+)$/m)?.[1] || '';
async function refreshHtmlDocument(db, document) {
  const ext = path.extname(document?.path || '').toLowerCase();
  if (!['.html', '.htm'].includes(ext) || figmaStoryboardUrl(document.text) || !document.path || !fs.existsSync(document.path)) return document;
  const text = await extractText(document.path);
  if (text !== document.text) db.prepare('UPDATE documents SET text=? WHERE id=?').run(text, document.id);
  return { ...document, text };
}
async function extractPdf(file, pdfParse = require('pdf-parse')) {
  let currentDay = '';
  const pages = [];
  const pageImages = [];
  const result = await pdfParse(fs.readFileSync(file), { pagerender: async page => {
    const content=await page.getTextContent({normalizeWhitespace:true,disableCombineTextItems:true});
    const items=content.items.map(i=>({text:String(i.str||'').trim(),x:i.transform[4],y:i.transform[5]})).filter(i=>i.text);
    const pageNumber=Number(page.pageNumber)||pages.length+1,view=page.view||[0,0,1920,1080];
    pages[pageNumber-1]={width:view[2]-view[0],items};
    pageImages[pageNumber-1]=await extractPageImages(page);
    const baselines=new Map();for(const i of items){const y=Math.round(i.y);if(!baselines.has(y))baselines.set(y,[]);baselines.get(y).push(i)}
    const leftLines=[...baselines].map(([y,a])=>({y,items:a.filter(i=>i.x<140).sort((x,z)=>x.x-z.x),text:a.filter(i=>i.x<140).sort((x,z)=>x.x-z.x).map(i=>i.text).join('').replace(/\s+/g,'')})).sort((a,b)=>b.y-a.y);
    const dayLine=[...baselines].map(([y,a])=>({y,text:a.filter(i=>i.x<400).sort((x,z)=>x.x-z.x).map(i=>i.text).join('').replace(/\s+/g,'')})).find(i=>/^DAY(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|\d+)$/i.test(i.text));if(dayLine)currentDay=dayLine.text.replace(/^DAY/i,'DAY ');
    const slates=leftLines.filter(i=>/^\d{1,3}[A-Z]?-\d{1,3}[A-Z]?$/i.test(i.text)).map(i=>({y:i.y,text:i.text})).sort((a,b)=>b.y-a.y);
    if(!slates.length)return items.sort((a,b)=>b.y-a.y||a.x-b.x).map(i=>i.text).join('\n');
    const rows=[];if(currentDay)rows.push(currentDay);
    for(let n=0;n<slates.length;n++){
      const slate=slates[n],upper=n===0?Infinity:(slates[n-1].y+slate.y)/2,lower=n===slates.length-1?-Infinity:(slate.y+slates[n+1].y)/2;
      const cell=items.filter(i=>i.y<=upper&&i.y>lower&&i!==slate);
      const get=(lo,hi)=>cell.filter(i=>i.x>=lo&&i.x<hi).sort((a,b)=>b.y-a.y||a.x-b.x).map(i=>i.text).join(' ').replace(/\s+/g,' ').trim();
      const cellLines=(lo,hi)=>{const m=new Map();for(const i of cell.filter(i=>i.x>=lo&&i.x<hi)){const key=Math.round(i.y);if(!m.has(key))m.set(key,[]);m.get(key).push(i)}return [...m].sort((a,b)=>b[0]-a[0]).map(([,a])=>a.sort((x,y)=>x.x-y.x).map(x=>x.text).join(' ').trim()).filter(Boolean)};
      let description=get(140,840).replace(/\bDAY\s*(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\b/ig,'').replace(/^\s*(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN)\s+/i,'').trim(),location=get(840,1190),tod=get(1190,1280);
      if(!tod){const tm=location.match(/\s*(POST-GAME|MORNING|AFTERNOON|EVENING|NIGHT|DAWN|DUSK|SUNSET|DAY)$/i);if(tm){tod=tm[1];location=location.slice(0,tm.index).trim()}}
      const crew=cellLines(1280,1610).join('|'),frames=cellLines(1610,1e6).join('|');
      rows.push(`__SHOT__\t${slate.text.toUpperCase()}\t${description}\t${location}\t${tod}\t${crew}\t${frames}`);
    }
    return rows.join('\n');
  }});
  const parsed=parseSchedulePdf(pages.filter(Boolean));
  if (parsed.recognized) {
    const allImgs = pageImages.flat().filter(Boolean);
    let imgIdx = 0;
    for (const day of parsed.days || []) {
      for (const ev of day.events || []) {
        if (ev.kind !== 'SHOOT') continue;
        for (const sc of ev.scenes || []) {
          for (const fr of sc.frames || []) {
            const key = String(fr.id || '').trim().replace(/[.\s]+/g, '-').toUpperCase();
            if (!fr.imageDataUrl && key && byId.has(key)) fr.imageDataUrl = byId.get(key);
          }
        }
      }
    }
  }
  return {text:result.text,schedule:parsed.recognized?parsed:null};
}
async function extractText(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.txt', '.fountain', '.md', '.csv', '.tsv', '.eml', '.json'].includes(ext)) return fs.readFileSync(file, 'utf8');
  if (['.html','.htm'].includes(ext)) return extractHtmlText(fs.readFileSync(file,'utf8'), path.dirname(file));
  if (ext === '.fdx') {
    const xml = fs.readFileSync(file, 'utf8');
    const out = [];
    for (const m of xml.matchAll(/<Paragraph\b[^>]*Type="([^"]*)"[^>]*>([\s\S]*?)<\/Paragraph>/gi)) {
      const t = m[2].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
      if (!t) continue;
      out.push(m[1].toLowerCase() === 'character' ? '\n' + t.toUpperCase() : t);
    }
    return out.join('\n');
  }
  if (ext === '.pdf') {
    return (await extractPdf(file)).text;
  }
  if (ext === '.docx') return (await require('mammoth').extractRawText({ path: file })).value;
  if (['.xlsx', '.xls', '.xlsm'].includes(ext)) { const X = require('xlsx'); const wb = X.readFile(file);
    return wb.SheetNames.map(n => `## ${n}\n` + X.utils.sheet_to_csv(wb.Sheets[n])).join('\n'); }
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
    const shot=namedImageShot(file);
    if(shot)return `__SHOT__\t${shot}\t\t\t\t\t`;
    try{
      const Tesseract=require('tesseract.js');
      const {data:{text}}=await Tesseract.recognize(file,'eng');
      const lines=String(text||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
      const idLine=lines.find(l=>/\b\d{1,3}[A-Z]?\s*-\s*\d{1,3}[A-Z]?\b/i.test(l));
      const m=idLine?.match(/\b(\d{1,3}[A-Z]?)\s*-\s*(\d{1,3}[A-Z]?)\b/i);
      const ocrShot=m?`${m[1]}-${m[2]}`.toUpperCase():'';
      const desc=lines.filter(l=>l!==idLine).join(' ').trim();
      return ocrShot?`__SHOT__\t${ocrShot}\t${desc}\t\t\t\t`:lines.join('\n');
    }catch{return '';}
  }
  throw new Error(`Unsupported file type: ${ext}`);
}
async function ingest(db, key, file, ai, options = {}) {
  const buf = fs.readFileSync(file), hash = crypto.createHash('sha256').update(buf).digest('hex');
  const ext = path.extname(file).toLowerCase();
  const dup = db.prepare('SELECT id,text,schedule_json FROM documents WHERE hash=?').get(hash);
  if (dup) {
    // Reprocess an already-added HTML Figma wrapper after upgrading the importer.
    if (['.html','.htm'].includes(ext)) {
      const refreshed = await extractText(file), figmaUrl = figmaStoryboardUrl(refreshed);
      if (figmaUrl && !figmaStoryboardUrl(dup.text)) db.prepare("UPDATE documents SET text=?,kind='storyboard',stage='pre-production',confidence=1,reasoning=?,summary=?,status='pending' WHERE id=?")
        .run(refreshed,'Figma storyboard link detected. Connect Figma to import its frames.','Figma storyboard link detected. Frames are hosted by Figma.',dup.id);
    }
    if (ext === '.pdf' && !dup.schedule_json) {
      const { text, schedule } = await extractPdf(file, options.pdfParse);
      if (schedule) db.prepare("UPDATE documents SET text=?,schedule_json=?,kind='storyboard',stage='pre-production',confidence=1,reasoning=?,summary=?,status='pending' WHERE id=?")
        .run(text,JSON.stringify(schedule),'ROP schedule PDF detected. Source event times are preserved.','Source schedule rows and timings imported from PDF.',dup.id);
    }
    return { id: dup.id, duplicate: true };
  }
  const name = path.basename(file), extracted = ext === '.pdf'
    ? await extractPdf(file, options.pdfParse)
    : { text: await extractText(file), schedule: null };
  const { text, schedule } = extracted;
  let c = { kind: 'other', stage: 'unknown', confidence: 0, reasoning: 'Image or empty file: needs manual classification.', summary: '' };
  if (figmaStoryboardUrl(text)) c = {kind:'storyboard',stage:'pre-production',confidence:1,reasoning:'Figma storyboard link detected. The HTML file points to a live Figma board; connect Figma to import its frames.',summary:'Figma storyboard link detected. Frames are hosted by Figma.'};
  else if (schedule) c = {kind:'storyboard',stage:'pre-production',confidence:1,reasoning:'ROP schedule PDF detected. Source event times are preserved.',summary:'Source schedule rows and timings imported from PDF.'};
  else if (text.trim()) c = await ai.classify(key, name, text);
  const id = db.prepare('INSERT INTO documents(name,path,hash,text,kind,stage,confidence,reasoning,summary,schedule_json) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(name, file, hash, text, c.kind, c.stage, c.confidence, c.reasoning, c.summary, schedule?JSON.stringify(schedule):null).lastInsertRowid;
  db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('ingest', `${name} -> ${c.kind} (${c.confidence})`);
  return { id, duplicate: false };
}
module.exports = { ingest, extractText, extractPdf, extractHtmlText, figmaStoryboardUrl, refreshHtmlDocument };
