import { z } from 'zod';
import type { Json } from './client.js';
export const id = z.string().regex(/^\d{1,30}$/);
const uid = { userId: id };
const aid = { artistId: id };
const sid = { songId: id };
const pid = { playlistId: id };
const album = { albumId: id };
export type Operation = { group: string; schema: z.ZodObject<any>; route: string; map: (p: Json) => Json; paths: string[]; paging: 'offset'|'cursor'|'time'|'local'|'none'; text?: boolean; note?: string };
export const operations: Record<string, Operation> = {};
function add(group:string, name:string, shape:Record<string,z.ZodType>,route:string,paths:string, map:(p:Json)=>Json=()=>({}),paging:Operation['paging']='local',text=false,note?:string) {
 operations[group+'.'+name]={group,schema:z.object(shape).strict(),route,paths:paths.split('|'),map,paging,text,note};
}
const g='explore';
add(g,'search',{query:z.string().trim().min(1).max(120),kind:z.enum(['album','artist','playlist'])},'/search','result.albums|result.artists|result.playlists',p=>({keywords:p.query,type:{album:10,artist:100,playlist:1000}[p.kind as string]}),'offset');
add(g,'song',sid,'/song/detail','songs',p=>({ids:p.songId}));
add(g,'album',album,'/album','songs',p=>({id:p.albumId}));
add(g,'artist',aid,'/artist/detail','data.artist|data',p=>({id:p.artistId}),'none');
add(g,'artist_bio',aid,'/artist/desc','introduction|briefDesc',p=>({id:p.artistId}),'local',true);
add(g,'artist_hot',aid,'/artist/top/song','songs',p=>({id:p.artistId}));
add(g,'artist_songs',{...aid,order:z.enum(['hot','time']).default('hot')},'/artist/songs','songs',p=>({id:p.artistId,order:p.order}),'offset');
add(g,'artist_albums',aid,'/artist/album','hotAlbums',p=>({id:p.artistId}),'offset');
for(const kind of ['song','artist','playlist']) add(g,'similar_'+kind,kind==='artist'?aid:sid,'/simi/'+kind,kind==='song'?'songs':kind==='artist'?'artists':'playlists',p=>({id:p.artistId??p.songId}));
add(g,'lyrics',{...sid,wordByWord:z.boolean().default(false)},'/lyric/new','yrc.lyric|lrc.lyric',p=>({id:p.songId}),'none',true);
add(g,'wiki',sid,'/song/wiki/summary','data',p=>({id:p.songId}),'none',true);
add(g,'styles',{parentTagId:id.optional()},'/style/list','data');
add(g,'style_detail',{tagId:id},'/style/detail','data',p=>({tagId:p.tagId}),'none',true);
for(const kind of ['song','album','artist','playlist']) add(g,'style_'+kind,{tagId:id},'/style/'+kind,'data.songs|data.albums|data.artists|data.playlists|data.playlist|data.data|data.list',p=>({tagId:p.tagId}),'cursor');
add(g,'new_songs',{},'/top/song','data');
add(g,'new_albums',{},'/album/new','albums',()=>({area:'ALL'}),'offset');
add(g,'charts',{},'/toplist','list');
add(g,'chart',{playlistId:id},'/playlist/detail','playlist.tracks',p=>({id:p.playlistId}));
add(g,'recommend_history',{},'/history/recommend/songs','data.dates');
add(g,'recommend_date',{date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)},'/history/recommend/songs/detail','data.songs|data.dailySongs',p=>({date:p.date}));
add(g,'fm',{},'/personal_fm','data');
add(g,'followed_new_songs',{},'/artist/new/song','data.newWorks|data.list|data.items',()=>({}),'time');
add(g,'followed_new_mv',{},'/artist/new/mv','data.newWorks|data.list|data.items',()=>({}),'time');
add(g,'related_videos',sid,'/related/allvideo','data',p=>({id:p.songId}));
add(g,'red_count',sid,'/song/red/count','data',p=>({id:p.songId}),'none');
const c='comments';
export const targetShape={kind:z.enum(['song','album','playlist','event']),songId:id.optional(),albumId:id.optional(),playlistId:id.optional(),threadId:z.string().regex(/^A_EV_2_\d+(?:_\d+)?$/).optional()};
export function target(p:Json):Json {
 const key={song:'songId',album:'albumId',playlist:'playlistId',event:'threadId'}[p.kind as string];
 if(!key||!p[key]||['songId','albumId','playlistId','threadId'].some(k=>k!==key&&p[k]!==undefined)) throw new Error('INVALID_TARGET');
 return {type:{song:0,playlist:2,album:3,event:6}[p.kind as string],id:p.kind==='event'?p.threadId.slice(7):p[key],...(p.threadId?{threadId:p.threadId}:{})};
}
add(c,'list',{...targetShape,sort:z.enum(['hot','new']).default('hot')},'/comment/new','data.comments|comments',p=>({...target(p),sortType:p.sort==='hot'?2:3}),'cursor');
add(c,'thread',{...targetShape,commentId:id},'/comment/floor','data.comments',p=>({...target(p),parentCommentId:p.commentId}),'time',true,'Fetches parentComment and its replies directly. No scan of all comments.');
add(c,'mine',{},'/user/comment/history','data.comments|data.commentList|data.list',()=>({}),'time');
add(c,'replies',{},'/msg/comments','comments',()=>({}),'time');
const e='events';
add(e,'mine',{},'/user/event','events',()=>({}),'time');
add(e,'user',uid,'/user/event','events',p=>({uid:p.userId}),'time');
add(e,'feed',{},'/event','event|events',()=>({}),'time');
// Upstream has no direct event detail endpoint; search only this bounded page, return NOT_FOUND_IN_PAGE and continuation.
add(e,'detail',{...uid,eventId:id},'/user/event','events',p=>({uid:p.userId}),'time',true,'Bounded user-event page lookup; use returned page continuation if not found.');
const s='social';
add(s,'profile',uid,'/user/detail','profile',p=>({uid:p.userId}),'none');
add(s,'follows',uid,'/user/follows','follow',p=>({uid:p.userId}),'offset');
add(s,'followers',uid,'/user/followeds','followeds',p=>({uid:p.userId}),'offset');
add(s,'notices',{},'/msg/notices','notices',()=>({}),'time');
const a='account';
add(a,'identity',{},'/user/account','profile',()=>({}),'none');
add(a,'level',{},'/user/level','data',()=>({}),'none');
add(a,'albums',{},'/album/sublist','data',()=>({}),'offset');
add(a,'artists',{},'/artist/sublist','data',()=>({}),'offset');
add(a,'style_preference',{},'/style/preference','data');
add(a,'calendar',{startTime:z.number().int().nonnegative(),endTime:z.number().int().nonnegative()},'/calendar','data.calendarEvents|data',p=>p);
add(a,'report',{period:z.enum(['week','month','year']).default('week')},'/listen/data/report','data',p=>({type:p.period}),'none',false);
add(a,'annual',{year:z.number().int().min(2017).max(2023)},'/summary/annual','data|userdata',p=>({year:String(p.year)}),'none',true,'Upstream only documents 2017–2023; availability depends on account/platform.');
add(a,'footprint',{},'/listen/data/total','data',()=>({}),'none');
// Qualified keys keep group-specific names such as mine independent.


add('explore','topics',{},'/hot/topic','hot',()=>({}),'offset');
add('account','listening_rank',{period:z.enum(['week','month']).default('month')},'/listen/data/song/play/rank','data.songItems|data.list|data',p=>({type:p.period}));
add('account','time_machine',{},'/vip/timemachine','data.detail',()=>({}),'local',false);

add('explore','album_info',album,'/album','album',p=>({id:p.albumId}),'none');
add('explore','album_description',album,'/album','album.description',p=>({id:p.albumId}),'none',true);
add('explore','followed_releases',{},'/artist/new/song/mv/list/v2','data.newWorks|data.list|data.items',()=>({}),'time');
