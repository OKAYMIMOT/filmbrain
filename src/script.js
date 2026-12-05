// Deterministic screenplay parser: scene headings, characters, length in eighths.
const HEAD = /^\s*(?:(\d+[A-Z]{0,2})[.\s]+)?((?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|I\/E)\.?)\s+(.+?)(?:\s+\d+[A-Z]{0,2})?\s*$/;
const TOD = /(DAWN|MORNING|DAY|AFTERNOON|DUSK|SUNSET|EVENING|NIGHT|CONTINUOUS|LATER|MAGIC HOUR)/;
const NOT_CHAR = /^(CUT TO|FADE|SMASH|DISSOLVE|INT|EXT|THE END|TITLE|SUPER|CONTINUED)/;
function parseScript(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const scenes = []; let cur = null; let auto = 0;
  const push = () => { if (!cur) return;
    cur.body = cur.lines.join('\n').trim();
    cur.eighths = Math.max(1, Math.round(cur.lines.filter(l => l.trim()).length / 55 * 8));
    cur.characters = [...cur.chars]; delete cur.lines; delete cur.chars; scenes.push(cur); };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], m = l === l.toUpperCase() ? l.match(HEAD) : null;
    if (m) {
      push();
      const parts = m[3].split(/\s+-\s+/);
      const last = parts[parts.length - 1];
      const tod = parts.length > 1 && TOD.test(last) ? parts.pop() : (m[3].match(TOD)?.[1] || '');
      cur = { number: m[1] || String(++auto), heading: l.trim(), int_ext: m[2].replace('.', ''),
        location: parts.join(' - ').trim(), tod, lines: [], chars: new Set() };
      continue;
    }
    if (!cur) continue;
    cur.lines.push(l);
    const prev = (lines[i - 1] || '').trim(), next = (lines[i + 1] || '').trim();
    const cue = l.trim().replace(/\s*\((V\.O\.|O\.S\.|CONT'D|O\.C\.)\)\s*$/, '');
    if (prev === '' && next !== '' && /^[A-Z][A-Z0-9 .'\-]{1,30}$/.test(cue) && !NOT_CHAR.test(cue)) cur.chars.add(cue);
  }
  push(); return scenes;
}
module.exports = { parseScript };
