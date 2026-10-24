import {readFileSync} from 'node:fs';
import {EnhancedClient} from '/home/admin/cove-resonance/dist/src/enhanced/client.js';
const c=new EnhancedClient(readFileSync('/var/lib/cove-enhanced/auth/cookie.txt','utf8').trim(),'http://127.0.0.1:3001');
const identity=await c.call('/user/account');
const uid=String(identity.profile.userId);
const detail=await c.call('/user/detail',{uid});
console.log(JSON.stringify({identityMatchesAccount:String(identity.account?.id)===uid,eventCount:detail.profile?.eventCount,followed:detail.profile?.followed}));
for(const crypto of ['eapi','weapi','xeapi']){
 try{const d=await c.call('/user/event',{uid,limit:5,crypto});console.log(JSON.stringify({crypto,code:d.code,fields:Object.keys(d),count:d.events?.length,more:d.more,size:d.size,lasttime:d.lasttime}));}
 catch(e){console.log(JSON.stringify({crypto,error:e.code,message:e.upstreamMessage}));}
}
