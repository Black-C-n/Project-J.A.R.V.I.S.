import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { EnhancedClient, EnhancedError, type Json } from './client.js';
import { compact, configInt, responseBytes } from './compact.js';
import { operations, type Operation } from './operations.js';
export const controls = {
 limit:z.number().int().min(1).max(20).default(configInt('ENHANCED_DEFAULT_ITEMS',5,1,10)), maxBytes:z.number().int().min(1024).max(16384).default(6000),
 page:z.string().max(1600).optional(), detail:z.boolean().default(false), textOffset:z.number().int().min(0).max(1000000).default(0), textLimit:z.number().int().min(1).max(4000).default(1000),
};
export const readSchema=z.object({action:z.string().min(1).max(60),params:z.record(z.string(),z.unknown()).default({}),...controls}).strict();
function get(o:any,path:string):any {return path.split('.').reduce((v,k)=>v?.[k],o);}
function hash(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,24);}
function plainText(value:any):string {
 if(typeof value==='string')return value;
 if(Array.isArray(value))return value.map(plainText).filter(Boolean).join('\n');
 if(!value||typeof value!=='object')return '';
 return Object.entries(value).filter(([k])=>/^(title|name|text|content|description|briefDesc|txt|introduction|blocks|creatives|resources|uiElement|mainTitle|subTitle|textElements|data|list|items|value)$/.test(k)).map(([,v])=>plainText(v)).filter(Boolean).join('\n');
}
export class Explorer {
 constructor(readonly client:EnhancedClient,private readonly secret=process.env.NETEASE_COOKIE || 'local-test-only'){}
 private encode(state:Json):string {const b=Buffer.from(JSON.stringify(state)).toString('base64url');return b+'.'+createHmac('sha256',this.secret).update(b).digest('base64url');}
 private decode(token:string):Json {
  const [b,signature]=token.split('.');const expected=createHmac('sha256',this.secret).update(b).digest('base64url');
  if(!signature||signature.length!==expected.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))throw new EnhancedError('INVALID_PAGE');
  return JSON.parse(Buffer.from(b,'base64url').toString());
 }
 async identity():Promise<string>{const d=await this.client.call('/user/account');const v=d.profile?.userId??d.account?.id;if(!v)throw new EnhancedError('LOGIN_REQUIRED');return String(v);}
 async read(group:string,raw:unknown):Promise<Json>{
  const input=readSchema.parse(raw), key=group+'.'+input.action, op=operations[key];
  if(!op)throw new EnhancedError('UNKNOWN_ACTION_USE_CATALOG');
  const p=op.schema.parse(input.params) as Json;
  const limit=Math.min(input.limit,configInt('ENHANCED_MAX_ITEMS',10,1,20));
  const budget=Math.min(input.maxBytes,configInt('ENHANCED_MAX_BYTES',6000,1024,16384));
  const binding=hash([key,p,limit,input.detail]);
  let state:Json={binding,offset:0,cursor:undefined,pageNo:1,skip:0};
  if(input.page){state=this.decode(input.page);if(state.binding!==binding)throw new EnhancedError('PAGE_QUERY_MISMATCH');}
  const query:Json={...op.map(p),limit,offset:state.offset,pageSize:limit,size:limit,pagesize:limit,pageNo:state.pageNo};
  if(state.cursor!==undefined)Object.assign(query,{cursor:state.cursor,before:state.cursor,lasttime:state.cursor,time:state.cursor});
  if((group==='account'&&input.action==='identity')||['comments.mine','comments.replies','events.mine'].includes(key))query.uid=await this.identity();
  let route=op.route;
  if(key==='comments.list' && p.kind==='event'){route='/comment/event';}
  const data=await this.client.call(route,query);
  let selected:any;
  if(key==='explore.artist_bio')selected={briefDesc:data.briefDesc,introduction:data.introduction};
  else if(key==='comments.list'&&p.kind==='event')selected=p.sort==='hot'?(data.hotComments??data.comments):data.comments;
  else if(key==='explore.lyrics')selected=p.wordByWord?get(data,'yrc.lyric'):get(data,'lrc.lyric');
  else selected=op.paths.map(path=>get(data,path)).find(v=>v!==undefined&&v!==null);
  if(key==='explore.styles'&&p.parentTagId){const find=(nodes:any[]):any=>{for(const n of nodes){if(String(n.tagId)===p.parentTagId)return n;const found=find(n.childrenTags??[]);if(found)return found;}};selected=find(selected??[])?.childrenTags;}
  if(selected===undefined) return {status:'UNAVAILABLE',reason:'UPSTREAM_SHAPE_OR_CONTENT_UNAVAILABLE',action:input.action};
  const out:Json={status:'SUCCESS',action:input.action,target:p};
  if(op.note)out.note=op.note;
  if(op.text && group!=='comments' && group!=='events'){
   const full=Array.from(plainText(selected));if(!full.length)return {status:'UNAVAILABLE',reason:'NO_TEXT_AVAILABLE',target:p};let count=Math.min(input.textLimit,full.length-input.textOffset);count=Math.max(0,count);
   out.textOffset=input.textOffset;out.text=full.slice(input.textOffset,input.textOffset+count).join('');out.nextTextOffset=input.textOffset+count<full.length?input.textOffset+count:null;
   while(responseBytes(out)>budget&&count>0){count=Math.floor(count/2);out.text=full.slice(input.textOffset,input.textOffset+count).join('');out.nextTextOffset=input.textOffset+count;}
   return out;
  }
  if(!Array.isArray(selected)){out.item=compact(selected,input.detail?input.textLimit:120);if(responseBytes(out)>budget)out.item=compact(selected,40);if(responseBytes(out)>budget)return {status:'LIMIT',reason:'USE_SMALLER_DETAIL_OR_TEXT_CHUNK',target:p};return out;}
  const items:any[]=selected;
  const skip=state.skip??0;
  const view=key==='events.detail'?items.filter(v=>String(v.id)===p.eventId):items.slice(skip,skip+limit);
  out.items=view.map(v=>compact(v,input.detail?input.textLimit:120));
  const renderComment=(v:any,n:number)=>{const r=compact(v,n);if(v&&typeof v.content==='string'){const chars=Array.from(v.content);const start=input.detail?input.textOffset:0;r.content=chars.slice(start,start+n).join('');r.contentOffset=start;r.nextContentOffset=start+n<chars.length?start+n:null;}return r;};
  if(group==='comments')out.items=view.map(v=>renderComment(v,input.detail?input.textLimit:120));
  if(key==='comments.thread')out.parentComment=renderComment(data.data?.ownerComment??data.data?.parentComment,input.detail?input.textLimit:120);
  if(key==='events.detail'&&!view.length)out.status='NOT_FOUND_IN_PAGE';
  const metadata=data.data?.page??(data.data && !Array.isArray(data.data)?data.data:data.result??data);
  const upstreamMore=metadata.hasMore??metadata.more??data.more;
  const cursor=metadata.cursor??metadata.time??metadata.lastTime??metadata.lasttime??data.lasttime??items.at(-1)?.time??items.at(-1)?.publishTime;
  const total=metadata.totalCount??metadata.total??data.total??data.result?.songCount;
  if(typeof total==='number')out.total=total;
  const next=()=>{
   const consumed=skip+out.items.length;
   if(key!=='events.detail'&&consumed<items.length)return this.encode({...state,skip:consumed});
   const more=upstreamMore===true||(upstreamMore===undefined&&op.paging==='offset'&&items.length>=limit);
   if(!more||['none','local'].includes(op.paging))return null;
   if(['time','cursor'].includes(op.paging)&&cursor===undefined)return null;
   if(cursor!==undefined&&String(cursor)===String(state.cursor))return null;
   return this.encode({binding,skip:0,offset:state.offset+items.length,pageNo:state.pageNo+1,...(cursor!==undefined?{cursor}: {})});
  };
  out.nextPage=next();
  while(responseBytes(out)>budget&&out.items.length>1){out.items.pop();out.nextPage=next();out.truncated=true;}
  if(responseBytes(out)>budget){out.items=view.slice(0,out.items.length).map((v:any)=>group==='comments'?renderComment(v,30):compact(v,30));if(out.parentComment)out.parentComment=renderComment(data.data?.ownerComment??data.data?.parentComment,30);out.truncated=true;}
  if(responseBytes(out)>budget)return {status:'LIMIT',reason:'INCREASE_MAX_BYTES',target:p,page:input.page??null};
  return out;
 }
}
