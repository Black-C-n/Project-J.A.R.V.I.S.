import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { NeteaseClient } from '../netease/client.js';
import { z } from 'zod';
import { configuredMemory, type MemoryStore } from './store.js';
import { configuredEvidence } from './playbackEvidence.js';
import { Rounds, PENDING_PLAYLIST, beginInput, addInput, reviewInput, type RoundRemote } from './rounds.js';
import { Personality,personalityInput } from './personality.js';
import { Maintenance } from './maintenance.js';
import { TextArchive,textSummaryInput } from './textArchive.js';
import { id,text,MemoryError } from './validation.js';
import { memoryDiagnostic } from './reviewDiagnostics.js';

export function roundRemote(client:NeteaseClient):RoundRemote {
 return {
  membership:()=>client.getPlaylistTrackIds(PENDING_PLAYLIST),
  add:song=>client.writeReviewPlaylistOnce(song,'add'),remove:song=>client.writeReviewPlaylistOnce(song,'del'),
  liked:song=>client.isSongLiked(song),like:song=>client.likeSongVerified(song),
  unresolved:song=>!!configuredEvidence().db.prepare("SELECT 1 FROM collection_claims WHERE song_id=? AND state IN ('UNKNOWN','DISPATCHED') LIMIT 1").get(song),
  confirmLike:(song,started)=>{configuredEvidence().db.prepare("UPDATE collection_claims SET state='CONFIRMED' WHERE song_id=? AND target='like' AND state='UNKNOWN' AND created_at>=?").run(song,Date.parse(started));},
  observedSongs:(start,end)=>configuredEvidence().db.prepare(`SELECT DISTINCT json_extract(data,'$.songId') song FROM evidence_events
   WHERE json_extract(data,'$.receivedAt') BETWEEN ? AND ? AND json_extract(data,'$.kind') IN ('PLAY','PROGRESS','GOTO') LIMIT 101`)
   .all(Date.parse(start),Date.parse(end)).map(r=>String(r.song)),
 };
}
export function registerV03Tools(server:McpServer,client:NeteaseClient,getStore:()=>MemoryStore=configuredMemory,remote?:RoundRemote):void {
 const round=z.strictObject({round_id:id});
 const page=z.number().int().min(0).max(100000).default(0);
 const defs:Array<[string,z.ZodObject<any>,boolean,boolean,string,(s:MemoryStore,v:any)=>unknown]>=[
  ['jarvis_round_begin',beginInput,false,false,'Create a foreground round without a fixed time limit or recover unfinished rounds. Passing round_id resumes its existing state without collection or cleanup. Stable request_id prevents duplicate creation.',(s,v)=>new Rounds(s).begin(v)],
  ['jarvis_round_add_track',addInput,false,true,'Register actual playback observation then add to fixed pending playlist 18510674160. Never filter by lyrics. UNKNOWN is not replayable.',(s,v)=>new Rounds(s,remote??roundRemote(client)).add(v)],
  ['jarvis_round_get_status',z.strictObject({round_id:id.optional(),offset:page}),true,false,'Recover open rounds and paginated tracks. Read review details separately. No background exploration.',(s,v)=>new Rounds(s).status(v.round_id,v.offset)],
  ['jarvis_memory_record_audio_review',reviewInput,false,false,'Append immutable structured evaluation. DIRECT_AUDIO requires actual full attachment, audio_received=true, complete=true, version_match=true, upload_ref and specific sound evidence. Expired exploration is allowed. Each text field is 1-500 characters; total review <=8192 UTF-8 bytes; sound_evidence <=12 entries. Same review_id requires identical content. Read back with get_audio_review before collection; does not collect remotely.',(s,v)=>new Rounds(s).review(v)],
  ['jarvis_memory_get_audio_review',z.strictObject({review_id:id}),true,false,'Read a complete saved review with evidence and input_hash. No audio binary is stored.',(s,v)=>({review:s.get('SELECT * FROM audio_reviews WHERE review_id=?',v.review_id)??null})],
  ['jarvis_round_collect',z.strictObject({round_id:id,track_key:id}),false,true,'Execute LIKE only after saved complete matched DIRECT_AUDIO LIKE review. Never unlikes. Confirm using remote liked IDs; UNKNOWN only readback.',(s,v)=>new Rounds(s,remote??roundRemote(client)).operation(v.round_id,v.track_key,'LIKE')],
  ['jarvis_round_finalize',round,false,true,'Use when user ends the round. Validate all reviews/collection and shared rounds, remove eligible tracks only, verify by complete membership reread. Never delete playlist; retain incomplete work.',(s,v)=>new Rounds(s,remote??roundRemote(client)).finalize(v.round_id)],
  ['jarvis_round_recover_operation',z.strictObject({operation_id:text,user_approved:z.literal(true)}),false,false,'Only after user confirms an interrupted call is no longer running: mark stale DISPATCHED as UNKNOWN for read-only reconciliation. Never retries a write or claims success.',(s,v)=>{
   const op=s.get('SELECT * FROM round_operations WHERE operation_id=?',v.operation_id);
   if(!op || op.state!=='DISPATCHED' || Date.now()-Date.parse(op.created_at)<120000)throw new MemoryError('OPERATION_NOT_STALE');
   s.run("UPDATE round_operations SET state='UNKNOWN',detail='USER_CONFIRMED_INTERRUPTION',updated_at=? WHERE operation_id=? AND state='DISPATCHED'",new Date().toISOString(),v.operation_id);
   return {state:'UNKNOWN',retry_write_allowed:false};
  }],
  ['jarvis_memory_get_personality',z.strictObject({version:z.number().int().min(1).optional()}),true,false,'Read current or historical ChatGPT-authored personality, including contradictions, provenance and parent version.',(s,v)=>new Personality(s).get(v.version)],
  ['jarvis_memory_personality_inputs',z.strictObject({after:page}),true,false,'Read five unprocessed audio evaluations with hashes. Paginate from zero for each new summary. TEXT_ONLY must not become auditory evidence.',(s,v)=>new Personality(s).inputs(v.after)],
  ['jarvis_memory_update_personality',personalityInput,false,false,'Persist official ChatGPT synthesis with expected_version, evidence hashes and processed-source guard. Single-song evidence is TENTATIVE; user tastes are not JARVIS preferences.',(s,v)=>new Personality(s).update(v)],
  ['jarvis_memory_text_archive_inputs',z.strictObject({after:page}),true,false,'Incremental immutable legacy EVALUATE reasons, hashes and current text summary. These sources are TEXT_ONLY, never auditory evidence.',(s,v)=>new TextArchive(s).inputs(v.after)],
  ['jarvis_memory_record_text_summary',textSummaryInput,false,false,'Persist version-checked ChatGPT text archive with source hashes and exactly-once source processing. Does not alter originals or musical personality.',(s,v)=>new TextArchive(s).save(v)],
  ['jarvis_memory_maintenance_plan',z.strictObject({}),true,false,'Read-only consistency, stale tasks, growth and archive candidates. Returns exact plan_id; never delete or infer personality.',s=>new Maintenance(s).plan()],
  ['jarvis_memory_maintenance_execute',z.strictObject({plan_id:text,user_approved:z.literal(true)}),false,false,'Only after explicit user approval of this plan_id: verified online backup then PASSIVE checkpoint. No deletes, VACUUM or bulk edits.',(s,v)=>{
   const dir=process.env.JARVIS_MEMORY_BACKUP_DIR;if(!dir)throw new MemoryError('BACKUP_DIRECTORY_NOT_CONFIGURED');
   return new Maintenance(s).execute(v.plan_id,v.user_approved,dir);
  }],
  ['jarvis_memory_recover_task',z.strictObject({run_id:id,expected_revision:z.number().int().min(0),resolution:z.enum(['INTERRUPTED','RESUME']),reason:text,user_approved:z.literal(true)}),false,false,'Explicit user-confirmed recovery of stale RUNNING/UNKNOWN task. Append audit; never mark success or replay remote actions.',(s,v)=>new Maintenance(s).recoverTask(v.run_id,v.expected_revision,v.resolution,v.reason,v.user_approved)],
  ['jarvis_memory_playback_aggregate',z.strictObject({track_key:id.optional(),round_id:id.optional(),task_run_id:id.optional(),session_id:id.optional(),offset:page}),true,false,'Aggregate raw observations only by explicit session/task identity, preserve all source records. Missing identity is not guessed.',(s,v)=>new Maintenance(s).aggregate(v.track_key,v.round_id,v.offset,v.task_run_id,v.session_id)],
 ];
 for(const [name,schema,readOnly,world,description,execute] of defs)server.registerTool(name,{
  description,inputSchema:schema.shape,
  annotations:{readOnlyHint:readOnly,destructiveHint:name.endsWith('finalize'),openWorldHint:world,idempotentHint:true},
 },async(input:unknown)=>{
  let result;
  try{
   const parsed=schema.safeParse(input);if(!parsed.success)throw new MemoryError('INVALID_INPUT');
   const s=getStore();new Rounds(s); // Explicit migration only; old tools still work on v1.
   result={ok:true,data:await execute(s,parsed.data),error:null};
   if(name==='jarvis_memory_record_audio_review')console.info(JSON.stringify({event:'jarvis_review_saved'}));
  }catch(e){result={ok:false,data:null,error:memoryDiagnostic(e,name)};}
  return {isError:!result.ok,structuredContent:result,content:[{type:'text' as const,text:JSON.stringify(result)}]};
 });
}
