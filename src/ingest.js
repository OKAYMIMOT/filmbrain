const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { namedImageShot } = require('./production_input');
function extractHtmlText(html) {
  const figma = [...String(html).matchAll(/<iframe\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/gi)]
    .map(m => m[2].replace(/&amp;/g, '&'))
    .find(src => /(?:figma\.com|figma\.com\/proto)/i.test(src));
  const visible = String(html).replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(?:iframe|svg)\b[^>]*>[\s\S]*?<\/(?:iframe|svg)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  return `${figma ? `__FIGMA_STORYBOARD_URL__\t${figma}\n` : ''}${visible}`;
}
const figmaStoryboardUrl = text => String(text || '').match(/^__FIGMA_STORYBOARD_URL__\t(.+)$/m)?.[1] || '';
async function extractText(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.txt', '.fountain', '.md', '.csv', '.tsv', '.eml', '.json'].includes(ext)) return fs.readFileSync(file, 'utf8');
  if (['.html','.htm'].includes(ext)) return extractHtmlText(fs.readFileSync(file,'utf8'));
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
    let currentDay='';
    const text=(await require('pdf-parse')(fs.readFileSync(file),{pagerender:async page=>{
      const content=await page.getTextContent({normalizeWhitespace:true,disableCombineTextItems:true});
      const items=content.items.map(i=>({text:String(i.str||'').trim(),x:i.transform[4],y:i.transform[5]})).filter(i=>i.text);
      const baselines=new Map();for(const i of items){const y=Math.round(i.y);if(!baselines.has(y))baselines.set(y,[]);baselines.get(y).push(i)}
      const leftLines=[...baselines].map(([y,a])=>({y,items:a.filter(i=>i.x<140).sort((x,z)=>x.x-z.x),text:a.filter(i=>i.x<140).sort((x,z)=>x.x-z.x).map(i=>i.text).join('').replace(/\s+/g,'')}));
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
    }})).text;
    return text;
  }
  if (ext === '.docx') return (await require('mammoth').extractRawText({ path: file })).value;
  if (['.xlsx', '.xls', '.xlsm'].includes(ext)) { const X = require('xlsx'); const wb = X.readFile(file);
    return wb.SheetNames.map(n => `## ${n}\n` + X.utils.sheet_to_csv(wb.Sheets[n])).join('\n'); }
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
    const shot=namedImageShot(file);
    return shot?`__SHOT__\t${shot}\t\t\t\t\t`:'';
  }
  throw new Error(`Unsupported file type: ${ext}`);
}
async function ingest(db, key, file, ai) {
  const buf = fs.readFileSync(file), hash = crypto.createHash('sha256').update(buf).digest('hex');
  const dup = db.prepare('SELECT id,text FROM documents WHERE hash=?').get(hash);
  if (dup) {
    // Reprocess an already-added HTML Figma wrapper after upgrading the importer.
    if (['.html','.htm'].includes(path.extname(file).toLowerCase())) {
      const refreshed = await extractText(file), figmaUrl = figmaStoryboardUrl(refreshed);
      if (figmaUrl && !figmaStoryboardUrl(dup.text)) db.prepare("UPDATE documents SET text=?,kind='storyboard',stage='pre-production',confidence=1,reasoning=?,summary=?,status='pending' WHERE id=?")
        .run(refreshed,'Figma storyboard link detected. Connect Figma to import its frames.','Figma storyboard link detected. Frames are hosted by Figma.',dup.id);
    }
    return { id: dup.id, duplicate: true };
  }
  const name = path.basename(file), text = await extractText(file);
  let c = { kind: 'other', stage: 'unknown', confidence: 0, reasoning: 'Image or empty file: needs manual classification.', summary: '' };
  if (figmaStoryboardUrl(text)) c = {kind:'storyboard',stage:'pre-production',confidence:1,reasoning:'Figma storyboard link detected. The HTML file points to a live Figma board; connect Figma to import its frames.',summary:'Figma storyboard link detected. Frames are hosted by Figma.'};
  else if (text.trim()) c = await ai.classify(key, name, text);
  const id = db.prepare('INSERT INTO documents(name,path,hash,text,kind,stage,confidence,reasoning,summary) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(name, file, hash, text, c.kind, c.stage, c.confidence, c.reasoning, c.summary).lastInsertRowid;
  db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('ingest', `${name} -> ${c.kind} (${c.confidence})`);
  return { id, duplicate: false };
}
module.exports = { ingest, extractText, extractHtmlText, figmaStoryboardUrl };
