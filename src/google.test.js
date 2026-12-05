const assert = require('assert');
const { authUrl, SCOPES, writeSchedule } = require('./google');

async function run() {
  const url = new URL(authUrl('client-id', 'http://127.0.0.1:4321/oauth2callback', 'state', 'v'.repeat(48)));
  assert.strictEqual(url.searchParams.get('scope'), SCOPES.join(' '));
  assert.strictEqual(url.searchParams.get('code_challenge_method'), 'S256');
  assert.strictEqual(url.searchParams.get('state'), 'state');

  const originalFetch = global.fetch, requests = [];
  global.fetch = async (url, options) => {
    requests.push({url:String(url),options});
    return {ok:true,status:200,json:async()=>requests.length===1?{spreadsheetId:'sheet-123'}:{updatedCells:16}};
  };
  try {
    const result = await writeSchedule({access_token:'access',refresh_token:'refresh',expires_at:Date.now()+3600000}, 'client-id', null, [{number:1,date:'2026-12-08',type:'day',locations:['Cafe'],scenes:['1'],eighths:8,cast:['A'] }]);
    assert.strictEqual(result.spreadsheetId,'sheet-123');
    assert.ok(result.url.includes('sheet-123'));
    assert.strictEqual(requests.length,3);
    assert.strictEqual(requests[1].options.method,'PUT');
    const body=JSON.parse(requests[1].options.body);
    assert.deepStrictEqual(body.values[0],['DAY 1','2026-12-08','day SHOOT','Cafe','FILMBRAIN']);
    assert.deepStrictEqual(body.values[1],['FRAMES','SCENE DESCRIPTION','CAST','TIMES','SCENE REQUIREMENTS']);
    assert.strictEqual(requests[2].options.method,'POST');
    assert.ok(JSON.parse(requests[2].options.body).requests.length>=6,'styled call-sheet grid is sent to Sheets');
  } finally { global.fetch=originalFetch; }
  console.log('Google OAuth and Sheets export OK');
}
run().catch(e=>{console.error(e);process.exitCode=1});
