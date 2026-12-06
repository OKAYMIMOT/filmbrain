const assert=require('assert');
const XLSX=require('xlsx'),JSZip=require('jszip');
const {buildScheduleWorkbook}=require('./schedule_xlsx');
const {renderScheduleHtml}=require('../figma-plugin/schedule_html');

async function run(){
  const days=[{number:1,date:'2026-12-07',type:'DAY',locations:['Little League field'],events:[
    {kind:'Production Call',start:'06:00',end:'06:00'},
    {kind:'Breakfast RTS',start:'06:30',end:'06:30'},
    {kind:'General Crew Call',start:'07:00',end:'07:00'},
    {kind:'SET',start:'07:00',end:'07:15',location:'Little League field',sceneNumbers:['1']},
    {kind:'SHOOT',start:'07:15',end:'08:00',location:'Little League field',sceneNumbers:['1'],scenes:[{number:'1',heading:'Eli steps to the plate.',characters:['Russ','Young Eli'],frames:[{id:'1-1',frame:'CU past feet',imageDataUrl:'data:image/png;base64,aW1hZ2UtZGF0YQ=='}],requirements:['BG x25','Wardrobe #1','Wardrobe Change']} ]},
    {kind:'Lunch',start:'12:00',end:'13:00'},
    {kind:'Camera Wrap',start:'15:00',end:'15:00'},
    {kind:'Crew Out',start:'15:30',end:'16:00'}
  ]},{number:2,date:'2026-12-08',type:'NIGHT',locations:['Diner'],events:[]}];
  const bytes=await buildScheduleWorkbook(days,{title:'Template Test',address:'123 Main St'});
  const wb=XLSX.read(bytes,{type:'buffer',cellStyles:true});
  assert.deepStrictEqual(wb.SheetNames,['Day 1','Day 2']);
  const ws=wb.Sheets['Day 1'];
  assert.ok(ws['!merges'].some(m=>m.s.r===0&&m.s.c===2&&m.e.r===0&&m.e.c===4),'title merge matches the template header');
  assert.ok(ws['!merges'].some(m=>m.s.r===3&&m.s.c===0&&m.e.r===3&&m.e.c===1),'FRAMES heading spans frame IDs and storyboard artwork');
  const zip=await JSZip.loadAsync(bytes),xml=await zip.file('xl/styles.xml').async('string'),sheetXml=await zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.ok(xml.includes('Rockwell'));
  assert.ok(xml.includes('FFCCCCCC'),'grey setup bands');
  assert.ok(xml.includes('FFFF0000'),'red shoot timing');
  assert.ok(xml.includes('FF93C47D'),'green wardrobe callouts');
  assert.ok(sheetXml.includes('orientation="landscape"')&&sheetXml.includes('fitToWidth="1"'),'landscape one-page-wide printing');
  assert.ok(sheetXml.includes('<drawing r:id="rIdFilmBrain"/>'),'editable Excel places storyboard art on the sheet');
  const drawing=await zip.file('xl/drawings/drawing1.xml').async('string');
  assert.ok(drawing.includes('<xdr:col>1</xdr:col>')&&drawing.includes('Storyboard 1-1'));
  assert.ok(await zip.file('xl/media/image1_1.png').async('nodebuffer'));
  assert.ok(ws['!cols'].length===6);
  assert.ok(Object.values(ws).some(c=>c?.v==='SCENE REQUIREMENTS'));
  assert.ok(!Object.values(ws).some(c=>String(c?.v||'').includes('ESTIMATED TIMINGS · AD REVIEW REQUIRED')));
  assert.ok(Object.values(ws).some(c=>c?.v==='BG x25'));
  const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:''}),lookRow=rows.findIndex(r=>r[2]==='Wardrobe #1')+1,changeRow=rows.findIndex(r=>r[5]==='Wardrobe Change')+1;
  assert.ok(lookRow>0&&changeRow>0,'wardrobe looks appear in the description column and changes in requirements');
  const html=renderScheduleHtml(days.slice(0,1),{title:'Template Test'});
  assert.ok(html.includes('DATE: 12/7/2026'));
  assert.ok(html.includes('6:00A')&&html.includes('7:15A–8:00A'));
  assert.ok(html.includes('Wardrobe #1')&&html.includes('Wardrobe Change'));
  assert.ok(html.includes('<img src="data:image/png;base64,aW1hZ2UtZGF0YQ=='));
  console.log('styled Excel schedule export OK');
}
run().catch(e=>{console.error(e);process.exitCode=1});
