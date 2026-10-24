// Read-only SDK token probe. Never invokes NetEase music write endpoints.
const {createRequire}=require('module');
const req=createRequire('/opt/jarvis-enhanced-v4.41.1/package.json');
for(const name of ['log','info','warn','error','debug'])console[name]=()=>{};
const started=Date.now();
const timer=setTimeout(()=>{process.stdout.write(JSON.stringify({sdkProbe:'TIMEOUT',elapsedMs:Date.now()-started})+'\n');process.exit(2)},65000);
req('./module/register_checktoken_v2').getToken().then(token=>{
 clearTimeout(timer);
 process.stdout.write(JSON.stringify({sdkProbe:'COMPLETE',tokenPresent:!!token,tokenLength:token.length,is32Hex:/^[a-f0-9]{32}$/i.test(token),elapsedMs:Date.now()-started})+'\n');
 process.exit(token?0:1);
}).catch(()=>{process.stdout.write('{"sdkProbe":"FAILED"}\n');process.exit(1)});
