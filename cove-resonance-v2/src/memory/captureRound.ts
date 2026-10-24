import { configuredMemory } from './store.js';
import { Rounds,digest } from './rounds.js';

/** Capture first actual PLAY observation per song/round, before Queue coalescing.
 * Never performs network writes, selects music or upgrades an audio evaluation. */
export function captureRoundPlayback(songId:string,roomId:string,at:number,seq:number):void {
 if(!process.env.JARVIS_MEMORY_DB)return;
 try {
  const s=configuredMemory();
  if(s.health().schema_version<2)return;
  const observed=new Date(at).toISOString();
  const rounds=s.all("SELECT round_id FROM exploration_rounds WHERE status='EXPLORING' AND created_at<=? LIMIT 20",observed);
  for(const r of rounds){
   const key='netease:'+songId;
   if(s.get('SELECT 1 FROM round_tracks WHERE round_id=? AND track_key=?',r.round_id,key))continue;
   s.transaction(()=>{
    const identity='observed:'+digest([r.round_id,roomId,songId]);
    if(!s.get('SELECT 1 FROM tracks WHERE track_key=?',key))s.upsertTrack({request_id:identity,platform:'netease',external_track_id:songId,title:songId,artists:[],source:'NIM_PLAY'});
    s.recordSession({request_id:identity,session_id:identity,track_key:key,playback_source:'NIM_PLAY',playback_status:'PLAYING',playback_observed_at_utc:observed,
     evidence:{room_id:roomId,server_seq:seq,round_id:r.round_id,session_id:identity}});
    new Rounds(s).register({round_id:r.round_id,track_key:key,observation_id:identity,reason:'Observed playback; selection reason awaiting ChatGPT'});
   });
  }
 }catch{console.error('Round observation persistence failed; verify pending tracks before finalization.');}
}
