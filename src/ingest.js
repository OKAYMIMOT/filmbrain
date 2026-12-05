const fs = require('fs'), path = require('path'), crypto = require('crypto');
async function extractText(file) {
  const ext = path.extname(file).toLowerCase();
  if (['.txt', '.fountain', '.md', '.csv', '.eml', '.json'].includes(ext)) return fs.readFileSync(file, 'utf8');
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
  if (ext === '.pdf') return (await require('pdf-parse')(fs.readFileSync(file))).text;
  if (ext === '.docx') return (await require('mammoth').extractRawText({ path: file })).value;
  if (['.xlsx', '.xls'].includes(ext)) { const X = require('xlsx'); const wb = X.readFile(file);
    return wb.SheetNames.map(n => `## ${n}\n` + X.utils.sheet_to_csv(wb.Sheets[n])).join('\n'); }
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return ''; // image analysis arrives in Phase 4 (vision)
  throw new Error(`Unsupported file type: ${ext}`);
}
async function ingest(db, key, file, ai) {
  const buf = fs.readFileSync(file), hash = crypto.createHash('sha256').update(buf).digest('hex');
  const dup = db.prepare('SELECT id FROM documents WHERE hash=?').get(hash);
  if (dup) return { id: dup.id, duplicate: true };
  const name = path.basename(file), text = await extractText(file);
  let c = { kind: 'other', stage: 'unknown', confidence: 0, reasoning: 'Image or empty file: needs manual classification.', summary: '' };
  if (text.trim()) c = await ai.classify(key, name, text);
  const id = db.prepare('INSERT INTO documents(name,path,hash,text,kind,stage,confidence,reasoning,summary) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(name, file, hash, text, c.kind, c.stage, c.confidence, c.reasoning, c.summary).lastInsertRowid;
  db.prepare('INSERT INTO history(action,detail) VALUES(?,?)').run('ingest', `${name} -> ${c.kind} (${c.confidence})`);
  return { id, duplicate: false };
}
module.exports = { ingest, extractText };
