from pathlib import Path
p=Path('enhanced-work/bootstrap.cjs');s=p.read_text(encoding='utf-8-sig');s=s[:s.index("require('./server').serveNcmApi")]+'''const axios = require('axios').default;
axios.defaults.timeout = 12000;
axios.defaults.maxRedirects = 0;
// Disable upstream's implicit neapi replay even if a future route selects it.
const requestPath = require.resolve('./util/request');
const request = require(requestPath);
require.cache[requestPath].exports = (uri, data, options = {}) => request(uri, data, {...options, timeout:12000, neapiRetried:true});
async function start() {
 await require('./generateConfig')();
 const app = await require('./server').serveNcmApi({port:3001,host:'127.0.0.1',checkVersion:false});
 app.server.requestTimeout=20000;
 app.server.headersTimeout=10000;
 app.server.keepAliveTimeout=5000;
}
start();
''';p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/reader.ts');s=p.read_text(encoding='utf-8-sig').replace("default(5), maxBytes", "default(configInt('ENHANCED_DEFAULT_ITEMS',5,1,10)), maxBytes")
s=s.replace("const binding=hash([key,p,limit,input.detail]);", "const binding=hash([key,p,limit,input.detail]);")
s=s.replace("const metadata=data.data && !Array.isArray(data.data)?data.data:data;", "const metadata=data.data?.page??(data.data && !Array.isArray(data.data)?data.data:data.result??data);")
s=s.replace("metadata.lasttime??data.lasttime??items.at(-1)?.time", "metadata.lasttime??data.lasttime??items.at(-1)?.time??items.at(-1)?.publishTime")
s=s.replace("if(key==='comments.thread')out.parentComment=compact(data.data?.ownerComment??data.data?.parentComment,input.detail?input.textLimit:120);", """const renderComment=(v:any,n:number)=>{const r=compact(v,n);if(v&&typeof v.content==='string'){const chars=Array.from(v.content);const start=input.detail?input.textOffset:0;r.content=chars.slice(start,start+n).join('');r.contentOffset=start;r.nextContentOffset=start+n<chars.length?start+n:null;}return r;};
  if(group==='comments')out.items=view.map(v=>renderComment(v,input.detail?input.textLimit:120));
  if(key==='comments.thread')out.parentComment=renderComment(data.data?.ownerComment??data.data?.parentComment,input.detail?input.textLimit:120);""")
s=s.replace("out.items=out.items.map((v:any)=>compact(v,30));if(out.parentComment)out.parentComment=compact(out.parentComment,30);", "out.items=view.slice(0,out.items.length).map((v:any)=>group==='comments'?renderComment(v,30):compact(v,30));if(out.parentComment)out.parentComment=renderComment(data.data?.ownerComment??data.data?.parentComment,30);")
p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/compact.ts');s=p.read_text(encoding='utf-8-sig').replace('privacySetting actId', 'contentOffset nextContentOffset childrenTags enName privacySetting actId');p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8-sig').replace('dirname, join, resolve','dirname, join')
s=s.replace("let route='',q:Json={},before:Json={};", "let route='',q:Json={},before:Json={};")
s=s.replace("if(input.action==='playlist_order'){", "if(input.action==='playlist_order'){")
s=s.replace("route='/playlist/order/update';q={ids:JSON.stringify(p.playlistIds)};", "if(before.more===true||owned.length>=1000)throw new Error('COMPLETE_LIST_REQUIRED');\n    route='/playlist/order/update';q={ids:JSON.stringify(p.playlistIds)};")
s=s.replace("if(new Set(p.songIds).size", "if(current.length!==before.trackCount)throw new Error('COMPLETE_TRACK_LIST_REQUIRED');\n     if(new Set(p.songIds).size")
s=s.replace("else if(input.action==='subscribe'&&p.kind==='playlist')", """else if(input.action==='delete_event'){const d=await this.client.call('/user/event',{uid,limit:100});verified=d.more===false&&!d.events?.some((v:Json)=>String(v.id)===p.eventId);}
    else if(input.action==='delete_playlist'){const d=await this.client.call('/user/playlist',{uid,limit:1000});verified=d.more===false&&!d.playlist?.some((v:Json)=>String(v.id)===p.playlistId);}
    else if(input.action==='playlist_order'){const d=await this.client.call('/user/playlist',{uid,limit:1000});verified=d.more===false&&JSON.stringify(d.playlist?.filter((v:Json)=>String(v.creator?.userId)===uid).map((v:Json)=>String(v.id)))===JSON.stringify(p.playlistIds);}
    else if(input.action==='avatar'||input.action==='playlist_cover'){const imageId=response.data?.imgId??response.data?.docId;const d=input.action==='avatar'?(await this.client.call('/user/detail',{uid})).profile:(await this.client.call('/playlist/detail',{id:p.playlistId})).playlist;verified=imageId!==undefined&&String(input.action==='avatar'?d?.avatarImgId:d?.coverImgId)===String(imageId);}
    else if(input.action==='subscribe'&&p.kind!=='playlist'){const d=await this.client.call('/'+p.kind+'/detail/dynamic',{id:q.id});verified=(d.isSub??d.subscribed??d.data?.isSub??d.data?.subscribed)===p.subscribed;}
    else if(input.action==='subscribe'&&p.kind==='playlist')""")
p.write_text(s,encoding='utf-8')
