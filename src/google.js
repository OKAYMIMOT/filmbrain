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
  const state = b64url(crypto.randomBytes(24)), verifier = b64url(crypto.randomBytes(48));
  const server = http.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address(), redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  const codePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Google sign-in timed out. Please try again.')), 180000);
    server.on('request', (req, res) => {
      const u = new URL(req.url, redirectUri);
      if (u.pathname !== '/oauth2callback') { res.writeHead(404).end(); return; }
      if (u.searchParams.get('state') !== state) { res.writeHead(400).end('Sign-in state mismatch.'); clearTimeout(timer); reject(new Error('Google sign-in could not be verified.')); return; }
      if (u.searchParams.has('error')) { res.writeHead(400, {'content-type':'text/html'}).end('<p>Google sign-in was cancelled. Return to FilmBrain.</p>'); clearTimeout(timer); reject(new Error(`Google sign-in failed: ${u.searchParams.get('error')}`)); return; }
      const code = u.searchParams.get('code');
      res.writeHead(200, {'content-type':'text/html; charset=utf-8'}).end('<!doctype html><title>FilmBrain</title><p>You are connected. Return to FilmBrain.</p>');
      clearTimeout(timer); resolve({ code, redirectUri, verifier });
    });
  });
  try { await openExternal(authUrl(clientId, redirectUri, state, verifier)); return await codePromise; }
  finally { server.close(); }
}

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body:new URLSearchParams(params) });
  const data = await r.json(); if (!r.ok) throw new Error(data.error_description || data.error || 'Google token request failed.'); return data;
}

async function connect(clientId, openExternal) {
  if (!clientId) throw new Error('Google Sheets is not configured for this FilmBrain build yet.');
  const {code, redirectUri, verifier} = await listenForCode(clientId, openExternal);
  return tokenRequest({ client_id:clientId, code, code_verifier:verifier, redirect_uri:redirectUri, grant_type:'authorization_code' });
}

async function accessToken(auth, clientId) {
  if (auth.expires_at > Date.now() + 60000) return auth.access_token;
  const next = await tokenRequest({ client_id:clientId, refresh_token:auth.refresh_token, grant_type:'refresh_token' });
  return { ...auth, ...next, refresh_token:next.refresh_token || auth.refresh_token, expires_at:Date.now() + next.expires_in * 1000 };
}

async function sheetsRequest(auth, clientId, url, options={}) {
  let a = await accessToken(auth, clientId); if (typeof a !== 'string') { auth = a; a = a.access_token; }
  const r = await fetch(url, { ...options, headers:{ ...(options.headers||{}), authorization:`Bearer ${a}`, ...(options.body?{'content-type':'application/json'}:{}) } });
  const data = r.status === 204 ? null : await r.json(); if (!r.ok) throw new Error(data?.error?.message || 'Google Sheets request failed.'); return { data, auth };
}

async function writeSchedule(auth, clientId, sheetId, days, info={}) {
  if (!sheetId) {
    const created = await sheetsRequest(auth, clientId, 'https://sheets.googleapis.com/v4/spreadsheets', {method:'POST',body:JSON.stringify({properties:{title:'FilmBrain Shoot Schedule'},sheets:[{properties:{title:'Shoot Schedule'}}]})});
    sheetId = created.data.spreadsheetId; auth = created.auth;
  }
  const values = [], kinds=[];
  const push=(row,kind)=>{values.push(row);kinds.push(kind)};
  for (const d of days) {
    push([`DAY ${d.number}`,d.date,`${d.type||'DAY'} SHOOT`,(d.locations||[]).join(' · '),infoTitle(info)],'day');
    push(['FRAMES','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS'],'header');
    for (const e of d.events||[]) {
      if (['Production Call','Breakfast RTS','General Crew Call','Lunch','Camera Wrap','Crew Out'].includes(e.kind)) push(['','','',e.start===e.end?e.start:`${e.start}–${e.end}`,e.kind],'milestone');
      else if (e.kind==='Company Move') push(['',`COMPANY MOVE · ${e.location}`,'',`${e.start}–${e.end}`,'Move to next setup'],'move');
      else if (e.kind==='SET'||e.kind==='SHOOT') {
        push(['',`${e.location} · Scenes ${(e.sceneNumbers||[]).join(', ')}`,'',`${e.start}–${e.end}`,e.kind],e.kind==='SET'?'set':'shoot');
        if(e.kind==='SHOOT') for(const s of e.scenes||[]){
          const req=[...(s.requirements||[]),...(s.frames||[]).flatMap(f=>f.requirements||[])];
          push([(s.frames||[]).map(f=>`${f.id}${f.frame?` ${f.frame}`:''}`).join('\n')||s.number,`${s.number} · ${s.heading||''}`,(s.characters||[]).join('\n'),'',req.filter(x=>!/wardrobe|costume|outfit|look/i.test(x)).join('\n')],'scene');
          const wardrobe=req.filter(x=>/wardrobe|costume|outfit|look/i.test(x));if(wardrobe.length)push(['',wardrobe.join('\n'),'','',''],'wardrobe');
        }
      }
    }
    push(['','','','',''],'spacer');
  }
  const range = encodeURIComponent("'Shoot Schedule'!A1:E");
  const saved = await sheetsRequest(auth, clientId, `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?valueInputOption=USER_ENTERED`, {method:'PUT',body:JSON.stringify({values})});
  const requests=[
    {repeatCell:{range:{sheetId:0,startRowIndex:0,endRowIndex:values.length,startColumnIndex:0,endColumnIndex:5},cell:{userEnteredFormat:{textFormat:{fontFamily:'Times New Roman',fontSize:10,foregroundColor:{red:0,green:0,blue:0}},verticalAlignment:'TOP',wrapStrategy:'WRAP',borders:{top:{style:'SOLID',color:{red:0,green:0,blue:0}},bottom:{style:'SOLID',color:{red:0,green:0,blue:0}},left:{style:'SOLID',color:{red:0,green:0,blue:0}},right:{style:'SOLID',color:{red:0,green:0,blue:0}}}}},fields:'userEnteredFormat'}},
    ...[280,420,185,120,370].map((pixelSize,index)=>({updateDimensionProperties:{range:{sheetId:0,dimension:'COLUMNS',startIndex:index,endIndex:index+1},properties:{pixelSize},fields:'pixelSize'}}))
  ];
  for(let i=0;i<kinds.length;i++){
    const kind=kinds[i],format={};
    if(kind==='day')format.textFormat={fontFamily:'Times New Roman',fontSize:10,bold:true};
    if(kind==='header')Object.assign(format,{textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true},horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});
    if(['set','shoot','move'].includes(kind))Object.assign(format,{backgroundColor:{red:0.816,green:0.816,blue:0.816},textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true,foregroundColor:kind==='shoot'?{red:1,green:0,blue:0}:{red:0,green:0,blue:0}},horizontalAlignment:'CENTER',verticalAlignment:'MIDDLE'});
    if(kind==='wardrobe')Object.assign(format,{backgroundColor:{red:0.576,green:0.769,blue:0.49},textFormat:{fontFamily:'Times New Roman',fontSize:9,bold:true},horizontalAlignment:'CENTER'});
    if(kind==='milestone')format.textFormat={fontFamily:'Times New Roman',fontSize:9,bold:true};
    if(kind==='spacer')format.backgroundColor={red:1,green:1,blue:1};
    if(Object.keys(format).length)requests.push({repeatCell:{range:{sheetId:0,startRowIndex:i,endRowIndex:i+1,startColumnIndex:0,endColumnIndex:5},cell:{userEnteredFormat:format},fields:'userEnteredFormat'}});
    if(['day','header','set','shoot','scene','milestone','move'].includes(kind))requests.push({updateDimensionProperties:{range:{sheetId:0,dimension:'ROWS',startIndex:i,endIndex:i+1},properties:{pixelSize:kind==='day'?38:kind==='header'?26:kind==='set'||kind==='shoot'?28:kind==='scene'?96:kind==='milestone'?28:kind==='move'?28:26},fields:'pixelSize'}});
  }
  const styled=await sheetsRequest(saved.auth,clientId,`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`,{method:'POST',body:JSON.stringify({requests})});
  return { spreadsheetId:sheetId, url:`https://docs.google.com/spreadsheets/d/${sheetId}/edit`, auth:styled.auth };
}

function infoTitle(info={}){return [info.title,info.address,info.hospital?`Nearest Hospital: ${info.hospital}`:''].filter(Boolean).join('\n')||'FILMBRAIN';}

module.exports = { SCOPES, authUrl, listenForCode, tokenRequest, connect, accessToken, sheetsRequest, writeSchedule };
