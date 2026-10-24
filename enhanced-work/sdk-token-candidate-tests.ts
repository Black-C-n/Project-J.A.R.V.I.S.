import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('standalone Enhanced strips loopback forwarding while preserving real address',()=>{const source=readFileSync(new URL('../ops/enhanced-bootstrap.cjs',import.meta.url),'utf8');const fn=source.match(/function normalizeForwardedIp\(ip\) \{[^}]+\}/)?.[0];assert.ok(fn);const normalize=new Function('return ('+fn+')')();for(const ip of ['127.0.0.1','127.2.3.4','::1','::ffff:127.0.0.1',''])assert.equal(normalize(ip),'');assert.equal(normalize('47.116.64.108'),'47.116.64.108');});

test('share defaults agree with upstream UA while other routes and explicit clients are preserved',()=>{const source=readFileSync(new URL('../ops/enhanced-bootstrap.cjs',import.meta.url),'utf8');const start=source.indexOf('function normalizeShareOptions('),end=source.indexOf('\nasync function prepareShareToken',start);assert.ok(start>=0&&end>start);const normalize=new Function('return ('+source.slice(start,end)+')')();const original={crypto:'xeapi',cookie:{MUSIC_U:'secret',deviceId:'fixed'}};const adjusted=normalize('/api/share/friends/resource',original);assert.equal(adjusted.cookie.appver,'9.5.61');assert.equal(adjusted.cookie.osver,'12');assert.match(adjusted.ua,/9\.5\.61.*Android 12/);assert.equal(adjusted.cookie.MUSIC_U,'secret');assert.equal(adjusted.cookie.deviceId,'fixed');assert.deepEqual(original.cookie,{MUSIC_U:'secret',deviceId:'fixed'});assert.equal(normalize('/api/user/account',original),original);const explicit={...original,ua:'explicit'};assert.equal(normalize('/api/share/friends/resource',explicit),explicit);});

test('share requires SDK business token and leaves unrelated routes untouched',async()=>{
 const source=readFileSync(new URL('../ops/enhanced-bootstrap.cjs',import.meta.url),'utf8');
 const start=source.indexOf('async function prepareShareToken('),end=source.indexOf('\nrequire.cache[requestPath].exports',start);
 const prepare=new Function('return ('+source.slice(start,end)+')')();
 const original={crypto:'xeapi',checkToken:'v3',headers:{existing:'kept'}};let calls=0;
 const getToken=async()=>{calls++;return 'sdk-business-token';};
 assert.equal(await prepare('/api/user/account',original,getToken),original);assert.equal(calls,0);
 const result=await prepare('/api/share/friends/resource',original,getToken);
 assert.equal(calls,1);assert.equal(result.checkToken,false);assert.equal(result.headers['X-antiCheatToken'],'sdk-business-token');assert.equal(result.headers.existing,'kept');assert.equal(original.checkToken,'v3');
 for(const token of ['', ' ', 'a'.repeat(32)])await assert.rejects(prepare('/api/share/friends/resource',original,async()=>token),/SHARE_BUSINESS_TOKEN_UNAVAILABLE/);
 await assert.rejects(prepare('/api/share/friends/resource',original,async()=>{throw new Error('sdk failed')}),/sdk failed/);
});
