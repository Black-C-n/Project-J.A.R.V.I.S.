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
(async()=>{await sandbox.module.exports('/api/share/friends/resource',{type:'song',msg:'offline audit',id:'29452826'},{crypto:'xeapi',checkToken:'v3',cookie:{MUSIC_U:'offline-login'},neapiRetried:true});
 const h=captured.headers;
 console.log(JSON.stringify({networkRequestsSent:0,url:captured.url,bodyFields:Object.keys(plaintext.data),resourceType:plaintext.data.type,userAgent:h['User-Agent'],xAppver:h['x-appver'],xOs:h['x-os'],xOsver:h['x-osver'],tokenHeaderPresent:!!h['X-antiCheatToken'],hasSession:!!cryptoOptions.sessionId,uidOptionPresent:!!cryptoOptions.uid,wireFields:[...new URLSearchParams(captured.data).keys()]}));
 const candidate=fs.readFileSync('/home/admin/cove-enhanced-stage-20261023/ops/enhanced-bootstrap.cjs','utf8');const st=candidate.indexOf('function normalizeShareOptions('),en=candidate.indexOf('\nrequire.cache[requestPath].exports',st);const normalize=Function('return ('+candidate.slice(st,en)+')')();
 await sandbox.module.exports('/api/share/friends/resource',{type:'song',msg:'offline audit',id:'29452826'},normalize('/api/share/friends/resource',{crypto:'xeapi',checkToken:'v3',cookie:{MUSIC_U:'offline-login'},neapiRetried:true}));
 console.log(JSON.stringify({candidateNetworkRequestsSent:0,candidateAppver:captured.headers['x-appver'],candidateOsver:captured.headers['x-osver'],candidateUserAgent:captured.headers['User-Agent']}));
})().catch(e=>{console.error(e.name);process.exitCode=1});

