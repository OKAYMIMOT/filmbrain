const assert=require('assert');
const fs=require('fs'),os=require('os'),path=require('path'),XLSX=require('xlsx'),JSZip=require('jszip');
const {isStoryboard,parseStoryboard,attachWorkbookImages,namedImageShot}=require('./production_input');
const {extractText}=require('./ingest');
const {scheduleProduction}=require('./production_scheduler');

const text=[
  'DAY ONE',
  '__SHOT__\t1-1\tEli steps to the plate.\tEXT Little League field\tMorning\tRuss|Young Eli|BG x25\tCU past feet',
  '__SHOT__\t1-2\tEli swings.\tEXT Little League field\tMorning\tRuss|Young Eli|BG x25\tLow angle',
  '__SHOT__\t4-1\tRuss reaches for the coffee.\tINT Diner\tDay\tRuss|Waitress\tWide'
].join('\n');
assert.strictEqual(isStoryboard('Storyboard.pdf',text),true);
const scenes=parseStoryboard(text,'Storyboard.pdf');
assert.strictEqual(scenes.length,2);
assert.strictEqual(scenes[0].day_hint,1);
assert.strictEqual(scenes[0].location,'Little League field');
assert.strictEqual(scenes[0].tod,'MORNING');
assert.deepStrictEqual(scenes[0].characters,['Russ','Young Eli']);
assert.strictEqual(scenes[0].frames.length,2);
assert.deepStrictEqual(scenes[0].requirements,['BG x25']);

const schedule=scheduleProduction(scenes,{startDate:'2026-12-07',crewCall:'07:00',skipWeekends:false});
assert.strictEqual(schedule.days.length,1);
assert.strictEqual(schedule.days[0].storyboardDay,1);
assert.deepStrictEqual(schedule.days[0].scenes,['1','4']);
assert.ok(schedule.days[0].events.some(e=>e.kind==='SHOOT'));
assert.strictEqual(schedule.days[0].events.find(e=>e.kind==='General Crew Call').start,'07:00');

const workbookText=[
  '## Storyboard Day 1',
  'FRAMES,,SCENE DESCRIPTION,CAST,TIMES,SCENE REQUIREMENTS',
  '1-1,CU,INT. Diner - DAY,Russ|Mara,,Coffee cup',
  '1-2,Wide,INT. Diner - DAY,Russ,,Wardrobe #1',
].join('\n');
assert.strictEqual(isStoryboard('production.xlsx',workbookText),true);
const workbookScenes=parseStoryboard(workbookText,'production.xlsx');
assert.strictEqual(workbookScenes.length,1);
assert.deepStrictEqual(workbookScenes[0].frames.map(frame=>frame.id),['1-1','1-2']);
assert.strictEqual(workbookScenes[0].location,'Diner');
assert.strictEqual(workbookScenes[0].tod,'DAY');
assert.deepStrictEqual(workbookScenes[0].characters,['Russ','Mara']);
assert.deepStrictEqual(workbookScenes[0].requirements,['Coffee cup','Wardrobe #1']);
const splitIdText=[
  'SCENE #,SHOT #,SCENE DESCRIPTION,LOCATION,TIME OF DAY,CAST,FRAME,SCENE REQUIREMENTS',
  '1,1,EXT. Field - DAY,Field,Day,Russ,CU,Bat',
  '1,2,EXT. Field - DAY,Field,Day,Russ,Wide,Glove',
].join('\n');
assert.strictEqual(isStoryboard('production.xlsx',splitIdText),true);
assert.deepStrictEqual(parseStoryboard(splitIdText,'production.xlsx')[0].frames.map(frame=>frame.id),['1-1','1-2']);
assert.strictEqual(isStoryboard('production.xlsx','FRAME ID,DESCRIPTION\n1-1,One-frame board'),true);
assert.strictEqual(namedImageShot('board_scene_1-2.jpg'),'1-2');
assert.strictEqual(isStoryboard('board_scene_1-2.jpg','__SHOT__\t1-2\tStoryboard frame'),true);

async function testEmbeddedImageImport(){
  const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet([
    ['FRAMES','','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],
    ['1-1\n1-2','CU\nWide','INT. Diner - DAY','Mara','','Coffee cup'],
  ]);
  XLSX.utils.book_append_sheet(wb,ws,'Storyboard');
  XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
    ['SCENE #','SHOT #','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],
    ['1','2','INT. Diner - DAY','Mara','','Coffee cup'],
  ]),'Separate IDs');
  const zip=await JSZip.loadAsync(XLSX.write(wb,{bookType:'xlsx',type:'buffer'}));
  let sheet=await zip.file('xl/worksheets/sheet1.xml').async('string');
  sheet=sheet.replace('<worksheet ','<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  sheet=sheet.replace('</worksheet>','<drawing r:id="rIdDrawing"/></worksheet>');
  zip.file('xl/worksheets/sheet1.xml',sheet);
  zip.file('xl/worksheets/_rels/sheet1.xml.rels','<Relationships><Relationship Id="rIdDrawing" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>');
  let secondSheet=await zip.file('xl/worksheets/sheet2.xml').async('string');
  secondSheet=secondSheet.replace('<worksheet ','<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ');
  secondSheet=secondSheet.replace('</worksheet>','<drawing r:id="rIdDrawing"/></worksheet>');
  zip.file('xl/worksheets/sheet2.xml',secondSheet);
  zip.file('xl/worksheets/_rels/sheet2.xml.rels','<Relationships><Relationship Id="rIdDrawing" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing2.xml"/></Relationships>');
  const anchor=id=>`<xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="1" cy="1"/><xdr:pic><xdr:blipFill><a:blip r:embed="${id}"/></xdr:blipFill></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
  zip.file('xl/drawings/drawing1.xml',`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchor('rIdImage')}${anchor('rIdImage2')}</xdr:wsDr>`);
  zip.file('xl/drawings/_rels/drawing1.xml.rels','<Relationships><Relationship Id="rIdImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/><Relationship Id="rIdImage2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image2.png"/></Relationships>');
  zip.file('xl/drawings/drawing2.xml',`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchor('rIdSplitImage')}</xdr:wsDr>`);
  zip.file('xl/drawings/_rels/drawing2.xml.rels','<Relationships><Relationship Id="rIdSplitImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image3.png"/></Relationships>');
  zip.file('xl/media/image1.png',Buffer.from('storyboard-image'));
  zip.file('xl/media/image2.png',Buffer.from('second-storyboard-image'));
  zip.file('xl/media/image3.png',Buffer.from('split-id-storyboard-image'));
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'filmbrain-storyboard-')),file=path.join(directory,'storyboard.xlsx');
  try{
    fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer'}));
    const scenes=parseStoryboard(workbookText,'production.xlsx');
    await attachWorkbookImages(file,scenes);
    assert.strictEqual(scenes[0].frames[0].imageDataUrl,`data:image/png;base64,${Buffer.from('storyboard-image').toString('base64')}`);
    assert.strictEqual(scenes[0].frames[1].imageDataUrl,`data:image/png;base64,${Buffer.from('split-id-storyboard-image').toString('base64')}`);
    const imageSchedule=scheduleProduction(scenes,{startDate:'2026-12-07',crewCall:'07:00',skipWeekends:false});
    const scheduledFrames=imageSchedule.days[0].events.find(event=>event.kind==='SHOOT').scenes[0].frames;
    assert.strictEqual(scheduledFrames.find(f=>f.id==='1-2').imageDataUrl,scenes[0].frames[1].imageDataUrl);
    const imagePath=path.join(directory,'Storyboard_1-2.jpg');
    fs.writeFileSync(imagePath,Buffer.from('standalone-frame'));
    const imageText=await extractText(imagePath);
    assert.strictEqual(parseStoryboard(imageText,path.basename(imagePath))[0].frames[0].id,'1-2');
    const tablePath=path.join(directory,'storyboard.tsv');
    fs.writeFileSync(tablePath,'FRAMES\tSCENE DESCRIPTION\tCAST\n1-1\tINT. Diner - DAY\tMara\n');
    assert.strictEqual((await extractText(tablePath)).includes('1-1\tINT. Diner - DAY'),true);
    const macroPath=path.join(directory,'storyboard.xlsm'),macroBook=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(macroBook,XLSX.utils.aoa_to_sheet([['FRAMES'],['1-1']]),'Storyboard');
    fs.writeFileSync(macroPath,XLSX.write(macroBook,{bookType:'xlsx',type:'buffer'}));
    assert.strictEqual((await extractText(macroPath)).includes('1-1'),true);
  }finally{fs.rmSync(directory,{recursive:true,force:true});}
}
testEmbeddedImageImport().then(()=>console.log('Production attachment and storyboard image import OK')).catch(error=>{console.error(error);process.exitCode=1});
