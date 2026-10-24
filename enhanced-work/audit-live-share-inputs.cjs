// Build the real request with live read-only token retrieval; never send a share.
const fs=require('fs'),vm=require('vm'),{createRequire}=require('module');
const root='/opt/jarvis-enhanced-v4.41.1', req=createRequire(root+'/util/request.js');
const {execFileSync}=require('child_process');
const pid=execFileSync('systemctl',['show','cove-enhanced','-p','MainPID','--value'],{encoding:'utf8'}).trim();
const key=JSON.parse(fs.readFileSync('/proc/'+pid+'/root/tmp/xeapi_public_key','utf8'));
const cookie=Object.fromEntries(fs.readFileSync('/var/lib/cove-enhanced/auth/cookie.txt','utf8').trim().split(';').filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i).trim(),x.slice(i+1)]}));
let captured,encOptions,tokenFetches=0;
const silent={log(){},info(){},warn(){},error(){},debug(){}};
const sandbox={module:{exports:{}},exports:{},Buffer,URLSearchParams,console:silent,global:{deviceId:cookie.deviceId},process:{env:{}},require:name=>{
 if(name==='axios')return {default:async settings=>{captured=settings;return {data:Buffer.from('{}'),headers:{},status:200}}};
 if(name==='./crypto')return {xeapi:(uri,data,options)=>{encOptions=options;return {C:'blocked',S:'blocked',R:'blocked'}},xeapiResDecrypt:()=>({code:200})};
 if(name==='./logger')return silent;
 if(name==='fs')return {existsSync:()=>true,readFileSync:p=>String(p).includes('xeapi_public_key')?JSON.stringify(key):''};
 if(name.includes('register_checktoken_v3'))return {getToken:async()=>{tokenFetches++;return req(name).getToken()}};
 return req(name);
}};
vm.runInNewContext(fs.readFileSync(root+'/util/request.js','utf8'),sandbox);
const bootstrap=fs.readFileSync(root+'/jarvis-bootstrap.cjs','utf8');
const match=bootstrap.match(/function normalizeShareOptions[\s\S]*?\r?\n}\r?\n/);
if(!match)throw new Error('profile normalizer unavailable');
vm.runInNewContext(match[0],sandbox);
(async()=>{
 const options=sandbox.normalizeShareOptions('/api/share/friends/resource',{crypto:'xeapi',checkToken:'v3',cookie,neapiRetried:true});
 await sandbox.module.exports('/api/share/friends/resource',{type:'song',msg:'blocked offline audit',id:'29452826'},options);
 const h=captured.headers;
 console.log(JSON.stringify({shareRequestsSent:0,readOnlyTokenFetches:tokenFetches,tokenPresent:!!h['X-antiCheatToken'],tokenLength:String(h['X-antiCheatToken']||'').length,musicSessionPresent:!!h['x-music-u'],deviceMatchesCookie:h['x-deviceid']===cookie.deviceId,secondaryDeviceMatches:h['x-sdeviceid']===(cookie.sDeviceId||cookie.deviceId),encryptionDeviceMatches:encOptions.deviceId===cookie.deviceId,keyVersionPresent:!!key.version,keySkPresent:!!key.sk,keyPublicPresent:!!key.publicKey,appver:h['x-appver'],osver:h['x-osver'],uidPassed:!!encOptions.uid}));
})().catch(e=>{console.error(e.name);process.exitCode=1});
