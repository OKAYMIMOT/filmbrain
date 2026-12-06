const http = require('http'), crypto = require('crypto');
const SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const b64url = b => Buffer.from(b).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

function authUrl(clientId, redirectUri, state, verifier) {
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  Object.entries({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256' }).forEach(([k,v]) => u.searchParams.set(k,v));
  return u.toString();
}
async function listenForCode(clientId, openExternal) {
  const state = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(48)), server = http.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address(), redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  const codePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Google sign-in timed out. Please try again.')), 180000);
    server.on('request', (req, res) => { const u = new URL(req.url, redirectUri); if (u.pathname !== '/oauth2callback') return res.writeHead(404).end();
      if (u.searchParams.get('state') !== state) { res.writeHead(400).end('Sign-in state mismatch.'); clearTimeout(timer); return reject(new Error('Google sign-in could not be verified.')); }
      if (u.searchParams.has('error')) { res.writeHead(400, {'content-type':'text/html'}).end('<p>Google sign-in was cancelled. Return to FilmBrain.</p>'); clearTimeout(timer); return reject(new Error(`Google sign-in failed: ${u.searchParams.get('error')}`)); }
      res.writeHead(200, {'content-type':'text/html; charset=utf-8'}).end('<!doctype html><title>FilmBrain</title><p>You are connected. Return to FilmBrain.</p>'); clearTimeout(timer); resolve({code:u.searchParams.get('code'),redirectUri,verifier});
    });
  });
  try { await openExternal(authUrl(clientId, redirectUri, state, verifier)); return await codePromise; } finally { server.close(); }
}
async function tokenRequest(params) { const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params)});const d=await r.json();if(!r.ok)throw new Error(d.error_description||d.error||'Google token request failed.');return d; }
async function connect(clientId, openExternal) { if(!clientId)throw new Error('Google Sheets is not configured for this FilmBrain build yet.');const {code,redirectUri,verifier}=await listenForCode(clientId,openExternal);return tokenRequest({client_id:clientId,code,code_verifier:verifier,redirect_uri:redirectUri,grant_type:'authorization_code'}); }
async function accessToken(auth,clientId) { if(auth.expires_at>Date.now()+60000)return auth.access_token;const n=await tokenRequest({client_id:clientId,refresh_token:auth.refresh_token,grant_type:'refresh_token'});return {...auth,...n,refresh_token:n.refresh_token||auth.refresh_token,expires_at:Date.now()+n.expires_in*1000}; }
async function sheetsRequest(auth,clientId,url,options={}) { let a=await accessToken(auth,clientId);if(typeof a!=='string'){auth=a;a=a.access_token;}const r=await fetch(url,{...options,headers:{...(options.headers||{}),authorization:`Bearer ${a}`,...(options.body?{'content-type':'application/json'}:{})}});const d=r.status===204?null:await r.json();if(!r.ok)throw new Error(d?.error?.message||'Google Sheets request failed.');return{data:d,auth}; }

const RED={red:1,green:0,blue:0}, BLACK={red:0,green:0,blue:0}, GRAY={red:0.816,green:0.816,blue:0.816}, GREEN={red:0.576,green:0.769,blue:0.49}, PALEGREEN={red:0.776,green:0.878,blue:0.706};
const setCell=(userEnteredValue,format)=>({userEnteredValue, ...(format?{userEnteredFormat:format}:{})});
function makeRows(day, info, total) {
  const rows=[], styles=[], merges=[];
  const add=(v,k,merge)=>{rows.push(v);styles.push(k);if(merge)merges.push([rows.length-1,merge[0],merge[1]]);};
  const weekday=day.date?new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US',{weekday:'long'}):'';
  const date=day.date?new Date(`${day.date}T12:00:00`).toLocaleDateString('en-US') : '';
  add([`DAY: ${weekday}\nDATE: ${date}\nDAY: ${day.number} of ${total}`,'FILMBRAIN','','',`${info.title||'SHOOTING SCHEDULE'}\n${(day.locations||[]).join(' · ')}\n${info.address||''}${info.hospital?`\nNearest Hospital: ${info.hospital}`:''}`],'title');
  add(['','','','',''],'title');add(['','','','',''],'title');add(['FRAMES','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],'header');
  merges.push([0,0,2],[0,2,4],[0,4,5]);
  for(const c of ['Production Call','Breakfast RTS','General Crew Call']){const e=(day.events||[]).find(x=>x.kind===c);if(e)add(['','','',e.start===e.end?e.start:`${e.start}–${e.end}`,c],'call');}
  for(const e of day.events||[]){
    if(['Production Call','Breakfast RTS','General Crew Call'].includes(e.kind))continue;
    if(e.kind==='SET'){add([`${e.location||'Location to confirm'}\n${(e.sceneNumbers||[]).length?`Scenes ${(e.sceneNumbers||[]).join(', ')}`:''}`,'','','',`${e.start}–${e.end}\nSET`],'set');merges.push([rows.length-1,0,3]);continue;}
    if(e.kind==='SHOOT'){
      add(['','','',`${e.start}–${e.end}`,'SHOOT'],'shoot');merges.push([rows.length-1,0,3]);
      for(const s of e.scenes||[]){const fr=s.frames||[], frameText=fr.map(f=>f.id).filter(Boolean).join(' · ')||String(s.number||''),desc=[`${s.number||''}  ${s.heading||''}`,...fr.filter(f=>f.description&&f.description!==s.heading).map(f=>`${f.id} · ${f.description}`)].join('\n');const req=[...(s.requirements||[]),...fr.flatMap(f=>f.requirements||[])],ward=req.filter(x=>/wardrobe|costume|outfit|look/i.test(x));
        add([frameText,desc,(s.characters||[]).join('\n'),'',req.filter(x=>!ward.includes(x)).join('\n')],'scene');
        if(ward.length)add(['',ward.join('\n'),'','',''],'wardrobe');
      }
      continue;
    }
    if(e.kind==='Company Move'){add([`COMPANY MOVE · ${e.location||''}`,'','','',`${e.start}–${e.end}\nMove to next setup`],'move');merges.push([rows.length-1,0,3]);continue;}
    if(['Lunch','Camera Wrap','Crew Out'].includes(e.kind))add(['','','',e.start===e.end?e.start:`${e.start}–${e.end}`,e.kind],'call');
  }
  add([info.adName?`${info.adName} 1st AD${info.adPhone?`  ${info.adPhone}`:''}`:'FILMBRAIN · SCHEDULE DRAFT','','',`Page ${day.number}`,info.generatedAt||new Date().toLocaleString('en-US')],'footer');
  return {rows,styles,merges};
}
const fmt=(over={})=>({textFormat:{fontFamily:'Times New Roman',fontSize:9,foregroundColor:BLACK},verticalAlignment:'TOP',wrapStrategy:'WRAP',borders:{top:{style:'SOLID',color:BLACK},bottom:{style:'SOLID',color:BLACK},left:{style:'SOLID',color:BLACK},right:{style:'SOLID',color:BLACK}},...over});
function formatFor(kind){if(kind==='title')return fmt({textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true,foregroundColor:BLACK},horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});if(kind==='header')return fmt({textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true,foregroundColor:BLACK},horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE',backgroundColor:{red:0.94,green:0.94,blue:0.94}});if(kind==='set'||kind==='shoot'||kind==='move')return fmt({textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true,foregroundColor:kind==='shoot'?RED:BLACK},backgroundColor:GRAY,horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});if(kind==='wardrobe')return fmt({textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true,foregroundColor:BLACK},backgroundColor:GREEN,horizontalAlignment:'CENTER'});if(kind==='call')return fmt({textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true,foregroundColor:BLACK},verticalAlignment:'MIDDLE'});if(kind==='footer')return fmt({textFormat:{fontFamily:'Arial',fontSize:9,foregroundColor:BLACK},verticalAlignment:'MIDDLE',borders:{}});return fmt();}
async function writeSchedule(auth,clientId,sheetId,days,info={}){
  if(!days?.length)throw new Error('Build a schedule before saving it to Google Sheets.');
  if(!sheetId){const c=await sheetsRequest(auth,clientId,'https://sheets.googleapis.com/v4/spreadsheets',{method:'POST',body:JSON.stringify({properties:{title:info.title?`${info.title} · FilmBrain Schedule`:'FilmBrain Shoot Schedule'},sheets:days.map((d,i)=>({properties:{sheetId:1001+i,title:`Day ${d.number}`}}))})});sheetId=c.data.spreadsheetId;auth=c.auth;}
  let meta=await sheetsRequest(auth,clientId,`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties(sheetId,title)`);auth=meta.auth;
  let sheets=meta.data.sheets||[];const requests=[];
  // Match tabs by day label; create missing day tabs and rename default tabs when possible.
  for(let i=0;i<days.length;i++){const title=`Day ${days[i].number}`;let sh=sheets.find(s=>s.properties.title===title);if(!sh&&i===0&&sheets.length){sh=sheets[0];requests.push({updateSheetProperties:{properties:{sheetId:sh.properties.sheetId,title},fields:'title'}});sh.properties.title=title;}if(!sh){const id=2001+i;requests.push({addSheet:{properties:{sheetId:id,title}}});sh={properties:{sheetId:id,title}};sheets.push(sh);}const {sheetId:gid}=sh.properties,{rows,styles,merges}=makeRows(days[i],info,days.length);
    requests.push({unmergeCells:{range:{sheetId:gid,startRowIndex:0,endRowIndex:500,startColumnIndex:0,endColumnIndex:5}}});
    requests.push({repeatCell:{range:{sheetId:gid,startRowIndex:0,endRowIndex:500,startColumnIndex:0,endColumnIndex:5},cell:{userEnteredValue:null,userEnteredFormat:{}},fields:'userEnteredValue,userEnteredFormat'}});
    requests.push({updateCells:{range:{sheetId:gid,startRowIndex:0,startColumnIndex:0},rows:rows.map((r,n)=>({values:r.map((v,c)=>{let f=formatFor(styles[n]);if(styles[n]==='scene'&&c===0)f=fmt({textFormat:{fontFamily:'Times New Roman',fontSize:8,foregroundColor:{red:0.25,green:0.33,blue:0.42}},backgroundColor:{red:0.93,green:0.96,blue:0.98},horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});return setCell(v?{stringValue:String(v)}:undefined,f);})})),fields:'userEnteredValue,userEnteredFormat'}});
    for(const [row,start,end] of merges)requests.push({mergeCells:{range:{sheetId:gid,startRowIndex:row,endRowIndex:row+1,startColumnIndex:start,endColumnIndex:end},mergeType:'MERGE_ALL'}});
    requests.push({updateSheetProperties:{properties:{sheetId:gid,gridProperties:{frozenRowCount:4,hideGridlines:true}},fields:'gridProperties.frozenRowCount,gridProperties.hideGridlines'}});
    for(const [col,pixelSize] of [210,320,136,88,380].entries())requests.push({updateDimensionProperties:{range:{sheetId:gid,dimension:'COLUMNS',startIndex:col,endIndex:col+1},properties:{pixelSize},fields:'pixelSize'}});
    const heights=rows.map((_,r)=>r<3?18:r===3?24:styles[r]==='scene'?112:styles[r]==='title'?18:styles[r]==='footer'?24:styles[r]==='shoot'||styles[r]==='set'||styles[r]==='move'?28:styles[r]==='wardrobe'?22:30);
    for(let r=0;r<heights.length;r++)requests.push({updateDimensionProperties:{range:{sheetId:gid,dimension:'ROWS',startIndex:r,endIndex:r+1},properties:{pixelSize:heights[r]},fields:'pixelSize'}});
  }
  const done=await sheetsRequest(auth,clientId,`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`,{method:'POST',body:JSON.stringify({requests})});
  return{spreadsheetId:sheetId,url:`https://docs.google.com/spreadsheets/d/${sheetId}/edit`,auth:done.auth};
}
module.exports={SCOPES,authUrl,listenForCode,tokenRequest,connect,accessToken,sheetsRequest,writeSchedule,makeRows,formatFor};
