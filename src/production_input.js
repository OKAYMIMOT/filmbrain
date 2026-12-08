// Parse storyboard/shot-board exports into AD-ready scene records without a screenplay.
const { cleanPdfSpacing } = require('./text_clean');
const DAY = /^DAY\s+(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|\d+)\b/i;
const ORD = {ONE:1,TWO:2,THREE:3,FOUR:4,FIVE:5,SIX:6,SEVEN:7,EIGHT:8,NINE:9,TEN:10};
const ID = /^\s*(\d{1,3}[A-Z]?(?:[-.]\d{1,3}[A-Z]?)?)\s*(.*)$/i;
const TOD = /\b(DAY\s*&\s*NIGHT|DAWN|MORNING|DAY|AFTERNOON|DUSK|SUNSET|EVENING|NIGHT|POST-GAME|CONTINUOUS|LATER)\b/i;
const INTERIOR = /\b(INT\.?\s*\/?\s*EXT\.?|EXT\.?\s*\/?\s*INT\.?|INT\.?|EXT\.?|I\/E)\b/i;
function dayNumber(v) { return Number(ORD[String(v).toUpperCase()] || v); }
function normalizeShotId(value) {
  const match=String(value||'').trim().match(/^(?:(?:SHOT|FRAME|SLATE)\s*#?\s*)?(\d{1,3}[A-Z]?)[-.](\d{1,3}[A-Z]?)$/i);
  return match?`${match[1]}-${match[2]}`.toUpperCase():'';
}
function splitRecords(value) {
  const cleaned = cleanPdfSpacing(value);
  const rows=[];let row='',quoted=false;
  for(let i=0;i<cleaned.length;i++){
    const char=cleaned[i];
    if(char==='"'){if(quoted&&value[i+1]==='"'){row+='"';i++;continue}quoted=!quoted;}
    if((char==='\n'||char==='\r')&&!quoted){if(char==='\r'&&value[i+1]==='\n')i++;if(row.trim())rows.push(row);row='';continue}
    row+=char;
  }
  if(row.trim())rows.push(row);
  return rows;
}
function splitRow(line) {
  if(line.includes('\t'))return line.split('\t').map(value=>value.trim());
  if(!line.includes(','))return line.includes('|')?line.split('|').map(value=>value.trim()):[line.trim()];
  const cells=[];let cell='',quoted=false;
  for(let i=0;i<line.length;i++){
    const char=line[i];
    if(char==='"'){if(quoted&&line[i+1]==='"'){cell+='"';i++;continue}quoted=!quoted;continue}
    if(char===','&&!quoted){cells.push(cell.trim());cell='';continue}
    cell+=char;
  }
  cells.push(cell.trim());
  return cells;
}
function shotIdsInCell(value) {
  return String(value||'').split(/\r?\n/).map(normalizeShotId).filter(Boolean);
}
function shotIdsInRow(cells, columns) {
  if(columns?.scene>=0&&columns?.shotNumber>=0){
    const scene=String(cells[columns.scene]||'').trim().match(/^(\d{1,3}[A-Z]?)/i)?.[1];
    const shot=String(cells[columns.shotNumber]||'').trim().match(/^(\d{1,3}[A-Z]?)/i)?.[1];
    const combined=scene&&shot?normalizeShotId(`${scene}-${shot}`):'';
    if(combined)return[combined];
  }
  return cells.flatMap(shotIdsInCell);
}
function columnsFor(cells) {
  const index=pattern=>cells.findIndex(value=>pattern.test(String(value||'').trim().replace(/\s+/g,' ')));
  const shot=index(/^(?:FRAMES?|SHOT\s*(?:ID|#)|SLATE|FRAME\s*(?:ID|#))$/i);
  const scene=index(/^SCENE(?:\s*(?:ID|NO\.?|NUMBER|#))?$/i);
  const shotNumber=index(/^SHOT(?:\s*(?:NO\.?|NUMBER|#))?$/i);
  const description=index(/^(?:SCENE\s+DESCRIPTION|DESCRIPTION|ACTION)$/i);
  if(shot<0&&!(scene>=0&&shotNumber>=0))return null;
  const optional=pattern=>index(pattern);
  let frame=optional(/^(?:FRAME|SHOT)\s*(?:NOTES?|DESCRIPTION|FRAMING)$/i);
  if(frame<0&&shot>=0&&description===shot+2)frame=shot+1;
  return{
    shot,scene,shotNumber,description,frame,
    location:optional(/^LOCATION$/i),
    tod:optional(/^(?:TIME\s+OF\s+DAY|TOD)$/i),
    cast:optional(/^(?:CAST|CHARACTERS?)$/i),
    requirements:optional(/^(?:SCENE\s+REQUIREMENTS|REQUIREMENTS|PROPS)$/i),
  };
}
function namedImageShot(name) {
  const file=String(name||'').split(/[\\/]/).pop().replace(/\b\d{4}-\d{2}-\d{2}\b/g,'');
  if(!/\.(?:png|jpe?g|webp)$/i.test(file))return '';
  return file.match(/(?:^|[^A-Z0-9])(?:SCENE\s*)?(\d{1,3}[A-Z]?)[-_.](?:SHOT\s*)?(\d{1,3}[A-Z]?)(?=$|[^A-Z0-9])/i)?.slice(1).join('-').toUpperCase()||'';
}
function parseSlug(value) {
  const match=String(value||'').match(/^\s*(INT\.?\s*\/?\s*EXT\.?|EXT\.?\s*\/?\s*INT\.?|INT\.?|EXT\.?|I\/E)\s*(.*)$/i);
  if(!match)return{intExt:'',location:'',tod:''};
  let location=match[2],tod='';
  const time=location.match(TOD);
  if(time){tod=time[1].toUpperCase();location=(location.slice(0,time.index)+location.slice(time.index+time[0].length)).trim()}
  return{intExt:match[1].replace(/\./g,'').toUpperCase(),location:location.replace(/[\s,;-]+$/,''),tod};
}
function isStoryboard(name, text='') {
  const records=splitRecords(text);
  const columns=records.map(line=>columnsFor(splitRow(line))).find(Boolean);
  const rows=records.filter(line=>line.startsWith('__SHOT__\t')||shotIdsInRow(splitRow(line),columns).length);
  const hasHeader=!!columns;
  const named=/storyboard|shot.?list|board|DSG\s*-\s*Day/i.test(name);
  return !!namedImageShot(name)||(rows.length>=1&&(named||hasHeader||/\bDAY\s+(?:ONE|TWO|THREE|\d+)\b/i.test(text)));
}
function parseStoryboard(text, name='') {
  const lines=splitRecords(text), rows=[]; let day=null, row=null, columns=null;
  const flush=()=>{if(row){rows.push(row);row=null}};
  for(const raw of lines){const line=raw.trim();if(!line)continue;
    if(/^##\s/.test(line)){flush();columns=null;const sheetDay=line.match(/\bDAY\s*(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|\d+)\b/i);if(sheetDay)day=dayNumber(sheetDay[1]);continue}
    const dm=line.match(DAY);if(dm){flush();day=dayNumber(dm[1]);continue}
    if(line.startsWith('__SHOT__\t')){flush();const f=line.split('\t');row={shot:normalizeShotId(f[1]),day,parts:[f[2],`${f[3]} ${f[4]}`,...(f[5]||'').split('|'),...(f[6]||'').split('|')].filter(Boolean)};continue}
    const cells=splitRow(line),header=columnsFor(cells);
    if(header){flush();columns=header;continue}
    const ids=shotIdsInRow(cells,columns),idIndex=cells.findIndex(cell=>shotIdsInCell(cell).length);
    if(ids.length){
      flush();
      const valueAt=index=>index<0?'':String(cells[index]||'').trim();
      for(let i=0;i<ids.length;i++){
        const structured=columns?{
          description:valueAt(columns.description),
          frame:valueAt(columns.frame).split(/\r?\n/)[i]||valueAt(columns.frame),
          location:valueAt(columns.location),
          tod:valueAt(columns.tod),
          cast:valueAt(columns.cast),
          requirements:valueAt(columns.requirements),
        }:null;
        const parts=idIndex>=0?cells.slice(idIndex+1).filter(Boolean):[];
        rows.push({shot:ids[i],day,parts,structured});
      }
      continue;
    }
    const m=line.match(ID);if(m && (line===m[1] || /^\d/.test(line))){
      // Scene-shot IDs are short numeric tokens; avoid treating numbered prose as a slate.
      const shot=normalizeShotId(m[1]),tail=m[2].trim(); if(!tail && shot){flush();row={shot,day,parts:[]};continue}
      if(tail && shot && /^(?:[A-Z][A-Z0-9 .'’()-]{2,}|[A-Z])/i.test(tail)){flush();row={shot,day,parts:[tail]};continue}
    }
    if(row)row.parts.push(line);
  }
  flush();
  const byScene=new Map();
  for(const r of rows){const [sceneNo]=r.shot.split('-'), p=r.parts||[];
    let description,intExt,location,tod,characters,frameNotes,req;
    if(r.structured){
      description=r.structured.description;
      const headingSlug=parseSlug(description),locationSlug=parseSlug(r.structured.location);
      intExt=headingSlug.intExt||locationSlug.intExt;
      location=r.structured.location
        ? locationSlug.location||r.structured.location
        : headingSlug.location||'Location TBD';
      tod=r.structured.tod||headingSlug.tod||locationSlug.tod;
      characters=r.structured.cast.split(/\r?\n|\|/).map(value=>value.trim()).filter(value=>value&&!/^BG\s*x?\d+/i.test(value));
      frameNotes=r.structured.frame?[r.structured.frame]:[];
      req=r.structured.requirements.split(/\r?\n|\|/).map(value=>value.trim()).filter(Boolean);
    }else{
      const locIx=p.findIndex((x,i)=>INTERIOR.test(x)||(i>0&&x.length<110&&/(?:DAY|NIGHT|MORNING|DUSK|POST-GAME)$/i.test(x)));
      const rawLoc=locIx<0?'':p[locIx],prefixMatch=rawLoc.match(INTERIOR),prefixAt=prefixMatch?prefixMatch.index:-1;
      description=p.slice(0,locIx<0?p.length:locIx).concat(prefixAt>0?[rawLoc.slice(0,prefixAt).trim()]:[]).filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
      const locLine=prefixAt>0?rawLoc.slice(prefixAt):rawLoc;
      const mloc=locLine.match(/^(INT\.?\s*\/?\s*EXT\.?|EXT\.?\s*\/?\s*INT\.?|INT\.?|EXT\.?|I\/E)\s*(.*)$/i);
      intExt=(mloc?.[1]||'').replace(/\./g,'').toUpperCase();
      const rest=mloc?.[2]||locLine;
      let tm=rest.match(TOD);if(!tm){const end=rest.match(/(DAY\s*&\s*NIGHT|POST-GAME|MORNING|AFTERNOON|EVENING|NIGHT|DAWN|DUSK|SUNSET|DAY)$/i);if(end)tm={0:end[0],index:end.index,1:end[1]}}
      tod=tm?.[1]?.toUpperCase()||'';
      location=(tm?rest.slice(0,tm.index)+rest.slice(tm.index+tm[0].length):rest).trim().replace(/[\s,;-]+$/,'')||'Location TBD';
      const after=locIx<0?[]:p.slice(locIx+1),bgIx=after.findIndex(x=>/^BG\s*x?\d+/i.test(x));
      const castLines=after.slice(0,bgIx<0?after.length:bgIx).filter(x=>!/^\d+$/.test(x));
      frameNotes=after.slice(bgIx<0?castLines.length:bgIx+1).filter(x=>!/^\d+$/.test(x));
      req=[...(bgIx>=0?[after[bgIx]]:[]),...p.concat(after).filter(x=>/\b(?:wardrobe|costume|outfit|wardrobe change)\b/i.test(x))];
      characters=castLines.map(x=>x.replace(/\s+(?:WIDE|CLOSE|CU|ECU|OTS|LOW|MED|LONG|CAMERA|DRONE|RONIN)\b.*$/i,'').trim());
    }
    description=description||`Scene ${sceneNo}`;
    characters=characters.filter(x=>x&&x.length<65&&!/^(?:wide|close|cu|ecu|ots|low|med|long|camera|drone|ronin|tbd|lorem|INT\b|EXT\b)\b/i.test(x)&&!/\b(?:wardrobe|costume|outfit|wardrobe change)\b/i.test(x));
    const key=String(sceneNo), shot={id:r.shot,description,frame:frameNotes.join(' ').trim(),requirements:req};
    if(!byScene.has(key))byScene.set(key,{number:key,heading:description||`Scene ${key}`,int_ext:intExt,location,tod,characters:[],eighths:0,body:'',day_hint:r.day||null,frames:[],requirements:[],source_order:rows.indexOf(r)});
    const s=byScene.get(key);s.frames.push(shot);s.characters=[...new Set([...s.characters,...characters])];s.requirements=[...new Set([...s.requirements,...req])];
    if(!s.heading||s.heading===`Scene ${key}`)s.heading=description;
    if(!s.day_hint&&r.day)s.day_hint=r.day;
  }
  return [...byScene.values()].map(s=>({...s,body:JSON.stringify({frames:s.frames,requirements:s.requirements})}));
}
async function attachWorkbookImages(file, scenes) {
  const fs=require('fs'),path=require('path'),XLSX=require('xlsx'),JSZip=require('jszip');
  const buffer=fs.readFileSync(file),workbook=XLSX.read(buffer,{type:'buffer'}),zip=await JSZip.loadAsync(buffer);
  const zipPath=(parent,target)=>target.startsWith('/')?target.slice(1):path.posix.normalize(path.posix.join(path.posix.dirname(parent),target));
  const relationships=xml=>new Map([...xml.matchAll(/<Relationship\b[^>]*>/g)].map(([tag])=>{
    const id=tag.match(/\bId="([^"]+)"/)?.[1],target=tag.match(/\bTarget="([^"]+)"/)?.[1];
    return[id,target];
  }).filter(([id,target])=>id&&target));
  const imageTypes={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
  for(let sheetIndex=0;sheetIndex<workbook.SheetNames.length;sheetIndex++){
    const sheetPath=`xl/worksheets/sheet${sheetIndex+1}.xml`;
    const sheetRels=await zip.file(`xl/worksheets/_rels/sheet${sheetIndex+1}.xml.rels`)?.async('string');
    if(!sheetRels)continue;
    const drawingTarget=[...sheetRels.matchAll(/<Relationship\b[^>]*>/g)].map(([tag])=>tag)
      .find(tag=>/\/drawing\b/.test(tag.match(/\bType="([^"]+)"/)?.[1]||''))?.match(/\bTarget="([^"]+)"/)?.[1];
    if(!drawingTarget)continue;
    const drawingPath=zipPath(sheetPath,drawingTarget),drawing=await zip.file(drawingPath)?.async('string');
    if(!drawing)continue;
    const relPath=path.posix.join(path.posix.dirname(drawingPath),'_rels',`${path.posix.basename(drawingPath)}.rels`);
    const drawingRels=await zip.file(relPath)?.async('string');
    if(!drawingRels)continue;
    const media=relationships(drawingRels),rows=XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[sheetIndex]],{header:1,defval:'',blankrows:true}),imageOffsets=new Map(),columns=rows.map(columnsFor).find(Boolean);
    const anchors=drawing.matchAll(/<xdr:(?:oneCellAnchor|twoCellAnchor)\b[\s\S]*?<\/xdr:(?:oneCellAnchor|twoCellAnchor)>/g);
    for(const [anchor] of anchors){
      const rowIndex=Number(anchor.match(/<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/)?.[1]);
      const relationId=anchor.match(/<a:blip\b[^>]*r:embed="([^"]+)"/)?.[1],target=media.get(relationId);
      if(!Number.isInteger(rowIndex)||!target)continue;
      const imagePath=zipPath(drawingPath,target),image=await zip.file(imagePath)?.async('uint8array');
      if(!image)continue;
      const extension=path.posix.extname(imagePath).slice(1).toLowerCase(),mime=imageTypes[extension];
      if(!mime)throw new Error(`Unsupported embedded storyboard image format: .${extension||'unknown'}. Use PNG, JPG, or WebP.`);
      let id='',idRow=-1,ids=[];
      for(let row=Math.min(rowIndex,rows.length-1);row>=0&&!ids.length;row--){
        ids=shotIdsInRow(rows[row]||[],columns);
        if(ids.length)idRow=row;
      }
      if(!ids.length)continue;
      const offset=imageOffsets.get(idRow)||0;
      id=ids[offset];
      if(!id)continue;
      imageOffsets.set(idRow,offset+1);
      const scene=scenes.find(item=>String(item.number).toUpperCase()===id.split('-')[0].toUpperCase());
      const frame=scene?.frames.find(item=>item.id===id);
      if(frame)frame.imageDataUrl=`data:${mime};base64,${Buffer.from(image).toString('base64')}`;
    }
  }
  return scenes;
}
module.exports={isStoryboard,parseStoryboard,dayNumber,normalizeShotId,namedImageShot,attachWorkbookImages};
