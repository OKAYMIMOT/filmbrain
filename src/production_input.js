// Parse storyboard/shot-board exports into AD-ready scene records without a screenplay.
const DAY = /^DAY\s+(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|\d+)\b/i;
const ORD = {ONE:1,TWO:2,THREE:3,FOUR:4,FIVE:5,SIX:6,SEVEN:7,EIGHT:8,NINE:9,TEN:10};
const ID = /^\s*(\d{1,3}[A-Z]?(?:-\d{1,3}[A-Z]?)?)\s*(.*)$/i;
const TOD = /\b(DAY\s*&\s*NIGHT|DAWN|MORNING|DAY|AFTERNOON|DUSK|SUNSET|EVENING|NIGHT|POST-GAME|CONTINUOUS|LATER)\b/i;
const INTERIOR = /\b(INT\.?\s*\/?\s*EXT\.?|EXT\.?\s*\/?\s*INT\.?|INT\.?|EXT\.?|I\/E)\b/i;
function dayNumber(v) { return Number(ORD[String(v).toUpperCase()] || v); }
function isStoryboard(name, text='') {
  const rows = (String(text).match(/^\s*(?:__SHOT__\t|\d{1,3}[A-Z]?(?:-\d{1,3}[A-Z]?)?\s*$)/gim)||[]).length;
  return rows >= 3 && (/storyboard|shot.?list|board|DSG\s*-\s*Day/i.test(name) || /\bDAY\s+(?:ONE|TWO|THREE|\d+)\b/i.test(text));
}
function parseStoryboard(text, name='') {
  const lines=String(text||'').replace(/\r/g,'').split('\n'), rows=[]; let day=null, row=null;
  const flush=()=>{if(row){rows.push(row);row=null}};
  for(const raw of lines){const line=raw.trim();if(!line)continue;const dm=line.match(DAY);if(dm){flush();day=dayNumber(dm[1]);continue}
    if(line.startsWith('__SHOT__\t')){flush();const f=line.split('\t');row={shot:f[1].toUpperCase(),day,parts:[f[2],`${f[3]} ${f[4]}`,...(f[5]||'').split('|'),...(f[6]||'').split('|')].filter(Boolean)};continue}
    const m=line.match(ID);if(m && (line===m[1] || /^\d/.test(line))){
      // Scene-shot IDs are short numeric tokens; avoid treating numbered prose as a slate.
      const tail=m[2].trim(); if(!tail && /\d+-\d+/.test(m[1])){flush();row={shot:m[1].toUpperCase(),day,parts:[]};continue}
      if(tail && /^(?:[A-Z][A-Z0-9 .'’()-]{2,}|[A-Z])/i.test(tail) && /\d+-\d+/.test(m[1])){flush();row={shot:m[1].toUpperCase(),day,parts:[tail]};continue}
    }
    if(row)row.parts.push(line);
  }
  flush();
  const byScene=new Map();
  for(const r of rows){const [sceneNo,shotNo]=r.shot.split('-'), p=r.parts;
    const locIx=p.findIndex((x,i)=>INTERIOR.test(x)||(i>0&&x.length<110&&/(?:DAY|NIGHT|MORNING|DUSK|POST-GAME)$/i.test(x)));
    const rawLoc=locIx<0?'':p[locIx], prefixMatch=rawLoc.match(INTERIOR), prefixAt=prefixMatch?prefixMatch.index:-1;
    let description=p.slice(0,locIx<0?p.length:locIx).concat(prefixAt>0?[rawLoc.slice(0,prefixAt).trim()]:[]).filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
    const locLine=prefixAt>0?rawLoc.slice(prefixAt):rawLoc;
    const mloc=locLine.match(/^(INT\.?\s*\/?\s*EXT\.?|EXT\.?\s*\/?\s*INT\.?|INT\.?|EXT\.?|I\/E)\s*(.*)$/i);
    const intExt=(mloc?.[1]||'').replace(/\./g,'').toUpperCase(), rest=mloc?.[2]||locLine;
    let tm=rest.match(TOD);if(!tm){const end=rest.match(/(DAY\s*&\s*NIGHT|POST-GAME|MORNING|AFTERNOON|EVENING|NIGHT|DAWN|DUSK|SUNSET|DAY)$/i);if(end)tm={0:end[0],index:end.index,1:end[1]}}
    const tod=tm?.[1]?.toUpperCase()||'';
    const location=(tm?rest.slice(0,tm.index)+rest.slice(tm.index+tm[0].length):rest).trim().replace(/[\s,;-]+$/,'')||'Location TBD';
    const after=locIx<0?[]:p.slice(locIx+1), bgIx=after.findIndex(x=>/^BG\s*x?\d+/i.test(x));
    const castLines=after.slice(0,bgIx<0?after.length:bgIx).filter(x=>!/^\d+$/.test(x));
    const frameNotes=after.slice(bgIx<0?castLines.length:bgIx+1).filter(x=>!/^\d+$/.test(x));
    const req=[...(bgIx>=0?[after[bgIx]]:[]),...p.concat(after).filter(x=>/\b(?:wardrobe|costume|outfit|wardrobe change)\b/i.test(x))];
    const characters=castLines.map(x=>x.replace(/\s+(?:WIDE|CLOSE|CU|ECU|OTS|LOW|MED|LONG|CAMERA|DRONE|RONIN)\b.*$/i,'').trim()).filter(x=>x&&x.length<65 && !/^(?:wide|close|cu|ecu|ots|low|med|long|camera|drone|ronin|tbd|lorem|INT\b|EXT\b)\b/i.test(x) && !/\b(?:wardrobe|costume|outfit|wardrobe change)\b/i.test(x));
    const key=String(sceneNo), shot={id:r.shot,description,frame:frameNotes.join(' ').trim(),requirements:req};
    if(!byScene.has(key))byScene.set(key,{number:key,heading:description||`Scene ${key}`,int_ext:intExt,location,tod,characters:[],eighths:0,body:'',day_hint:r.day||null,frames:[],requirements:[],source_order:rows.indexOf(r)});
    const s=byScene.get(key);s.frames.push(shot);s.characters=[...new Set([...s.characters,...characters])];s.requirements=[...new Set([...s.requirements,...req])];
    if(!s.heading||s.heading===`Scene ${key}`)s.heading=description;
    if(!s.day_hint&&r.day)s.day_hint=r.day;
  }
  return [...byScene.values()].map(s=>({...s,body:JSON.stringify({frames:s.frames,requirements:s.requirements})}));
}
module.exports={isStoryboard,parseStoryboard,dayNumber};
