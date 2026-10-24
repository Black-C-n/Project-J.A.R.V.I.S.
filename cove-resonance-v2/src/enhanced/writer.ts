import { createHash } from 'node:crypto';
import { realpathSync, statSync, existsSync, mkdirSync, readFileSync, openSync, writeSync, fsyncSync, closeSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { EnhancedClient, EnhancedError, type Json } from './client.js';
import { id, targetShape, target } from './operations.js';
import { configInt } from './compact.js';
const text=z.string().trim().min(1).max(500);
const confirm={confirmId:id};
export const writeSchemas:Record<string,z.ZodObject<any>>={
 comment:z.object({...targetShape,content:text}).strict(),
 reply:z.object({...targetShape,commentId:id,content:text}).strict(),
 comment_like:z.object({...targetShape,commentId:id,liked:z.boolean()}).strict(),
 publish:z.object({kind:z.enum(['text','song','album','playlist']),songId:id.optional(),albumId:id.optional(),playlistId:id.optional(),text:z.string().trim().min(1).max(140)}).strict(),
 event_visibility:z.object({eventId:id,privacy:z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(6)]),...confirm}).strict(),
 delete_event:z.object({eventId:id,...confirm}).strict(),
 follow:z.object({userId:id,followed:z.boolean()}).strict(),
 subscribe:z.object({kind:z.enum(['artist','album','playlist']),artistId:id.optional(),albumId:id.optional(),playlistId:id.optional(),subscribed:z.boolean()}).strict(),
 avatar:z.object({assetId:z.string().regex(/^[a-zA-Z0-9_-]{1,64}\.(png|jpg|jpeg)$/),confirmId:id}).strict(),
 playlist_cover:z.object({playlistId:id,assetId:z.string().regex(/^[a-zA-Z0-9_-]{1,64}\.(png|jpg|jpeg)$/),...confirm}).strict(),
 profile:z.object({nickname:z.string().min(1).max(30).optional(),signature:z.string().max(300).optional()}).strict(),
 playlist_name:z.object({playlistId:id,name:z.string().trim().min(1).max(40),...confirm}).strict(),
 playlist_description:z.object({playlistId:id,description:z.string().max(1000),...confirm}).strict(),
 playlist_tags:z.object({playlistId:id,tags:z.array(z.string().min(1).max(20)).max(3),...confirm}).strict(),
 delete_playlist:z.object({playlistId:id,...confirm}).strict(),
 playlist_order:z.object({playlistIds:z.array(id).min(1).max(100),confirmOrder:z.literal(true)}).strict(),
 song_order:z.object({playlistId:id,songIds:z.array(id).min(1).max(100),...confirm}).strict(),
};
export const mutationSchema=z.object({action:z.string().max(40),params:z.record(z.string(),z.unknown()).default({}),requestId:z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/)}).strict();
function digest(v:unknown){return createHash('sha256').update(JSON.stringify(v)).digest('hex');}
export class Writer {
 private tail:Promise<unknown>=Promise.resolve();
 constructor(private readonly client:EnhancedClient,private readonly file=process.env.ENHANCED_JOURNAL_PATH??'/var/lib/cove-enhanced/writes.json',private readonly enabled=()=>process.env.ENHANCED_WRITES_ENABLED==='true'){}
 private load():Json {if(!existsSync(this.file))return {claims:{}};const d=JSON.parse(readFileSync(this.file,'utf8'));if(!d.claims||typeof d.claims!=='object')throw new Error('JOURNAL_INVALID');return d;}
 private save(d:Json){mkdirSync(dirname(this.file),{recursive:true,mode:0o700});const temp=this.file+'.tmp';const fd=openSync(temp,'w',0o600);try{writeSync(fd,JSON.stringify(d));fsyncSync(fd);}finally{closeSync(fd);}renameSync(temp,this.file);if(process.platform!=='win32'){const directory=openSync(dirname(this.file),'r');try{fsyncSync(directory);}finally{closeSync(directory);}}}
 async run(raw:unknown):Promise<Json>{const task=this.tail.then(()=>this.execute(raw));this.tail=task.catch(()=>{});return task;}
 private async execute(raw:unknown):Promise<Json>{
  const input=mutationSchema.parse(raw);
  if(input.action==='status'){const d=this.load();const c=d.claims[input.requestId];return c?{requestId:input.requestId,...c.result}:{status:'NOT_FOUND'};}
  const schema=writeSchemas[input.action];if(!schema)throw new EnhancedError('UNKNOWN_WRITE_ACTION');
  const p=schema.parse(input.params) as Json;
  if(!this.enabled())return {status:'FAILED',reason:'WRITES_DISABLED',sent:false};
  let account:Json;try{account=await this.client.call('/user/account');}catch{return {status:'FAILED',reason:'LOGIN_CHECK_FAILED',sent:false};}
  const uid=String(account.profile?.userId??account.account?.id??'');if(!uid)return {status:'FAILED',reason:'LOGIN_REQUIRED',sent:false};
  const fingerprint=digest([uid,input.action,p]);
  let journal:Json;try{journal=this.load();}catch{return {status:'FAILED',reason:'JOURNAL_UNAVAILABLE',sent:false};}
  if(journal.claims[input.requestId]){const old=journal.claims[input.requestId];return old.fingerprint===fingerprint?{...old.result,deduplicated:true}:{status:'FAILED',reason:'REQUEST_ID_CONFLICT',sent:false};}
  const claims=Object.values(journal.claims) as Json[];
  const prior=claims.find(c=>c.fingerprint===fingerprint);
  if(prior)return {...prior.result,deduplicated:true};
  if(claims.length>=10000)return {status:'FAILED',reason:'JOURNAL_CAPACITY_ADMIN_REVIEW_REQUIRED',sent:false};
  const now=Date.now(),recent=claims.filter(c=>c.uid===uid&&now-c.at<86400000);
  if(recent.some(c=>now-c.at<configInt('ENHANCED_WRITE_INTERVAL_SECONDS',120,30,86400)*1000)||recent.length>=configInt('ENHANCED_WRITES_PER_DAY',20,1,100))return {status:'FAILED',reason:'RATE_LIMIT',sent:false};
  let route='',q:Json={},before:Json={};
  try {
   if(['comment','reply','comment_like'].includes(input.action)){
    q=target(p);
    if(p.commentId){before=await this.client.call('/comment/floor',{...q,parentCommentId:p.commentId,limit:1});const parent=before.data?.ownerComment??before.data?.parentComment;if(String(parent?.commentId)!==p.commentId)throw new Error('COMMENT_TARGET_NOT_CONFIRMED');}
    route=input.action==='comment_like'?'/comment/like':input.action==='reply'?'/comment/reply':'/comment/add';
    q={...q,t:input.action==='comment'?1:input.action==='reply'?2:p.liked?1:0,content:p.content,commentId:p.commentId,cid:p.commentId};
   } else if(input.action==='publish'){
    const key={song:'songId',album:'albumId',playlist:'playlistId'}[p.kind as string];
    if((key&&!p[key])||['songId','albumId','playlistId'].some(k=>k!==key&&p[k]))throw new Error('INVALID_TARGET');
    route='/share/resource';q={type:p.kind==='text'?'noresource':p.kind,id:key?p[key]:'',msg:p.text};
   } else if(['delete_event','event_visibility'].includes(input.action)){
    if(p.confirmId!==p.eventId)throw new Error('CONFIRM_ID_MISMATCH');
    before=await this.client.call('/user/event',{uid,limit:100});if(!before.events?.some((e:Json)=>String(e.id)===p.eventId&&String(e.user?.userId)===uid))throw new Error('OWN_EVENT_NOT_IN_BOUNDED_PAGE');
    route=input.action==='delete_event'?'/event/del':'/event/privacy';q={evId:p.eventId,privacy:p.privacy};
   } else if(input.action==='follow'){if(p.userId===uid)throw new Error('SELF_FOLLOW');route='/follow';q={id:p.userId,t:p.followed?1:0};}
   else if(input.action==='subscribe'){
    const key=p.kind+'Id';if(!p[key]||['artistId','albumId','playlistId'].some(k=>k!==key&&p[k]))throw new Error('INVALID_TARGET');
    route=p.kind==='playlist'?'/playlist/subscribe':'/'+p.kind+'/sub';q={id:p[key],t:p.subscribed?1:0};
   } else if(input.action==='avatar'){if(p.confirmId!==uid)throw new Error('CONFIRM_ID_MISMATCH');route='/avatar/upload';q={};
   } else if(input.action==='profile'){
    if(!Object.keys(p).length)throw new Error('EMPTY_UPDATE');before=(await this.client.call('/user/detail',{uid})).profile;
    route='/user/update';q={nickname:before.nickname,signature:before.signature,birthday:before.birthday,city:before.city,province:before.province,gender:before.gender,...p};
   } else if(input.action==='playlist_order'){
    if(new Set(p.playlistIds).size!==p.playlistIds.length)throw new Error('DUPLICATE_IDS');
    before=await this.client.call('/user/playlist',{uid,limit:1000});const owned=(before.playlist??[]).filter((v:Json)=>String(v.creator?.userId)===uid).map((v:Json)=>String(v.id));
    if(p.playlistIds.length!==owned.length||p.playlistIds.some((v:string)=>!owned.includes(v)))throw new Error('COMPLETE_OWNED_PLAYLIST_ORDER_REQUIRED');
    if(before.more===true||owned.length>=1000)throw new Error('COMPLETE_LIST_REQUIRED');
    route='/playlist/order/update';q={ids:JSON.stringify(p.playlistIds)};
   } else {
    if(p.confirmId!==p.playlistId)throw new Error('CONFIRM_ID_MISMATCH');
    if(p.playlistId==='18510674160'||(process.env.ENHANCED_PROTECTED_PLAYLIST_IDS??'').split(',').includes(p.playlistId))throw new Error('PROTECTED_PLAYLIST');
    before=(await this.client.call('/playlist/detail',{id:p.playlistId})).playlist;
    if(before?.specialType!==undefined&&before.specialType!==0)throw new Error('SYSTEM_PLAYLIST_PROTECTED');
    if(String(before?.creator?.userId)!==uid)throw new Error('OWNERSHIP_REQUIRED');
    if(input.action==='playlist_cover'){route='/playlist/cover/update';q={id:p.playlistId};}
    if(input.action==='delete_playlist'){route='/playlist/delete';q={id:p.playlistId};}
    if(input.action==='playlist_name'){route='/playlist/name/update';q={id:p.playlistId,name:p.name};}
    if(input.action==='playlist_description'){route='/playlist/desc/update';q={id:p.playlistId,desc:p.description};}
    if(input.action==='playlist_tags'){route='/playlist/tags/update';q={id:p.playlistId,tags:p.tags.join(';')};}
    if(input.action==='song_order'){
     const current=(before.trackIds??[]).map((v:Json)=>String(v.id));
     if(current.length!==before.trackCount)throw new Error('COMPLETE_TRACK_LIST_REQUIRED');
     if(new Set(p.songIds).size!==p.songIds.length||p.songIds.length!==current.length||p.songIds.some((v:string)=>!current.includes(v)))throw new Error('COMPLETE_SONG_ORDER_REQUIRED');
     route='/song/order/update';q={pid:p.playlistId,ids:JSON.stringify(p.songIds)};
    }
   }
   if(p.assetId){const root=realpathSync(process.env.ENHANCED_ASSET_DIR??'/var/lib/cove-enhanced/assets');const file=realpathSync(join(root,p.assetId));if(dirname(file)!==root||statSync(file).size>512*1024)throw new Error('INVALID_ASSET');const data=readFileSync(file);const png=data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));const jpg=data[0]===255&&data[1]===216&&data[2]===255;if(!png&&!jpg)throw new Error('INVALID_IMAGE');q.__image={data,mime:png?'image/png':'image/jpeg',name:p.assetId};}
   if(!route)throw new Error('UNSUPPORTED_ACTION');
  }catch{return {status:'FAILED',reason:'TARGET_OR_PREFLIGHT_NOT_CONFIRMED',sent:false};}
  const claim:Json={uid,at:now,fingerprint,result:{status:'UNKNOWN',requestId:input.requestId,reason:'IN_FLIGHT_OR_INTERRUPTED_DO_NOT_RETRY'}};
  journal.claims[input.requestId]=claim;
  try{this.save(journal);}catch{return {status:'FAILED',reason:'JOURNAL_SAVE_FAILED',sent:false};}
  let result:Json;
  try{
   const response=await this.client.withIdentity(uid).call(route,q);
   result={status:'UNKNOWN',requestId:input.requestId,reason:'ACKNOWLEDGED_BUT_NOT_VERIFIED_DO_NOT_RETRY'};
   const commentId=response.comment?.commentId??response.data?.comment?.commentId;
   const eventId=response.event?.id??response.data?.event?.id;
   if(commentId)result.commentId=String(commentId);if(eventId)result.eventId=String(eventId);
   let verified=false;
   try {
    if(input.action==='publish'){
     const events=(await this.client.call('/user/event',{uid,limit:10})).events??[];
     const match=events.find((v:Json)=>{let detail:Json={};try{detail=JSON.parse(v.json);}catch{}return String(v.user?.userId)===uid&&detail.msg===p.text&&(eventId?String(v.id)===String(eventId):Number(v.eventTime??v.showTime)>now-2000)&&(!q.id||String(detail[p.kind]?.id)===q.id);});
     if(match){verified=true;result.eventId=String(match.id);result.threadId=match.info?.threadId;}
    }else if(input.action==='event_visibility'){const d=await this.client.call('/user/event',{uid,limit:100});const v=d.events?.find((e:Json)=>String(e.id)===p.eventId);verified=v?.privacySetting===p.privacy;}else if(['comment','reply'].includes(input.action)&&commentId){const d=await this.client.call('/comment/floor',{...target(p),parentCommentId:commentId,limit:1});const c=d.data?.ownerComment??d.data?.parentComment;verified=String(c?.commentId)===String(commentId)&&c.content===p.content&&String(c.user?.userId)===uid&&(input.action!=='reply'||String(c.parentCommentId)===p.commentId||c.beReplied?.some((r:Json)=>String(r.beRepliedCommentId??r.commentId)===p.commentId));}
    else if(input.action==='comment_like'){const d=await this.client.call('/comment/floor',{...target(p),parentCommentId:p.commentId,limit:1});const c=d.data?.ownerComment??d.data?.parentComment;verified=String(c?.commentId)===p.commentId&&c.liked===p.liked;}
    else if(input.action==='follow'){const d=await this.client.call('/user/detail',{uid:p.userId});verified=d.profile?.followed===p.followed;}
    else if(input.action==='profile'){const d=(await this.client.call('/user/detail',{uid})).profile;verified=Object.entries(p).every(([k,v])=>d?.[k]===v);}
    else if(['playlist_name','playlist_description','playlist_tags','song_order'].includes(input.action)){const d=(await this.client.call('/playlist/detail',{id:p.playlistId})).playlist;verified=input.action==='playlist_name'?d?.name===p.name:input.action==='playlist_description'?d?.description===p.description:input.action==='playlist_tags'?JSON.stringify(d?.tags)===JSON.stringify(p.tags):JSON.stringify(d?.trackIds?.map((v:Json)=>String(v.id)))===JSON.stringify(p.songIds);}
    else if(input.action==='delete_event'){const d=await this.client.call('/user/event',{uid,limit:100});verified=d.more===false&&!d.events?.some((v:Json)=>String(v.id)===p.eventId);}
    else if(input.action==='delete_playlist'){const d=await this.client.call('/user/playlist',{uid,limit:1000});verified=d.more===false&&!d.playlist?.some((v:Json)=>String(v.id)===p.playlistId);}
    else if(input.action==='playlist_order'){const d=await this.client.call('/user/playlist',{uid,limit:1000});verified=d.more===false&&JSON.stringify(d.playlist?.filter((v:Json)=>String(v.creator?.userId)===uid).map((v:Json)=>String(v.id)))===JSON.stringify(p.playlistIds);}
    else if(input.action==='avatar'||input.action==='playlist_cover'){const imageId=response.data?.imgId??response.data?.docId;const d=input.action==='avatar'?(await this.client.call('/user/detail',{uid})).profile:(await this.client.call('/playlist/detail',{id:p.playlistId})).playlist;verified=imageId!==undefined&&String(input.action==='avatar'?d?.avatarImgId:d?.coverImgId)===String(imageId);}
    else if(input.action==='subscribe'&&p.kind!=='playlist'){const d=await this.client.call('/'+p.kind+'/detail/dynamic',{id:q.id});verified=(d.isSub??d.subscribed??d.data?.isSub??d.data?.subscribed)===p.subscribed;}
    else if(input.action==='subscribe'&&p.kind==='playlist'){const d=(await this.client.call('/playlist/detail',{id:p.playlistId})).playlist;verified=d?.subscribed===p.subscribed;}
   }catch{}
   if(verified){result.status='SUCCESS';result.reason='REMOTE_STATE_VERIFIED';}
  }catch(e){const code=e instanceof EnhancedError?e.code:'UNEXPECTED';result={status:/^UPSTREAM_(400|401|403|404|405|406|409|429|460|512)$/.test(code)?'FAILED':'UNKNOWN',requestId:input.requestId,reason:code,retryAllowed:false,...(e instanceof EnhancedError?{upstreamHttpStatus:e.upstreamHttpStatus,upstreamMessage:e.upstreamMessage,...(e.diagnosticRef?{diagnosticRef:e.diagnosticRef}:{}),...(e.verificationRef?{verificationRef:e.verificationRef,verificationRequired:true}:{})}:{})};}
  claim.result=result;
  try{this.save(journal);}catch{return {status:'UNKNOWN',requestId:input.requestId,reason:'RESULT_PERSIST_FAILED_DO_NOT_RETRY'};}
  return result;
 }
}
