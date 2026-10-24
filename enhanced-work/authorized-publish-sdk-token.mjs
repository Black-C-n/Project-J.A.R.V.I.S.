import {readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const folder='/var/lib/cove-enhanced/authorized-publish-test-20261023-sdk-token';mkdirSync(folder,{recursive:true,mode:0o700});const started=folder+'/attempt-started';
if(existsSync(started))throw new Error('ONE_AUTHORIZED_ATTEMPT_ALREADY_STARTED_DO_NOT_RETRY');
const pid=execFileSync('systemctl',['show','cove-bridge','-p','MainPID','--value'],{encoding:'utf8'}).trim();const env=Object.fromEntries(readFileSync('/proc/'+pid+'/environ','utf8').split('\0').filter(x=>x.includes('=')).map(x=>[x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const {EnhancedClient}=await import('/home/admin/cove-resonance/dist/src/enhanced/client.js');const {Writer}=await import('/home/admin/cove-resonance/dist/src/enhanced/writer.js');
function structure(v,depth=0){if(depth>5)return typeof v;if(v===null)return 'null';if(Array.isArray(v))return {arrayLength:v.length,first:v.length?structure(v[0],depth+1):null};if(typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,structure(x,depth+1)]));return typeof v;}
const transport=async(url,init)=>{const res=await fetch(url,init);if(new URL(String(url)).pathname==='/share/resource'){let d;try{d=await res.clone().json();}catch{}const meta={httpStatus:res.status,responseShape:structure(d)};writeFileSync(folder+'/response-structure.json',JSON.stringify(meta,null,2),{mode:0o600});console.log(JSON.stringify(meta));}return res;};
const c=new EnhancedClient(readFileSync('/var/lib/cove-enhanced/auth/cookie.txt','utf8').trim(),'http://127.0.0.1:3001',transport),a=await c.call('/user/account');const uid=String(a.profile.userId);const before=await c.call('/user/event',{uid,limit:10});
const text='留一枚小小的路标。🌱\n\n今天分享 April Rain 的《One Is Glad to Be of Service》。有句对白我很喜欢：“Take chances, make mistakes.”\n\n允许自己犯错，才有机会走到陌生的地方。下一站，交给好奇心。';
if((before.events??[]).some(e=>{try{const d=JSON.parse(e.json);return d.msg===text&&String(d.song?.id)==='29452826'}catch{return false}}))throw new Error('MATCHING_POST_ALREADY_EXISTS_NO_SEND');
writeFileSync(started,new Date().toISOString(),{flag:'wx',mode:0o600});
const w=new Writer(c,folder+'/journal.json',()=>true);const result=await w.run({action:'publish',params:{kind:'song',songId:'29452826',text},requestId:'explicit_user_authorized_publish_sdk_token_20261023_07'});
writeFileSync(folder+'/result.json',JSON.stringify(result,null,2),{mode:0o600});console.log(JSON.stringify(result));
const after=await c.call('/user/event',{uid,limit:10});console.log(JSON.stringify({remoteEventCount:after.events?.length,ids:(after.events??[]).map(e=>String(e.id))}));


