// Editable six-column call-sheet modeled on the supplied DSG x Topps workbook.
// Column B is deliberately reserved for storyboard artwork.
const XLSX=require('xlsx');
const JSZip=require('jszip');
const {cleanPdfSpacing}=require('./text_clean');
const z=n=>String(n).padStart(2,'0');
const hm=t=>{const m=String(t||'').match(/^(\d{1,2}):(\d{2})$/);if(!m||+m[1]>23||+m[2]>59)return'TBD';const h=+m[1];return`${h%12||12}:${m[2]}${h>=12?'P':'A'}`};
const range=(start,end)=>{const a=hm(start),b=hm(end);return a==='TBD'&&b==='TBD'?'TBD':`${a}–${b}`};
const escXml=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const dayName=date=>{const d=new Date(`${date}T12:00:00`);return Number.isNaN(+d)?'':d.toLocaleDateString('en-US',{weekday:'long'})};
const dateLabel=date=>{const d=new Date(`${date}T12:00:00`);return Number.isNaN(+d)?String(date||''):d.toLocaleDateString('en-US',{month:'numeric',day:'numeric',year:'numeric'})};
const timingStatus=day=>day.timingSource==='imported'?`SOURCE TIMES IMPORTED${day.warnings?.length?` · ${day.warnings.length} SOURCE WARNING(S)`:''}`:'';

function stylesXml(){
  const fonts=[
    '<font><sz val="8"/><name val="Rockwell"/><color rgb="FF000000"/></font>',
    '<font><b/><sz val="8"/><name val="Rockwell"/><color rgb="FF000000"/></font>',
    '<font><b/><sz val="8"/><name val="Rockwell"/><color rgb="FFFF0000"/></font>',
    '<font><b/><sz val="14"/><name val="Rockwell"/><color rgb="FF000000"/></font>',
    '<font><i/><sz val="8"/><name val="Rockwell"/><color rgb="FF000000"/></font>',
    '<font><sz val="8"/><name val="Rockwell"/><color rgb="FFFF0000"/></font>'
  ].join('');
  const fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FFCCCCCC"/><bgColor indexed="64"/></patternFill></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FF93C47D"/><bgColor indexed="64"/></patternFill></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FFB6D7A8"/><bgColor indexed="64"/></patternFill></fill>','<fill><patternFill patternType="solid"><fgColor rgb="FFF4B183"/><bgColor indexed="64"/></patternFill></fill>'].join('');
  const edge='<color rgb="FF000000"/>',thin=`<left style="thin">${edge}</left><right style="thin">${edge}</right><top style="thin">${edge}</top><bottom style="thin">${edge}</bottom>`,strong=`<left style="medium">${edge}</left><right style="medium">${edge}</right><top style="medium">${edge}</top><bottom style="medium">${edge}</bottom>`;
  const borders=['<border><left/><right/><top/><bottom/><diagonal/></border>',`<border>${thin}<diagonal/></border>`,`<border>${strong}<diagonal/></border>`].join('');
  const xf=(font=0,fill=0,border=1,align='vertical="center" wrapText="1"')=>`<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
  const xfs=[
    xf(0,0,1,'vertical="center" wrapText="1"'),
    xf(1,0,1,'horizontal="center" vertical="center" wrapText="1"'),
    xf(1,0,0,'horizontal="left" vertical="center" wrapText="1"'),
    xf(3,0,0,'horizontal="center" vertical="center"'),
    xf(1,2,2,'horizontal="center" vertical="center" wrapText="1"'),
    xf(1,2,2,'horizontal="center" vertical="center" wrapText="1"'),
    xf(2,2,2,'horizontal="center" vertical="center" wrapText="1"'),
    xf(0,0,1,'horizontal="right" vertical="center" wrapText="1"'),
    xf(0,0,1,'horizontal="left" vertical="top" wrapText="1"'),
    xf(1,0,1,'horizontal="center" vertical="top" wrapText="1"'),
    xf(0,0,1,'horizontal="center" vertical="top" wrapText="1"'),
    xf(1,0,1,'horizontal="center" vertical="center" wrapText="1"'),
    xf(1,0,1,'horizontal="left" vertical="top" wrapText="1"'),
    xf(1,3,1,'horizontal="center" vertical="center" wrapText="1"'),
    xf(1,4,1,'horizontal="center" vertical="center" wrapText="1"'),
    xf(1,3,1,'horizontal="center" vertical="center" wrapText="1"'),
    xf(0,2,2,'horizontal="center" vertical="center" wrapText="1"'),
    xf(5,2,2,'horizontal="center" vertical="center" wrapText="1"'),
    xf(1,5,2,'horizontal="right" vertical="center" wrapText="1"'),
    xf(1,5,2,'horizontal="left" vertical="center" wrapText="1"'),
    xf(1,5,2,'horizontal="center" vertical="center" wrapText="1"')
  ].join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="6">${fonts}</fonts><fills count="6">${fills}</fills><borders count="3">${borders}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="21">${xfs}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
function column(n){let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode((n-1)%26+65)+s;return s}
function imageData(value){
  const match=String(value||'').match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/);
  if(!match)throw new Error('Editable Excel supports embedded storyboard images in PNG or JPEG format.');
  return{extension:match[1]==='jpeg'?'jpg':'png',bytes:Buffer.from(match[2],'base64')};
}
function makeDay(day,info,total){
  const rows=[],styleRows=[],merges=[],images=[];
  const add=(v,styles,merge)=>{rows.push(v.map(x=>typeof x==='string'?cleanPdfSpacing(x):x));styleRows.push([...styles]);if(merge)merges.push(...(Array.isArray(merge)?merge:[merge]));return rows.length};
  const locations=day.locations||[];
  add(['DAY:',dayName(day.date),info.title||'SHOOT SCHEDULE','','',locations[0]||''],[2,2,3,3,2,2],['C1:E1']);
  add(['DATE:',dateLabel(day.date),'','','',locations[1]||info.address||''],[2,2,3,3,2,2]);
  add(['DAY:',`${day.number} of ${total}`,'','','',locations[2]||info.hospital||''],[2,2,3,3,2,2]);
  styleRows[0].height=18;styleRows[1].height=18;styleRows[2].height=18;
  add(['FRAMES','','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],[1,1,1,1,1,1],['A4:B4']);
  styleRows[3].height=18;
  const calls=(day.events||[]).filter(e=>['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind));
  for(const e of calls){const n=rows.length+1;add(['','','','',hm(e.start),e.kind],[0,0,0,0,7,12]);styleRows[n-1].height=16;}
  const events=day.events||[];let activeSet=null;
  for(const e of events){
    if(['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind))continue;
    if(e.kind==='SET'){
      activeSet=e;
      const title=`${e.location||'Location to confirm'}${e.sceneNumbers?.length?` · Scenes ${e.sceneNumbers.join(', ')}`:''}`;
      const n=rows.length+1;add([title,'','','',range(e.start,e.end),'SET'],[4,4,4,4,16,4],[`A${n}:D${n}`]);styleRows[n-1].height=18;
      continue;
    }
    if(e.kind==='SHOOT'){
      const band=rows.length+1;add(['','','','',range(e.start,e.end),'SHOOT'],[5,5,5,5,17,6],[`A${band}:D${band}`]);styleRows[band-1].height=18;
      for(const s of e.scenes||[]){
        const frameKey=id=>{const m=String(id||'').match(/^(\d+)-(\d+)/);return m?[Number(m[1]),Number(m[2])]:[Infinity,Infinity]};
        const fr=s.shotOrder?[...(s.frames||[])]:[...(s.frames||[])].sort((a,b)=>{const ka=frameKey(a.id),kb=frameKey(b.id);return ka[0]-kb[0]||ka[1]-kb[1]}),frameText=fr.map(f=>f.id||'').filter(Boolean).join('\n')||String(s.number||'');
        const desc=[s.heading||`Scene ${s.number||''}`,...fr.map(f=>f.description||f.frame).filter(v=>v&&v!==s.heading)].join('\n');
        const req=[...(s.requirements||[]),...fr.flatMap(f=>f.requirements||[])];
        const wardrobe=req.filter(x=>/wardrobe|costume|outfit|look/i.test(x));
        const changes=wardrobe.filter(x=>/wardrobe change/i.test(x)),looks=wardrobe.filter(x=>!changes.includes(x));
        const other=req.filter(x=>!wardrobe.includes(x));
        const n=add([frameText,'',desc,(s.characters||[]).join('\n'),'',other.join('\n')],[8,8,9,10,11,12]);
        if(looks.length){const look=add(['','',looks.join('\n'),'','',''],[0,0,15,0,0,0]);styleRows[look-1].height=18;}
        if(changes.length){const change=add(['','','','','',changes.join('\n')],[0,0,0,0,0,14]);styleRows[change-1].height=18;}
        const imageFrames=fr.filter(frame=>frame.imageDataUrl);
        const imgW=185,imgH=82,gap=6;
        const firstChunk=imageFrames.slice(0,2);
        const imgBlockPx=firstChunk.length?firstChunk.length*imgH+(firstChunk.length+1)*gap:0;
        const textLines=Math.max(frameText.split('\n').length,desc.split('\n').length,(s.characters||[]).length,other.length,1);
        const rowHeight=Math.max(72,16*textLines,Math.ceil(imgBlockPx*0.75));
        styleRows[n-1].height=rowHeight;
        firstChunk.forEach((frame,index)=>{
          const image=imageData(frame.imageDataUrl);
          images.push({row:n-1,column:1,x:12,y:gap+index*(imgH+gap),width:imgW,height:imgH,name:frame.id,...image});
        });
        for(let offset=2;offset<imageFrames.length;offset+=2){
          const chunk=imageFrames.slice(offset,offset+2);
          const contRow=add(['','','','','',''],[8,8,9,8,10,11]);
          const chunkPx=chunk.length*imgH+(chunk.length+1)*gap;
          styleRows[contRow-1].height=Math.max(72,Math.ceil(chunkPx*0.75));
          chunk.forEach((frame,index)=>{
            const image=imageData(frame.imageDataUrl);
            images.push({row:contRow-1,column:1,x:12,y:gap+index*(imgH+gap),width:imgW,height:imgH,name:frame.id,...image});
          });
        }
      }
      activeSet=null;continue;
    }
    if(e.kind==='Company Move'){
      const tr=e.travel;
      const moveNote=tr?.source==='google_maps'?`GPS: ${tr.durationText}${tr.distanceText?` · ${tr.distanceText}`:''} (${tr.weekday} ${tr.departureTime})`:(tr?.toAddress?`Move to ${tr.toAddress}`:'Move to next setup');
      const n=rows.length+1;add([`COMPANY MOVE · ${e.location||''}`,'','','',range(e.start,e.end),moveNote],[4,4,4,4,16,4],['A'+n+':D'+n]);continue;
    }
    if(e.kind==='Lunch')add(['','','','',e.start===e.end?hm(e.start):range(e.start,e.end),e.kind],[20,20,20,20,18,19]);
    else if(['Camera Wrap','Crew Out'].includes(e.kind))add(['','','','',e.start===e.end?hm(e.start):range(e.start,e.end),e.kind],[0,0,0,0,7,12]);
  }
  const footer=rows.length+1;add([info.adName?`${info.adName} 1st AD${info.adPhone?`  ${info.adPhone}`:''}`:'','','','',`Page ${day.number}`,''],[2,2,1,1,2,2],[`A${footer}:D${footer}`]);
  const sheet=XLSX.utils.aoa_to_sheet(rows);
  sheet['!merges']=merges.map(range=>{const m=range.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/);return {s:{c:XLSX.utils.decode_col(m[1]),r:+m[2]-1},e:{c:XLSX.utils.decode_col(m[3]),r:+m[4]-1}}});
  sheet['!cols']=[{wch:10.11},{wch:36.56},{wch:50.67},{wch:21.44},{wch:14.33},{wch:63.78}];
  sheet['!rows']=styleRows.map(r=>({hpt:r.height||26}));
  sheet['!margins']={left:0.28,right:0.28,top:0.32,bottom:0.32,header:0.1,footer:0.1};
  sheet['!pageSetup']={orientation:'landscape',paperSize:1,fitToWidth:1,fitToHeight:0};
  sheet['!printOptions']={horizontalCentered:false,verticalCentered:false};
  const cellStyles={};for(let r=0;r<styleRows.length;r++)for(let c=0;c<6;c++)cellStyles[`${column(c)}${r+1}`]=styleRows[r][c];
  return {sheet,cellStyles,images};
}
function drawingXml(images){
  const anchors=images.map((image,index)=>`<xdr:oneCellAnchor><xdr:from><xdr:col>${image.column}</xdr:col><xdr:colOff>${image.x*9525}</xdr:colOff><xdr:row>${image.row}</xdr:row><xdr:rowOff>${image.y*9525}</xdr:rowOff></xdr:from><xdr:ext cx="${image.width*9525}" cy="${image.height*9525}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${index+1}" name="Storyboard ${escXml(image.name)}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${index+1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`).join('');
  return`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors}</xdr:wsDr>`;
}
async function buildScheduleWorkbook(days,info={}){
  if(!days?.length)throw new Error('Build a schedule before exporting the styled workbook.');
  const wb=XLSX.utils.book_new();wb.Props={Title:info.title||'Shooting Schedule',Subject:'Production shooting schedule',Creator:''};
  const styles={},imagesBySheet={};
  for(const day of days){const {sheet,cellStyles,images}=makeDay(day,info,days.length),name=`Day ${day.number}`.slice(0,31);XLSX.utils.book_append_sheet(wb,sheet,name);styles[name]=cellStyles;imagesBySheet[name]=images}
  const buffer=XLSX.write(wb,{bookType:'xlsx',type:'buffer',cellStyles:true});
  const zip=await JSZip.loadAsync(buffer);
  for(let i=0;i<wb.SheetNames.length;i++){
    const name=wb.SheetNames[i],xmlPath=`xl/worksheets/sheet${i+1}.xml`,xml=await zip.file(xmlPath).async('string'),lookup=styles[name],images=imagesBySheet[name];
    let styled=xml.replace(/<c\b[^>]*\br="([A-Z]+\d+)"[^>]*>/g,tag=>{const ref=tag.match(/\br="([A-Z]+\d+)"/)[1],id=lookup[ref];if(id==null)return tag;return /\bs="\d+"/.test(tag)?tag.replace(/\bs="\d+"/,`s="${id}"`):tag.replace(/\br="/,`s="${id}" r="`)});
    styled=styled.replace(/<worksheet\b([^>]*)>/,`<worksheet$1><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`);
    const pageSetup='<pageSetup paperSize="1" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
    styled=styled.includes('<pageMargins')?styled.replace(/(<pageMargins\b[^>]*\/>)/,`$1${pageSetup}`):styled.replace('</worksheet>',`${pageSetup}</worksheet>`);
    if(images.length){
      if(!styled.includes('xmlns:r='))styled=styled.replace('<worksheet ','<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
      styled=styled.replace('</worksheet>','<drawing r:id="rIdFilmBrain"/></worksheet>');
      zip.file(`xl/worksheets/_rels/sheet${i+1}.xml.rels`,`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdFilmBrain" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${i+1}.xml"/></Relationships>`);
      zip.file(`xl/drawings/drawing${i+1}.xml`,drawingXml(images));
      const rels=images.map((image,index)=>`<Relationship Id="rId${index+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${i+1}_${index+1}.${image.extension}"/>`).join('');
      zip.file(`xl/drawings/_rels/drawing${i+1}.xml.rels`,`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
      images.forEach((image,index)=>zip.file(`xl/media/image${i+1}_${index+1}.${image.extension}`,image.bytes));
    }
    zip.file(xmlPath,styled);
  }
  if(Object.values(imagesBySheet).some(images=>images.length)){
    let contentTypes=await zip.file('[Content_Types].xml').async('string');
    for(const extension of ['png','jpg'])if(Object.values(imagesBySheet).flat().some(image=>image.extension===extension)&&!contentTypes.includes(`Extension="${extension}"`))contentTypes=contentTypes.replace('</Types>',`<Default Extension="${extension}" ContentType="image/${extension==='jpg'?'jpeg':extension}"/></Types>`);
    for(let i=0;i<wb.SheetNames.length;i++)if(imagesBySheet[wb.SheetNames[i]].length)contentTypes=contentTypes.replace('</Types>',`<Override PartName="/xl/drawings/drawing${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    zip.file('[Content_Types].xml',contentTypes);
  }
  zip.file('xl/styles.xml',stylesXml());
  return zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:6}});
}
module.exports={buildScheduleWorkbook,stylesXml,makeDay};
