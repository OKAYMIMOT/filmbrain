figma.showUI(__html__, { width: 410, height: 700, themeColors: true });

const COLORS = { ink:'#111111', gray:'#CCCCCC', green:'#93C47D', pale:'#B6D7A8', orange:'#F4B183', white:'#FFFFFF', red:'#FF0000' };
// Proportions follow the six real template columns A:F. B stays open for art.
const WIDTHS = [65,232,323,137,91,412], PAGE_W = 1320, PAGE_H = 1020, MARGIN = 30;
let regularFont = {family:'Arial',style:'Regular'}, boldFont = {family:'Arial',style:'Bold'}, italicFont = {family:'Arial',style:'Italic'}, boldItalicFont = {family:'Arial',style:'Bold Italic'};

function rgb(hex){const h=hex.replace('#','');return{r:parseInt(h.slice(0,2),16)/255,g:parseInt(h.slice(2,4),16)/255,b:parseInt(h.slice(4,6),16)/255};}
async function loadFonts(){for(const family of ['Rockwell','Arial']){try{await figma.loadFontAsync({family,style:'Regular'});await figma.loadFontAsync({family,style:'Bold'});regularFont={family,style:'Regular'};boldFont={family,style:'Bold'};try{await figma.loadFontAsync({family,style:'Italic'});italicFont={family,style:'Italic'};}catch{italicFont=regularFont}try{await figma.loadFontAsync({family,style:'Bold Italic'});boldItalicFont={family,style:'Bold Italic'};}catch{boldItalicFont=boldFont}break}catch{}}}
function box(parent,x,y,w,h,fill=COLORS.white,stroke=COLORS.ink){const n=figma.createRectangle();n.x=x;n.y=y;n.resize(w,h);n.fills=[{type:'SOLID',color:rgb(fill)}];n.strokes=stroke?[{type:'SOLID',color:rgb(stroke)}]:[];n.strokeWeight=1;parent.appendChild(n);return n;}
function bandRules(parent,x,y,w,h){box(parent,x,y,w,2,COLORS.ink,null);box(parent,x,y+h-2,w,2,COLORS.ink,null);}
function label(parent,x,y,w,h,value,{size=13,bold=false,color=COLORS.ink,align='LEFT',vertical='TOP',font=regularFont}={}){const n=figma.createText();n.fontName=bold?boldFont:font;n.fontSize=size;n.characters=String(value||'');n.fills=[{type:'SOLID',color:rgb(color)}];n.textAlignHorizontal=align;n.textAlignVertical=vertical;n.textAutoResize='HEIGHT';n.x=x+5;n.y=y+4;n.resize(Math.max(8,w-10),Math.max(8,h-8));parent.appendChild(n);return n;}
function normalizeShotId(id){return String(id||'').trim().replace(/[.\s]+/g,'-').replace(/\b0+(\d)/g,'$1').toUpperCase();}
function shotIds(text){return [...String(text||'').matchAll(/\b(\d{1,3}[A-Z]?[-.\s]\d{1,3}[A-Z]?)\b/gi)].map(m=>normalizeShotId(m[1]));}
function isFrameCandidate(node){return ['FRAME','COMPONENT','INSTANCE','GROUP'].includes(node.type)||(node.type==='RECTANGLE'&&Array.isArray(node.fills)&&node.fills.some(fill=>fill.type==='IMAGE'));}
function frameCandidates(page){return page.findAll(isFrameCandidate);}
function chooseFrames(page,ids){const nodes=frameCandidates(page),map=new Map();for(const id of ids){let hit=nodes.filter(n=>shotIds(n.name).includes(id)).sort((a,b)=>(a.width*a.height)-(b.width*b.height))[0];if(!hit){const txt=page.findAll(n=>n.type==='TEXT'&&shotIds(n.characters).includes(id))[0];let p=txt?.parent;while(p&&!isFrameCandidate(p))p=p.parent;hit=p||null;}if(hit)map.set(id,hit);}return map;}
function identifiedFrames(page){const nodes=frameCandidates(page),ids=new Set(nodes.flatMap(node=>shotIds(node.name)));for(const text of page.findAll(node=>node.type==='TEXT')){let parent=text.parent;while(parent&&!isFrameCandidate(parent))parent=parent.parent;if(parent)for(const id of shotIds(text.characters))ids.add(id);}return chooseFrames(page,[...ids]);}
function timing(t){const match=String(t||'').match(/^(\d{1,2}):(\d{2})$/);if(!match)return'TBD';const h=Number(match[1]),m=Number(match[2]);if(h>23||m>59)return'TBD';return`${h%12||12}:${String(m).padStart(2,'0')}${h>=12?'P':'A'}`;}
function dateLabel(value){const match=String(value||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);return match?`${Number(match[2])}/${Number(match[3])}/${match[1]}`:value||'TBD';}
function weekdayLabel(day){if(day.weekday)return day.weekday;const match=String(day.date||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);if(match){const d=new Date(Date.UTC(Number(match[1]),Number(match[2])-1,Number(match[3])));if(!Number.isNaN(d.getTime()))return d.toLocaleDateString('en-US',{weekday:'long',timeZone:'UTC'});}return'TBD';}

function cellLabel(parent,x,y,w,h,value,style,scale){
  if(value===undefined||value===null||String(value)==='')return;
  const n=figma.createText();const isBold=!!style.font?.bold,isItalic=!!style.font?.italic;n.fontName=isBold?(isItalic?boldItalicFont:boldFont):(isItalic?italicFont:regularFont);n.fontSize=Math.max(6,Number(style.font?.size||10)*4/3*scale);n.characters=String(value);n.fills=[{type:'SOLID',color:rgb(style.font?.color||COLORS.ink)}];n.textAlignHorizontal=style.align||'LEFT';n.textAlignVertical=style.vertical||'TOP';n.textAutoResize='HEIGHT';n.x=x+3*scale;n.y=y+1*scale;n.resize(Math.max(4,w-6*scale),Math.max(5,h-2*scale));parent.appendChild(n);
}
function drawBorderRule(parent,x,y,w,h,edge,scale){
  const weight=Math.max(0,Number(edge?.weight||0)*scale);if(!weight)return;
  box(parent,x,y,w,h,edge?.color||COLORS.ink,null);
}
function drawWorkbookCell(parent,x,y,w,h,cell,payload,scale,merged=false){
  const style=payload.styles?.[cell?.s||0]||{fill:COLORS.white,border:{},font:{family:'Rockwell',size:10,color:COLORS.ink}};
  const r=figma.createRectangle();r.name='Schedule cell';r.x=x;r.y=y;r.resize(Math.max(1,w),Math.max(1,h));r.fills=[{type:'SOLID',color:rgb(style.fill||COLORS.white)}];r.strokes=[];parent.appendChild(r);
  const source=style.border,defaultEdge=source===true?{weight:0.75,color:COLORS.ink}:null,border=typeof source==='object'&&source?source:{top:defaultEdge,bottom:defaultEdge,left:defaultEdge,right:defaultEdge};
  for(const [side,edge] of Object.entries(border)){
    const t=Math.max(0,Number(edge?.weight||0)*scale);if(!t)continue;
    if(side==='top')drawBorderRule(parent,x,y,w,t,edge,1);
    else if(side==='bottom')drawBorderRule(parent,x,y+h-t,w,t,edge,1);
    else if(side==='left')drawBorderRule(parent,x,y,t,h,edge,1);
    else if(side==='right')drawBorderRule(parent,x+w-t,y,t,h,edge,1);
  }
  cellLabel(parent,x,y,w,h,cell?.v,style,scale);
}
async function renderWorkbook(payload){
  await loadFonts();let out=figma.root.children.find(p=>p.name==='FilmBrain Schedule');if(!out){out=figma.createPage();out.name='FilmBrain Schedule';}await out.loadAsync();for(const child of [...out.children])child.remove();figma.currentPage=out;
  const margin=30,availableWidth=PAGE_W-margin*2,headerRows=4;let pageNo=0;
  for(const sheet of payload.sheets||[]){const sourceWidth=sheet.colWidths.reduce((a,b)=>a+b,0),scale=Math.min(1,availableWidth/sourceWidth),widths=sheet.colWidths.map(w=>w*scale),xs=[margin];for(let c=0;c<6;c++)xs[c+1]=xs[c]+widths[c];const heights=sheet.rowHeights.map(h=>Math.max(9,h*4/3*scale));let cursor=Math.min(headerRows,sheet.rows.length),sheetPage=0;
    while(cursor<sheet.rows.length||sheetPage===0){let pageRows=[],used=0,topRows=[];const topCount=Math.min(headerRows,sheet.rows.length);for(let r=0;r<topCount;r++){pageRows.push(r);used+=heights[r]||15}const bodyStart=cursor,limit=PAGE_H-72-used;while(cursor<sheet.rows.length&&(used+(heights[cursor]||15)<=limit||cursor===bodyStart)){pageRows.push(cursor);used+=heights[cursor]||15;cursor++}sheetPage++;pageNo++;
      const frame=figma.createFrame();frame.name=`Schedule Page ${pageNo} · ${sheet.name}${sheetPage>1?` (${sheetPage})`:''}`;frame.resize(PAGE_W,PAGE_H);frame.fills=[{type:'SOLID',color:rgb(COLORS.white)}];frame.clipsContent=true;frame.x=(pageNo-1)*(PAGE_W+80);frame.y=0;out.appendChild(frame);const rowYs=new Map();let y=22;
      for(const ri of pageRows){if(rowYs.has(ri))continue;rowYs.set(ri,y);const row=sheet.rows[ri]||[];let c=0;while(c<6){const merge=sheet.merges.find(m=>m.r===ri&&m.c===c),endC=merge?.ec??c,endR=merge?.er??ri;let w=0,h=0;for(let cc=c;cc<=endC&&cc<6;cc++)w+=widths[cc];for(let rr=ri;rr<=endR&&rr<sheet.rows.length;rr++)h+=heights[rr]||15;const cell=row[c]||{v:'',s:0};drawWorkbookCell(frame,xs[c],y,w,h,cell,payload,scale,!!merge);c=endC+1;}y+=heights[ri]||15}
      for(const image of sheet.images||[]){const iy=rowYs.get(image.row);if(iy===undefined||image.col<0||image.col>=6)continue;const bytes=image.bytes instanceof Uint8Array?image.bytes:new Uint8Array(image.bytes),im=figma.createImage(bytes),r=figma.createRectangle();r.name=image.name||'Imported schedule image';r.x=xs[image.col]+image.dx*scale;r.y=iy+image.dy*scale;r.resize(Math.max(2,image.w*scale),Math.max(2,image.h*scale));r.fills=[{type:'IMAGE',scaleMode:'FIT',imageHash:im.hash}];r.strokes=[];frame.appendChild(r)}
      label(frame,margin,PAGE_H-35,620,20,`${sheet.name} · FilmBrain editable import`,{size:9,color:'#555555'});label(frame,800,PAGE_H-35,480,20,`Page ${pageNo}`,{size:9,align:'RIGHT',color:'#555555'});if(cursor>=sheet.rows.length)break;
    }
  }
  await figma.clientStorage.setAsync('filmbrainSchedulePage','FilmBrain Schedule');return{pageCount:pageNo,matchedFrames:0,importedWorkbook:true};
}

async function renderPages(payload){
  const source=figma.currentPage;await source.loadAsync();
  const ids=[...new Set((payload.days||[]).flatMap(d=>(d.events||[]).flatMap(e=>(e.scenes||[]).flatMap(s=>(s.frames||[]).map(f=>normalizeShotId(f.id)))))).filter(Boolean)];
  const matched=chooseFrames(source,ids),images=new Map();for(const item of payload.artwork||[]){const key=normalizeShotId(item.id);const list=images.get(key)||[];list.push(item.bytes);images.set(key,list)}
  for(const [id,node] of matched){const key=normalizeShotId(id);const list=images.get(key)||[];list.push(await node.exportAsync({format:'PNG',constraint:{type:'WIDTH',value:280}}));images.set(key,list);}
  for(const item of payload.scannedArtwork||[]){const key=normalizeShotId(item.id);if(!matched.has(key)&&!images.has(key))images.set(key,[item.bytes]);}
  await loadFonts();
  let out=figma.root.children.find(p=>p.name==='FilmBrain Schedule');
  if(!out){out=figma.createPage();out.name='FilmBrain Schedule';}
  await out.loadAsync();for(const child of [...out.children])child.remove();figma.currentPage=out;
  let pageNo=0,pageFrame=null,y=0,blocksOnPage=0;
  const startPage=(day,continuation=false)=>{
    pageNo++;pageFrame=figma.createFrame();pageFrame.name=`Schedule Page ${pageNo} · Day ${day.number}`;pageFrame.resize(PAGE_W,PAGE_H);pageFrame.fills=[{type:'SOLID',color:rgb(COLORS.white)}];pageFrame.clipsContent=true;pageFrame.x=(pageNo-1)*(PAGE_W+80);pageFrame.y=0;out.appendChild(pageFrame);
    label(pageFrame,MARGIN,16,250,54,`DAY: ${weekdayLabel(day)}\nDATE: ${dateLabel(day.date)}\nDAY: ${day.number} of ${payload.days.length}`,{size:11,bold:true,vertical:'CENTER'});
    if(payload.info?.logoBytes){const logo=figma.createRectangle();logo.name='Project logo';logo.x=485;logo.y=22;logo.resize(230,42);logo.fills=[{type:'IMAGE',scaleMode:'FIT',imageHash:figma.createImage(new Uint8Array(payload.info.logoBytes)).hash}];pageFrame.appendChild(logo);}
    else label(pageFrame,350,18,500,48,payload.info?.title||'FILMBRAIN SHOOT SCHEDULE',{size:17,bold:true,align:'CENTER',vertical:'CENTER'});
    const imported=day.timingSource==='imported';
    const sourceLabel=imported?`SOURCE TIMES IMPORTED${day.warnings?.length?` · ${day.warnings.length} SOURCE WARNING(S)`:''}`:'';
    label(pageFrame,MARGIN,66,1260,12,sourceLabel,{size:7,bold:true,color:imported?'#555555':COLORS.red,align:'CENTER',vertical:'CENTER'});
    label(pageFrame,880,16,410,54,`${(day.locations||[]).join(' · ')}\n${payload.info?.address||''}${payload.info?.hospital?`\nNearest Hospital: ${payload.info.hospital}`:''}`,{size:10,bold:true,align:'RIGHT',vertical:'CENTER'});
    box(pageFrame,MARGIN,78,WIDTHS[0]+WIDTHS[1],30,COLORS.white);label(pageFrame,MARGIN,78,WIDTHS[0]+WIDTHS[1],30,'FRAMES',{size:10,bold:true,align:'CENTER',vertical:'CENTER'});
    const headers=['SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'];let x=MARGIN+WIDTHS[0]+WIDTHS[1];for(let i=0;i<headers.length;i++){box(pageFrame,x,78,WIDTHS[i+2],30,COLORS.white);label(pageFrame,x,78,WIDTHS[i+2],30,headers[i],{size:10,bold:true,align:'CENTER',vertical:'CENTER'});x+=WIDTHS[i+2];}
    const calls=(day.events||[]).filter(e=>['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind));
    if(calls.length){let eX=MARGIN+WIDTHS[0]+WIDTHS[1]+WIDTHS[2]+WIDTHS[3],callX=MARGIN;for(const width of WIDTHS){box(pageFrame,callX,108,width,64,COLORS.white);callX+=width;}label(pageFrame,eX,108,WIDTHS[4],64,calls.map(c=>timing(c.start)).join('\n'),{size:11,bold:false,align:'CENTER',vertical:'CENTER'});label(pageFrame,eX+WIDTHS[4],108,WIDTHS[5],64,calls.map(c=>c.kind).join('\n'),{size:11,bold:true,vertical:'CENTER'});}
    y=calls.length?172:108;blocksOnPage=0;
    if(continuation)label(pageFrame,MARGIN,y,1260,18,`${payload.info?.title||'SHOOTING SCHEDULE'} · CONTINUED`,{size:9,bold:true,color:'#555555'});
  };
  const footer=()=>{const yy=PAGE_H-42;box(pageFrame,MARGIN,yy,1260,1,COLORS.ink,null);label(pageFrame,MARGIN,yy+6,520,24,payload.info?.adName?`${payload.info.adName} 1st AD  ${payload.info.adPhone||''}`:'FILMBRAIN SHOOT SCHEDULE',{size:10});label(pageFrame,560,yy+6,180,24,`Page ${pageNo}`,{size:10,align:'CENTER'});label(pageFrame,890,yy+6,400,24,new Date().toLocaleString(),{size:10,align:'RIGHT'});};
  for(const day of payload.days||[]){
    startPage(day,false);
    for(let i=0;i<(day.events||[]).length;i++){
      const e=day.events[i];if(e.kind==='SET'){
        const shoot=day.events[i+1]?.kind==='SHOOT'?day.events[++i]:null;
        const scenes=shoot?.scenes||[],estimate=38+scenes.reduce((sum,s)=>sum+Math.min(300,Math.max(126,96+Math.ceil(Math.max((s.frames||[]).length,1)/2)*64)),0);
        if(y+estimate>PAGE_H-54){footer();startPage(day,true);}
        const bx=MARGIN, merged=WIDTHS[0]+WIDTHS[1]+WIDTHS[2]+WIDTHS[3],tx=bx+merged,ax=tx+WIDTHS[4];
        for(let c=0,xx=bx;c<6;c++){box(pageFrame,xx,y,WIDTHS[c],19,COLORS.gray);xx+=WIDTHS[c];}bandRules(pageFrame,bx,y,WIDTHS.reduce((a,b)=>a+b,0),19);label(pageFrame,bx,y,merged,19,`${e.location||'LOCATION TBD'}${(e.sceneNumbers||[]).length?` · SCENES ${(e.sceneNumbers||[]).join(', ')}`:''}`,{size:9,bold:true,align:'CENTER',vertical:'CENTER'});label(pageFrame,tx,y,WIDTHS[4],19,`${timing(e.start)}–${timing(e.end)}`,{size:9,bold:false,align:'CENTER',vertical:'CENTER'});label(pageFrame,ax,y,WIDTHS[5],19,'SET',{size:9,bold:true,vertical:'CENTER'});y+=19;
        if(shoot){for(let c=0,xx=bx;c<6;c++){box(pageFrame,xx,y,WIDTHS[c],19,COLORS.gray);xx+=WIDTHS[c];}bandRules(pageFrame,bx,y,WIDTHS.reduce((a,b)=>a+b,0),19);label(pageFrame,tx,y,WIDTHS[4],19,`${timing(shoot.start)}–${timing(shoot.end)}`,{size:9,bold:false,color:COLORS.red,align:'CENTER',vertical:'CENTER'});label(pageFrame,ax,y,WIDTHS[5],19,'SHOOT',{size:9,bold:true,color:COLORS.red,vertical:'CENTER'});y+=19;}
        for(const s of scenes){
          const req=[...(s.requirements||[]),...(s.frames||[]).flatMap(f=>f.requirements||[])],ward=req.filter(x=>/wardrobe|costume|outfit|look/i.test(x)),changes=ward.filter(x=>/wardrobe change/i.test(x)),looks=ward.filter(x=>!changes.includes(x)),other=req.filter(x=>!ward.includes(x)).join('\n');
          const h=Math.min(300,Math.max(126,96+Math.ceil(Math.max((s.frames||[]).length,1)/2)*64));if(y+h>PAGE_H-54){footer();startPage(day,true);}const xs=[MARGIN];for(let k=0;k<6;k++)xs[k+1]=xs[k]+WIDTHS[k];
          for(let c=0;c<6;c++)box(pageFrame,xs[c],y,WIDTHS[c],h,COLORS.white);
          const frameIds=(s.frames||[]).map(f=>f.id).filter(Boolean);label(pageFrame,xs[0],y,WIDTHS[0],h,frameIds.join('\n'),{size:8,bold:true,align:'CENTER',vertical:'CENTER'});
          const imageEntries=frameIds.flatMap(id=>(images.get(id)||[]).map(bytes=>({id,bytes})));if(!imageEntries.length)label(pageFrame,xs[1]+8,y+8,WIDTHS[1]-16,h-16,'STORYBOARD IMAGE\nDROP ZONE',{size:9,bold:true,color:'#888888',align:'CENTER',vertical:'CENTER'});for(let j=0;j<imageEntries.length;j++){const entry=imageEntries[j],im=figma.createImage(entry.bytes);const r=figma.createRectangle();r.name=`Storyboard ${entry.id}`;r.x=xs[1]+8+(j%2)*110;r.y=y+8+Math.floor(j/2)*64;r.resize(104,58);r.fills=[{type:'IMAGE',scaleMode:'FIT',imageHash:im.hash}];r.strokes=[{type:'SOLID',color:rgb('#CCCCCC')}];r.strokeWeight=0.5;pageFrame.appendChild(r);}
          const descriptionHeight=h-(looks.length?20:0);
          label(pageFrame,xs[2],y,WIDTHS[2],descriptionHeight,`${s.heading||`Scene ${s.number||''}`}\n${(s.frames||[]).map(f=>f.description&&f.description!==s.heading?f.description:'').filter(Boolean).join('\n')}`,{size:10,bold:true,align:'CENTER',vertical:'CENTER'});
          label(pageFrame,xs[3],y,WIDTHS[3],h,(s.characters||[]).join('\n'),{size:10,bold:false,align:'CENTER',vertical:'CENTER'});
          label(pageFrame,xs[5],y,WIDTHS[5],h,other,{size:9,bold:true,vertical:'TOP'});
          if(looks.length){box(pageFrame,xs[2],y+h-20,WIDTHS[2],20,COLORS.green,null);label(pageFrame,xs[2],y+h-20,WIDTHS[2],20,looks.join(' / '),{size:9,bold:true,align:'CENTER',vertical:'CENTER'});}if(changes.length){box(pageFrame,xs[5],y+h-20,WIDTHS[5],20,COLORS.pale,null);label(pageFrame,xs[5],y+h-20,WIDTHS[5],20,changes.join(' / '),{size:9,bold:true,align:'CENTER',vertical:'CENTER'});}
          y+=h;
        }
        blocksOnPage++;
        if(blocksOnPage>=4&&i<day.events.length-1){footer();startPage(day,true);}
      }else if(e.kind==='Company Move'){
        if(y+30>PAGE_H-54){footer();startPage(day,true);}const merged=WIDTHS[0]+WIDTHS[1]+WIDTHS[2]+WIDTHS[3],x=MARGIN;for(let c=0,xx=x;c<6;c++){box(pageFrame,xx,y,WIDTHS[c],30,COLORS.gray);xx+=WIDTHS[c];}bandRules(pageFrame,x,y,WIDTHS.reduce((a,b)=>a+b,0),30);label(pageFrame,x,y,merged,30,`COMPANY MOVE · ${e.location||''}`,{size:9,bold:true,align:'CENTER',vertical:'CENTER'});label(pageFrame,x+merged,y,WIDTHS[4],30,`${timing(e.start)}–${timing(e.end)}`,{size:9,bold:false,align:'CENTER',vertical:'CENTER'});label(pageFrame,x+merged+WIDTHS[4],y,WIDTHS[5],30,'Move to next setup',{size:9,bold:true,vertical:'CENTER'});y+=30;
      }else if(['Lunch','Camera Wrap','Crew Out'].includes(e.kind)){const x=MARGIN+WIDTHS[0]+WIDTHS[1]+WIDTHS[2]+WIDTHS[3];if(e.kind==='Lunch'){for(let c=0,xx=MARGIN;c<6;c++){box(pageFrame,xx,y,WIDTHS[c],24,COLORS.orange);xx+=WIDTHS[c];}}label(pageFrame,x,y,WIDTHS[4],24,`${timing(e.start)}${e.start===e.end?'':`–${timing(e.end)}`}`,{size:9,bold:e.kind==='Lunch',align:'CENTER'});label(pageFrame,x+WIDTHS[4],y,WIDTHS[5],24,e.kind,{size:9,bold:true});y+=24;}
    }
    footer();
  }
  await figma.clientStorage.setAsync('filmbrainSchedulePage','FilmBrain Schedule');
  return {pageCount:pageNo,matchedFrames:matched.size};
}

figma.ui.onmessage=async msg=>{
  try{
    if(msg.type==='export-started'){figma.notify('Preparing your standalone HTML schedule download…');return;}
    if(msg.type==='export-complete'){figma.notify('Standalone HTML schedule download started.');return;}
    if(msg.type==='scan'){
      const page=figma.currentPage;await page.loadAsync();
      const matched=identifiedFrames(page);
      for(const [id,node] of matched){const bytes=await node.exportAsync({format:'PNG',constraint:{type:'WIDTH',value:1200}});figma.ui.postMessage({type:'identified-frame-image',id,bytes});}
      const frames=[...matched].map(([id,node])=>({name:node.name,ids:[id]}));
      figma.ui.postMessage({type:'scan-result',frames,imageCount:matched.size,sourcePage:page.name});return;
    }
    if(msg.type==='generate'){
      if(!msg.payload?.days?.length)throw new Error('Add at least one shot-list or storyboard file first.');
      const result=await renderPages(msg.payload);figma.ui.postMessage({type:'built',...result});figma.notify(`FilmBrain created ${result.pageCount} schedule page(s).`);return;
    }
    if(msg.type==='import-workbook'){
      if(!msg.payload?.sheets?.length)throw new Error('Drop a valid schedule workbook into the first step.');
      const result=await renderWorkbook(msg.payload);figma.ui.postMessage({type:'workbook-imported',...result});figma.notify(`FilmBrain imported ${result.pageCount} workbook page(s).`);return;
    }
    if(msg.type==='export-pages'){
      const page=figma.root.children.find(p=>p.name==='FilmBrain Schedule');if(!page)throw new Error('Build the FilmBrain schedule first.');await page.loadAsync();
      const frames=page.children.filter(n=>n.type==='FRAME'&&n.name.startsWith('Schedule Page'));
      for(let i=0;i<frames.length;i++){const bytes=await frames[i].exportAsync({format:'PNG',constraint:{type:'WIDTH',value:2640}});figma.ui.postMessage({type:'page-image',name:frames[i].name,index:i,bytes});}
      figma.ui.postMessage({type:'export-done',count:frames.length});return;
    }
  }catch(err){figma.ui.postMessage({type:'error',message:err.message||String(err)});figma.notify(err.message||'FilmBrain could not complete that action.',{error:true});}
};
