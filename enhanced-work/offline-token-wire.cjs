// Offline request assembly audit. Axios and token services are replaced; zero network.
const fs=require('fs'),vm=require('vm'),{createRequire}=require('module');
const root='/opt/jarvis-enhanced-v4.41.1', req=createRequire(root+'/util/request.js');
let captured,plaintext,cryptoOptions;
const encrypt={xeapi:(uri,data,options)=>{plaintext={uri,data};cryptoOptions=options;return {C:'offline',S:'offline',R:'offline'}},xeapiResDecrypt:()=>({code:200})};
const silent={log(){},info(){},warn(){},error(){},debug(){}};
const sandbox={module:{exports:{}},exports:{},Buffer,URLSearchParams,console:silent,global:{deviceId:'offline-device'},process:{env:{}},require:name=>{
 if(name==='axios')return {default:async settings=>{captured=settings;return {data:Buffer.from('{}'),headers:{},status:200}}};
 if(name==='./crypto')return encrypt;
 if(name==='./logger')return silent;
 if(name==='fs')return {existsSync:()=>true,readFileSync:p=>String(p).includes('xeapi_public_key')?JSON.stringify({version:'offline',sk:'offline',publicKey:'offline'}):''};
 if(name.includes('register_checktoken'))return {getToken:async()=>'offline-token'};
 return req(name);
}};
vm.runInNewContext(fs.readFileSync(root+'/util/request.js','utf8'),sandbox,{filename:'audited-request.js'});
(async()=>{
 const assert=require('assert/strict');
 const candidate=fs.readFileSync('/home/admin/cove-enhanced-stage-20261023/ops/enhanced-bootstrap.cjs','utf8');
 const st=candidate.indexOf('async function prepareShareToken('),en=candidate.indexOf('\nrequire.cache[requestPath].exports',st);
 const prepare=Function('return ('+candidate.slice(st,en)+')')();
 const options=await prepare('/api/share/friends/resource',{crypto:'xeapi',checkToken:'v3',cookie:{MUSIC_U:'offline-login'},neapiRetried:true},async()=>'sdk-business-token');
 await sandbox.module.exports('/api/share/friends/resource',{type:'song',msg:'offline audit',id:'29452826'},options);
 assert.equal(captured.headers['X-antiCheatToken'],'sdk-business-token');
 console.log(JSON.stringify({networkRequestsSent:0,actualUpstreamRequestPreservesSdkToken:true,wireFields:[...new URLSearchParams(captured.data).keys()]}));
})().catch(e=>{console.error(e.name);process.exitCode=1});
