// Cookie-cutter call-sheet workbook. The supplied TaylorMade workbook is a set
// of page images, so this builds the same five-column print layout as real cells.
const XLSX=require('xlsx');
const JSZip=require('jszip');
const z=n=>String(n).padStart(2,'0');
const hm=t=>{const [h,m]=String(t||'').split(':').map(Number);return `${h%12||12}:${z(m||0)}${h>=12?'P':'A'}`};
const escXml=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const dayName=date=>{const d=new Date(`${date}T12:00:00`);return Number.isNaN(+d)?'':d.toLocaleDateString('en-US',{weekday:'long'})};
const dateLabel=date=>{const d=new Date(`${date}T12:00:00`);return Number.isNaN(+d)?String(date||''):d.toLocaleDateString('en-US',{month:'numeric',day:'numeric',year:'numeric'})};

function stylesXml(){
  const fonts=[
    '<font><sz val="8"/><name val="Times New Roman"/><color rgb="FF000000"/></font>',
    '<font><b/><sz val="8"/><name val="Times New Roman"/><color rgb="FF000000"/></font>',
    '<font><b/><sz val="8"/><name val="Times New Roman"/><color rgb="FFFF0000"/></font>',
    '<font><b/><sz val="14"/><name val="Times New Roman"/><color rgb="FF000000"/></font>',
    '<font><i/><sz val="8"/><name val="Times New Roman"/><color rgb="FF000000"/></font>'
  ].join('');
  const fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FFD0D0D0"/><bgColor indexed="64"/></patternFill></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FF93C47D"/><bgColor indexed="64"/></patternFill></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FFC6E0B4"/><bgColor indexed="64"/></patternFill></fill>'].join('');
  const edge='<color rgb="FF000000"/>',thin=`<left style="thin">${edge}</left><right style="thin">${edge}</right><top style="thin">${edge}</top><bottom style="thin">${edge}</bottom>`,strong=`<left style="medium">${edge}</left><right style="medium">${edge}</right><top style="medium">${edge}</top><bottom style="medium">${edge}</bottom>`;
  const borders=['<border><left/><right/><top/><bottom/><diagonal/></border>',`<border>${thin}<diagonal/></border>`,`<border>${strong}<diagonal/></border>`].join('');
  const xf=(font=0,fill=0,border=1,align='vertical="center" wrapText="1"')=>`<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
  const xfs=[xf(0,0,1,'vertical="center" wrapText="1"'),xf(1,0,1,'horizontal="center" vertical="center" wrapText="1"'),xf(1,0,0,'horizontal="left" vertical="center" wrapText="1"'),xf(3,0,0,'horizontal="center" vertical="center"'),xf(1,2,2,'horizontal="center" vertical="center" wrapText="1"'),xf(1,2,2,'horizontal="center" vertical="center" wrapText="1"'),xf(2,2,2,'horizontal="center" vertical="center" wrapText="1"'),xf(0,0,1,'horizontal="right" vertical="center" wrapText="1"'),xf(0,0,1,'horizontal="left" vertical="top" wrapText="1"'),xf(1,0,1,'horizontal="center" vertical="top" wrapText="1"'),xf(0,0,1,'horizontal="center" vertical="top" wrapText="1"'),xf(1,0,1,'horizontal="center" vertical="center" wrapText="1"'),xf(1,0,1,'horizontal="left" vertical="top" wrapText="1"'),xf(1,3,1,'horizontal="center" vertical="center" wrapText="1"'),xf(1,4,1,'horizontal="left" vertical="center" wrapText="1"'),xf(4,2,2,'horizontal="left" vertical="center" wrapText="1"')].join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="5">${fonts}</fonts><fills count="5">${fills}</fills><borders count="3">${borders}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="16">${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
function column(n){let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode((n-1)%26+65)+s;return s}
function makeDay(day,info,total){
  const rows=[],styleRows=[],merges=[];
  const add=(v,styles,merge)=>{rows.push([...v]);styleRows.push([...styles]);if(merge)merges.push(...(Array.isArray(merge)?merge:[merge]));return rows.length};
  add([`DAY: ${dayName(day.date)}\nDATE: ${dateLabel(day.date)}\nDAY: ${day.number} of ${total}`,'','FILMBRAIN', '',`${info.title||'SHOOTING SCHEDULE'}\n${(day.locations||[]).join(' · ')}\n${info.address||''}${info.hospital?`\nNearest Hospital: ${info.hospital}`:''}`],[2,2,3,3,2],['A1:B3','C1:D3','E1:E3']);
  add(['','','','',''],[2,2,3,3,2]);
  add(['','','','',''],[2,2,3,3,2]);
  styleRows[0].height=12;styleRows[1].height=12;styleRows[2].height=12;
  add(['FRAMES','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],[1,1,1,1,1]);
  styleRows[3].height=18;
  const calls=(day.events||[]).filter(e=>['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind));
  add(['','','',calls.map(e=>hm(e.start)).join('\n'),calls.map(e=>e.kind).join('\n')],[0,0,0,7,12]);
  styleRows[4].height=45;
  const events=day.events||[];let activeSet=null;
  for(const e of events){
    if(['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind))continue;
    if(e.kind==='SET'){
      activeSet=e;
      const title=`${e.location||'Location to confirm'}\n${e.sceneNumbers?.length?`Scenes ${e.sceneNumbers.join(', ')}`:''}`;
      const n=rows.length+1;add([title,'','',`${hm(e.start)}–${hm(e.end)}`,'SET'],[4,4,4,4,4],[`A${n}:C${n}`]);
      continue;
    }
    if(e.kind==='SHOOT'){
      const band=rows.length+1;add(['','','',`${hm(e.start)}–${hm(e.end)}`,'SHOOT'],[5,5,5,6,6],[`A${band}:C${band}`]);
      for(const s of e.scenes||[]){
        const fr=s.frames||[],frameText=fr.map(f=>`${f.id||''}${f.frame?` · ${f.frame}`:''}`).filter(Boolean).join('\n')||String(s.number||'');
        const desc=[`${s.number||''}  ${s.heading||''}`,...fr.filter(f=>f.description&&f.description!==s.heading).map(f=>`${f.id} · ${f.description}`)].join('\n');
        const req=[...(s.requirements||[]),...fr.flatMap(f=>f.requirements||[])];
        const wardrobe=req.filter(x=>/wardrobe|costume|outfit|look/i.test(x));
        const other=req.filter(x=>!wardrobe.includes(x));
        const n=add([frameText,desc,(s.characters||[]).join('\n'),'',other.join('\n')],[8,9,10,11,12]);
        if(wardrobe.length)add(['',wardrobe.join('\n'),'','',''],[0,13,0,0,0]);
        const rowHeight=Math.min(110,Math.max(34,16*Math.max(frameText.split('\n').length,desc.split('\n').length,(s.characters||[]).length,other.length,1)));
        styleRows[n-1].height=rowHeight;
      }
      activeSet=null;continue;
    }
    if(e.kind==='Company Move'){
      const n=rows.length+1;add([`COMPANY MOVE · ${e.location||''}`,'','',`${hm(e.start)}–${hm(e.end)}`,'Move to next setup'],[4,4,4,4,4],['A'+n+':C'+n]);continue;
    }
    if(['Lunch','Camera Wrap','Crew Out'].includes(e.kind))add(['','','',e.start===e.end?hm(e.start):`${hm(e.start)}–${hm(e.end)}`,e.kind],[0,0,0,7,12]);
  }
  const footer=rows.length+1;add([info.adName?`${info.adName} 1st AD${info.adPhone?`  ${info.adPhone}`:''}`:'FILMBRAIN · SCHEDULE DRAFT','','',`Page ${day.number}`,info.generatedAt||new Date().toLocaleString('en-US')],[2,2,1,1,2],[`A${footer}:C${footer}`]);
  const sheet=XLSX.utils.aoa_to_sheet(rows);
  sheet['!merges']=merges.map(range=>{const m=range.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/);return {s:{c:XLSX.utils.decode_col(m[1]),r:+m[2]-1},e:{c:XLSX.utils.decode_col(m[3]),r:+m[4]-1}}});
  sheet['!cols']=[{wch:34},{wch:48},{wch:22},{wch:15},{wch:42}];
  sheet['!rows']=styleRows.map(r=>({hpt:r.height||26}));
  sheet['!margins']={left:0.28,right:0.28,top:0.32,bottom:0.32,header:0.1,footer:0.1};
  sheet['!pageSetup']={orientation:'landscape',paperSize:1,fitToWidth:1,fitToHeight:0};
  sheet['!printOptions']={horizontalCentered:false,verticalCentered:false};
  const cellStyles={};for(let r=0;r<styleRows.length;r++)for(let c=0;c<5;c++)cellStyles[`${column(c)}${r+1}`]=styleRows[r][c];
  return {sheet,cellStyles};
}
async function buildScheduleWorkbook(days,info={}){
  if(!days?.length)throw new Error('Build a schedule before exporting the styled workbook.');
  const wb=XLSX.utils.book_new();wb.Props={Title:info.title||'FilmBrain Shooting Schedule',Subject:'Production shooting schedule',Creator:'FilmBrain'};
  const styles={};
  for(const day of days){const {sheet,cellStyles}=makeDay(day,info,days.length),name=`Day ${day.number}`.slice(0,31);XLSX.utils.book_append_sheet(wb,sheet,name);Object.assign(styles,{[name]:cellStyles})}
  const buffer=XLSX.write(wb,{bookType:'xlsx',type:'buffer',cellStyles:true});
  const zip=await JSZip.loadAsync(buffer);
  for(let i=0;i<wb.SheetNames.length;i++){
    const name=wb.SheetNames[i],xmlPath=`xl/worksheets/sheet${i+1}.xml`,xml=await zip.file(xmlPath).async('string'),lookup=styles[name];
    let styled=xml.replace(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*>/g,tag=>{const ref=tag.match(/\br="([A-Z]+\d+)"/)[1],id=lookup[ref];if(id==null)return tag;return /\bs="\d+"/.test(tag)?tag.replace(/\bs="\d+"/,`s="${id}"`):tag.replace(/\br="/,`s="${id}" r="`)});
    styled=styled.replace(/<worksheet\b([^>]*)>/,`<worksheet$1><sheetPr pageSetUpPr fitToPage="1"/></sheetPr>`);
    const pageSetup='<pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
    styled=styled.includes('<pageMargins')?styled.replace(/(<pageMargins\b[^>]*\/>)/,`$1${pageSetup}`):styled.replace('</worksheet>',`${pageSetup}</worksheet>`);
    zip.file(xmlPath,styled);
  }
  zip.file('xl/styles.xml',stylesXml());
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:6}});
}
module.exports={buildScheduleWorkbook,stylesXml,makeDay};
