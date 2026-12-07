const http=require('http'),crypto=require('crypto');
const SCOPES=['https://www.googleapis.com/auth/drive.file'];
const b64url=b=>Buffer.from(b).toString('base64').replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
function authUrl(clientId,redirectUri,state,verifier){const challenge=b64url(crypto.createHash('sha256').update(verifier).digest()),u=new URL('https://accounts.google.com/o/oauth2/v2/auth');Object.entries({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:SCOPES.join(' '),access_type:'offline',prompt:'consent',state,code_challenge:challenge,code_challenge_method:'S256'}).forEach(([k,v])=>u.searchParams.set(k,v));return u.toString();}
async function listenForCode(clientId,openExternal){const state=b64url(crypto.randomBytes(24)),verifier=b64url(crypto.randomBytes(48)),server=http.createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const{port}=server.address(),redirectUri=`http://127.0.0.1:${port}/oauth2callback`;const codePromise=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Google sign-in timed out. Please try again.')),180000);server.on('request',(req,res)=>{const u=new URL(req.url,redirectUri);if(u.pathname!=='/oauth2callback')return res.writeHead(404).end();if(u.searchParams.get('state')!==state){res.writeHead(400).end('Sign-in state mismatch.');clearTimeout(timer);return reject(new Error('Google sign-in could not be verified.'))}if(u.searchParams.has('error')){res.writeHead(400,{'content-type':'text/html'}).end('<p>Google sign-in was cancelled. Return to FilmBrain.</p>');clearTimeout(timer);return reject(new Error(`Google sign-in failed: ${u.searchParams.get('error')}`))}res.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end('<!doctype html><title>FilmBrain</title><p>You are connected. Return to FilmBrain.</p>');clearTimeout(timer);resolve({code:u.searchParams.get('code'),redirectUri,verifier})})});try{await openExternal(authUrl(clientId,redirectUri,state,verifier));return await codePromise}finally{server.close()}}
async function tokenRequest(params){const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params)}),d=await r.json();if(!r.ok)throw new Error(d.error_description||d.error||'Google token request failed.');return d;}
async function connect(clientId,openExternal,clientSecret=''){if(!clientId)throw new Error('Google Sheets is not configured for this FilmBrain build yet.');const{code,redirectUri,verifier}=await listenForCode(clientId,openExternal);return tokenRequest({client_id:clientId,...(clientSecret?{client_secret:clientSecret}:{}),code,code_verifier:verifier,redirect_uri:redirectUri,grant_type:'authorization_code'});}
async function accessToken(auth,clientId,clientSecret=''){if(auth.expires_at>Date.now()+60000)return auth.access_token;const n=await tokenRequest({client_id:clientId,...(clientSecret?{client_secret:clientSecret}:{}),refresh_token:auth.refresh_token,grant_type:'refresh_token'});return{...auth,...n,refresh_token:n.refresh_token||auth.refresh_token,expires_at:Date.now()+n.expires_in*1000};}
async function sheetsRequest(auth,clientId,url,options={},clientSecret=''){let a=await accessToken(auth,clientId,clientSecret);if(typeof a!=='string'){auth=a;a=a.access_token}const r=await fetch(url,{...options,headers:{...(options.headers||{}),authorization:`Bearer ${a}`,...(options.body?{'content-type':'application/json'}:{})}}),d=r.status===204?null:await r.json();if(!r.ok)throw new Error(d?.error?.message||'Google Sheets request failed.');return{data:d,auth};}
const RED={red:1,green:0,blue:0},BLACK={red:0,green:0,blue:0},GRAY={red:0.8,green:0.8,blue:0.8},GREEN={red:0.576,green:0.769,blue:0.49},PALEGREEN={red:0.714,green:0.843,blue:0.659},WHITE={red:1,green:1,blue:1};
const setCell=(v,f,r)=>({userEnteredValue:v,...(f?{userEnteredFormat:f}:{}),...(r?.length?{textFormatRuns:r}:{})});
const hm=t=>{const m=String(t||'').match(/^(\d{1,2}):(\d{2})$/);if(!m||+m[1]>23||+m[2]>59)return'TBD';const h=+m[1];return`${h%12||12}:${m[2]}${h>=12?'P':'A'}`};
const timeRange=e=>{const start=hm(e.start),end=hm(e.end);return start==='TBD'&&end==='TBD'?'TBD':`${start}–${end}`};
const timingStatus=day=>day.timingSource==='imported'?`SOURCE TIMES IMPORTED${day.warnings?.length?` · ${day.warnings.length} SOURCE WARNING(S)`:''}`:'';
async function uploadDriveImage(auth,clientId,dataUrl,name,clientSecret=''){
  const m=String(dataUrl||'').match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if(!m)return '';
  const mime=m[1].toLowerCase()==='image/jpg'?'image/jpeg':m[1].toLowerCase(),ext=mime.split('/')[1]==='jpeg'?'jpg':mime.split('/')[1];
  const boundary='filmbrain_'+crypto.randomBytes(8).toString('hex');
  const meta=JSON.stringify({name:`${name||'storyboard'}.${ext}`,mimeType:mime});
  const head=Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mime}\r\nContent-Transfer-Encoding: base64\r\n\r\n`,'utf8');
  const tail=Buffer.from(`\r\n--${boundary}--`,'utf8');
  const body=Buffer.concat([head,Buffer.from(m[2],'utf8'),tail]);
  const a=await accessToken(auth,clientId,clientSecret);
  const up=await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{authorization:`Bearer ${a}`,'content-type':`multipart/related; boundary=${boundary}`},body});
  if(!up.ok){const err=await up.text().catch(()=>up.status);throw new Error(`Google Drive image upload failed (${up.status}): ${err}`);}
  const {id}=await up.json();
  if(!id)throw new Error('Google Drive image upload did not return a file ID.');
  const perm=await fetch(`https://www.googleapis.com/drive/v3/files/${id}/permissions`,{method:'POST',headers:{authorization:`Bearer ${a}`,'content-type':'application/json'},body:JSON.stringify({role:'reader',type:'anyone'})});
  if(!perm.ok){const err=await perm.text().catch(()=>perm.status);throw new Error(`Google Drive image permission failed (${perm.status}): ${err}`);}
  return `https://lh3.googleusercontent.com/d/${id}`;
}
function makeRows(day,info,total){
  const rows=[],styles=[],heights=[],merges=[],rich=[],images=[];const add=(v,k,h)=>{rows.push(v);styles.push(k);heights.push(h);return rows.length-1};
  const weekday=day.date?new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US',{weekday:'long'}):'',date=day.date?new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US'):'';
  const locations=day.locations||[];const metaRow=add(['DAY:',weekday,info.title||'FILMBRAIN SHOOT SCHEDULE','','',locations[0]||''],'meta',20);merges.push([metaRow,2,5]);
  add(['DATE:',date,'','','',locations[1]||info.address||''],'meta',20);add(['DAY:',`${day.number} of ${total}`,'','','',locations[2]||info.hospital||''],'meta',20);add(['FRAMES','','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],'header',26);
  const calls=['Production Call','Breakfast RTS','General Crew Call'].map(k=>(day.events||[]).find(e=>e.kind===k)).filter(Boolean);for(const e of calls)add(['','','','',hm(e.start),e.kind],'call',17);
  const events=day.events||[];
  for(let i=0;i<events.length;i++){const e=events[i];if(['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind))continue;
    if(e.kind==='SET'){
      const loc=`${e.location||'Location to confirm'}${(e.sceneNumbers||[]).length?` · Scenes ${(e.sceneNumbers||[]).join(', ')}`:''}`;
      const ri=add([loc,'','','',timeRange(e),'SET'],'action',20);merges.push([ri,0,4]);
      const shoot=events[i+1]?.kind==='SHOOT'?events[++i]:null;
      if(shoot){const si=add(['','','','',timeRange(shoot),'SHOOT'],'shoot',20);merges.push([si,0,4]);for(const c of [4,5])rich.push({row:si,col:c,runs:[{startIndex:0,format:{foregroundColor:RED,bold:true,fontFamily:'Rockwell',fontSize:8}}]})}
      const frameKey=id=>{const m=String(id||'').match(/^(\d+)-(\d+)/);return m?[Number(m[1]),Number(m[2])]:[Infinity,Infinity]};
      for(const s of shoot?.scenes||[]){const fr=[...(s.frames||[])].sort((a,b)=>{const ka=frameKey(a.id),kb=frameKey(b.id);return ka[0]-kb[0]||ka[1]-kb[1]}),ids=fr.map(f=>f.id).filter(Boolean),frameText=ids.join('\n')||String(s.number||''),desc=[s.heading||`Scene ${s.number||''}`,...fr.map(f=>f.description||f.frame).filter(v=>v&&v!==s.heading)].join('\n'),req=[...(s.requirements||[]),...fr.flatMap(f=>f.requirements||[])],ward=req.filter(x=>/wardrobe|costume|outfit|look/i.test(x)),change=ward.filter(x=>/wardrobe change/i.test(x)),looks=ward.filter(x=>!change.includes(x)),other=req.filter(x=>!ward.includes(x)).join('\n'),imgFrame=fr.find(f=>f.imageDataUrl||f.image?.dataUrl||f.image||f.imageData?.dataUrl||f.imageData||f.thumbnail),imgUrl=imgFrame?(imgFrame.imageDataUrl||imgFrame.image?.dataUrl||imgFrame.image||imgFrame.imageData?.dataUrl||imgFrame.imageData||imgFrame.thumbnail):'',h=Math.min(180,Math.max(72,88+Math.ceil(Math.max(ids.length,1)/2)*32));
        const rowIdx=add([frameText,'',desc,(s.characters||[]).join('\n'),'',other],'scene',h);if(imgUrl)images.push({row:rowIdx,col:1,dataUrl:imgUrl,name:imgFrame.id||`scene_${s.number||'frame'}`});if(looks.length)add(['','',looks.join('\n'),'','',''],'wardrobe',18);if(change.length)add(['','','','','',change.join('\n')],'wardrobeChange',18);
      }continue;
    }
    if(e.kind==='SHOOT')continue;
    if(e.kind==='Company Move'){const ri=add([`COMPANY MOVE · ${e.location||''}`,'','','',timeRange(e),'Move to next setup'],'move',20);merges.push([ri,0,4]);continue;}
    if(['Lunch','Camera Wrap','Crew Out'].includes(e.kind))add(['','','','',e.start===e.end?hm(e.start):timeRange(e),e.kind],'call',20);
  }
  add([`${info.adName?`${info.adName} 1st AD${info.adPhone?`  ${info.adPhone}`:''}`:'FILMBRAIN · SCHEDULE DRAFT'} · ${timingStatus(day)}`,'','','',`Page ${day.number}`,info.generatedAt||new Date().toLocaleString('en-US')],'footer',26);
  return{rows,styles,heights,merges,rich,images};
}
const border={top:{style:'SOLID',color:BLACK},bottom:{style:'SOLID',color:BLACK},left:{style:'SOLID',color:BLACK},right:{style:'SOLID',color:BLACK}};
const bandBorder={top:{style:'SOLID_MEDIUM',color:BLACK},bottom:{style:'SOLID_MEDIUM',color:BLACK},left:{style:'SOLID',color:BLACK},right:{style:'SOLID',color:BLACK}};
const fmt=(o={})=>({textFormat:{fontFamily:'Rockwell',fontSize:8,bold:true,foregroundColor:BLACK},verticalAlignment:'TOP',wrapStrategy:'WRAP',borders:border,...o});
function formatFor(kind,col){
  if(kind==='meta')return fmt({textFormat:{fontFamily:'Rockwell',fontSize:9,bold:true,foregroundColor:BLACK},horizontalAlignment:col===0?'LEFT':col===5?'RIGHT':'CENTER',verticalAlignment:'MIDDLE',borders:{}});
  if(kind==='header')return fmt({horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});
  if(kind==='action'||kind==='move'||kind==='shoot'){
    const textFormat=kind==='shoot'&&col===4?{fontFamily:'Rockwell',fontSize:8,bold:false,foregroundColor:RED}:kind==='shoot'&&col===5?{fontFamily:'Rockwell',fontSize:8,bold:true,foregroundColor:RED}:col===4?{fontFamily:'Rockwell',fontSize:8,bold:false,foregroundColor:BLACK}:undefined;
    return fmt({backgroundColor:GRAY,textFormat,horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE',borders:bandBorder});
  }
  if(kind==='wardrobe')return fmt({backgroundColor:col===2||col===5?GREEN:WHITE,horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});
  if(kind==='wardrobeChange')return fmt({backgroundColor:col===5?PALEGREEN:WHITE,horizontalAlignment:'LEFT',verticalAlignment:'TOP'});
  if(kind==='call')return fmt({textFormat:col===4?{fontFamily:'Rockwell',fontSize:8,bold:false,foregroundColor:BLACK}:undefined,verticalAlignment:'MIDDLE'});
  if(kind==='footer')return fmt({textFormat:{fontFamily:'Rockwell',fontSize:9,foregroundColor:BLACK},verticalAlignment:'MIDDLE',borders:{}});
  if(kind==='scene'&&col===0)return fmt({horizontalAlignment:'CENTER',verticalAlignment:'TOP'});
  if(kind==='scene'&&col===1)return fmt({textFormat:{fontFamily:'Rockwell',fontSize:8,bold:false,foregroundColor:BLACK},horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});
  if(kind==='scene'&&col===3)return fmt({textFormat:{fontFamily:'Rockwell',fontSize:8,bold:false,foregroundColor:BLACK},horizontalAlignment:'CENTER'});
  return fmt();
}
async function writeSchedule(auth,clientId,sheetId,days,info={},clientSecret=''){
  if(!days?.length)throw new Error('Build a schedule before saving it to Google Sheets.');
  if(!sheetId){const c=await sheetsRequest(auth,clientId,'https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',body:JSON.stringify({properties:{title:info.title?`${info.title} · FilmBrain Schedule`:'FilmBrain Shoot Schedule'},sheets:days.map((d,i)=>({properties:{sheetId:1001+i,title:`Day ${d.number}`}}))})},clientSecret);sheetId=c.data.spreadsheetId;auth=c.auth;}
  let meta=await sheetsRequest(auth,clientId,`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties(sheetId,title)`,{},clientSecret);auth=meta.auth;let sheets=meta.data.sheets||[];const requests=[];
  const imageCache=new Map();
  for(let i=0;i<days.length;i++){const title=`Day ${days[i].number}`;let sh=sheets.find(s=>s.properties.title===title);if(!sh&&i===0&&sheets.length){sh=sheets[0];requests.push({updateSheetProperties:{properties:{sheetId:sh.properties.sheetId,title},fields:'title'}});sh.properties.title=title;}if(!sh){const id=2001+i;requests.push({addSheet:{properties:{sheetId:id,title}}});sh={properties:{sheetId:id,title}};sheets.push(sh);}const gid=sh.properties.sheetId,{rows,styles,heights,merges,rich,images}=makeRows(days[i],info,days.length),runs=new Map(rich.map(x=>[`${x.row}:${x.col}`,x.runs]));
    const imageFormulas=new Map();
    for(const img of images){let url=imageCache.get(img.dataUrl);if(url===undefined){url=await uploadDriveImage(auth,clientId,img.dataUrl,img.name,clientSecret);imageCache.set(img.dataUrl,url);}if(url)imageFormulas.set(`${img.row}:${img.col}`,`=IMAGE("${url}")`);}
    requests.push({unmergeCells:{range:{sheetId:gid,startRowIndex:0,endRowIndex:1200,startColumnIndex:0,endColumnIndex:6}}});requests.push({repeatCell:{range:{sheetId:gid,startRowIndex:0,endRowIndex:1200,startColumnIndex:0,endColumnIndex:6},cell:{userEnteredValue:null,userEnteredFormat:{},textFormatRuns:[]},fields:'userEnteredValue,userEnteredFormat,textFormatRuns'}});
    requests.push({updateCells:{range:{sheetId:gid,startRowIndex:0,startColumnIndex:0},rows:rows.map((r,n)=>({values:r.map((v,c)=>{const wardrobeChange=styles[n]==='scene'&&c===5&&/wardrobe change/i.test(String(v||'')),formula=imageFormulas.get(`${n}:${c}`);return setCell(formula?{formulaValue:formula}:v?{stringValue:String(v)}:undefined,formatFor(wardrobeChange?'wardrobeChange':styles[n],c),runs.get(`${n}:${c}`));})})),fields:'userEnteredValue,userEnteredFormat,textFormatRuns'}});
    for(const [row,start,end]of merges)requests.push({mergeCells:{range:{sheetId:gid,startRowIndex:row,endRowIndex:row+1,startColumnIndex:start,endColumnIndex:end},mergeType:'MERGE_ALL'}});
    requests.push({updateSheetProperties:{properties:{sheetId:gid,gridProperties:{frozenRowCount:4,hideGridlines:true}},fields:'gridProperties.frozenRowCount,gridProperties.hideGridlines'}});
    for(const [col,pixelSize]of[91,329,456,193,129,574].entries())requests.push({updateDimensionProperties:{range:{sheetId:gid,dimension:'COLUMNS',startIndex:col,endIndex:col+1},properties:{pixelSize},fields:'pixelSize'}});
    for(let row=0;row<heights.length;row++)if(heights[row])requests.push({updateDimensionProperties:{range:{sheetId:gid,dimension:'ROWS',startIndex:row,endIndex:row+1},properties:{pixelSize:heights[row]},fields:'pixelSize'}});
  }
  const done=await sheetsRequest(auth,clientId,`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`,{method:'POST',body:JSON.stringify({requests})});return{spreadsheetId:sheetId,url:`https://docs.google.com/spreadsheets/d/${sheetId}/edit`,auth:done.auth};
}
module.exports={SCOPES,authUrl,listenForCode,tokenRequest,connect,accessToken,sheetsRequest,writeSchedule,makeRows,formatFor};
