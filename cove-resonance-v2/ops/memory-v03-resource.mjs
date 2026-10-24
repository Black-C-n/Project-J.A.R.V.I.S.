// Synthetic workload only, no credentials or remote clients loaded.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MemoryStore} from '../dist/src/memory/store.js';
import {Rounds} from '../dist/src/memory/rounds.js';
const dir=mkdtempSync(join(tmpdir(),'jarvis-budget-')),s=new MemoryStore(join(dir,'db'),{initialize:true});
const start=performance.now(),rss=process.memoryUsage().rss;
try {
 for(let n=0;n<100;n++){
  const r=new Rounds(s),rid=r.begin({request_id:'round:'+n,new_round:true}).round.round_id;
  for(let k=0;k<5;k++){
   const song=String(n*5+k),key='netease:'+song;
   s.upsertTrack({request_id: song,platform:'netease',external_track_id:song,title:'Synthetic',artists:[],source:'benchmark'});
   s.recordSession({request_id:song,session_id:song,track_key:key,playback_source:'mock',playback_status:'PLAYING',playback_observed_at_utc:new Date().toISOString()});
   r.register({round_id:rid,track_key:key,observation_id:song,reason:'synthetic'});
  }
  for(let k=0;k<5;k++){
   const song=String(n*5+k),key='netease:'+song;
   r.review({review_id:song,round_id:rid,track_key:key,evidence_type:'DIRECT_AUDIO',audio_received:true,complete:true,version_match:true,upload_ref:'synthetic',expected_version:'studio',received_version:'studio',melody_rhythm:'syncopation',instrumentation_timbre:'bass',structure:'verse chorus',emotion:'calm',sound_evidence:['01:00 bass enters'],aesthetic_reason:'contrast',decision:'UNDECIDED'});
  }
 }
 console.log(JSON.stringify({synthetic_rounds:100,reviews:500,elapsed_ms:Math.round(performance.now()-start),rss_bytes:process.memoryUsage().rss,rss_delta:process.memoryUsage().rss-rss,...s.health()}));
}finally{s.close();rmSync(dir,{recursive:true,force:true});}
