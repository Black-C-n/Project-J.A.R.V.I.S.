import { basename } from 'node:path';
import { MemoryStore } from './store.js';
import { backupMemory } from './admin.js';
import { digest } from './rounds.js';
import { MemoryError } from './validation.js';

export class Maintenance {
 constructor(readonly s:MemoryStore){}
 plan(){
  const s=this.s;
  const tasks=s.all("SELECT run_id,status,revision,updated_at_utc FROM task_runs WHERE status='RUNNING' AND updated_at_utc<? ORDER BY updated_at_utc LIMIT 50",new Date(Date.now()-3600000).toISOString());
  const unresolved=s.all("SELECT operation_id,kind,state FROM round_operations WHERE state IN ('UNKNOWN','DISPATCHED') ORDER BY rowid LIMIT 50");
  const actions=['BACKUP','PASSIVE_CHECKPOINT'];
  const signature={actions,tasks,unresolved,schema:s.get('PRAGMA user_version')!.user_version};
  return {...signature,plan_id:digest(signature),health:s.health(),quick_check:s.all('PRAGMA quick_check'),foreign_key_issues:s.all('PRAGMA foreign_key_check'),
   recent_growth:s.all("SELECT substr(created_at_utc,1,10) day,count(*) observations FROM listening_sessions GROUP BY day ORDER BY day DESC LIMIT 7"),
   archive_candidates:s.get("SELECT count(*) n FROM music_decisions WHERE operation_state IN ('CONFIRMED','SKIPPED','FAILED')"),
   notice:'Read-only plan. No deletion, bulk rewriting, VACUUM, TRUNCATE or automatic personality generation. Growth counts are not historical byte measurements. Listener remains running; PASSIVE may leave WAL frames.'};
 }
 async execute(planId:string,approved:boolean,directory:string){
  if(!approved)throw new MemoryError('EXPLICIT_USER_APPROVAL_REQUIRED');
  if(this.plan().plan_id!==planId)throw new MemoryError('PLAN_CHANGED');
  // Online SQLite backup includes committed WAL pages and is checked before maintenance.
  const backup=await backupMemory(this.s.path,directory);
  if(this.plan().plan_id!==planId)throw new MemoryError('PLAN_CHANGED_AFTER_BACKUP');
  const checkpoint=this.s.get('PRAGMA wal_checkpoint(PASSIVE)');
  return {backup_id:basename(backup),checkpoint,deleted:0,notice:'No source records changed. Busy/remaining WAL frames are retained.'};
 }
 recoverTask(runId:string,revision:number,resolution:'INTERRUPTED'|'RESUME',reason:string,approved:boolean){
  if(!approved)throw new MemoryError('EXPLICIT_USER_APPROVAL_REQUIRED');
  return this.s.transaction(()=>{
   const old=this.s.get('SELECT * FROM task_runs WHERE run_id=?',runId);
   if(!old || old.revision!==revision)throw new MemoryError('REVISION_CONFLICT');
   if(!['RUNNING','UNKNOWN'].includes(old.status))throw new MemoryError('TASK_NOT_RECOVERABLE');
   this.s.run('INSERT INTO task_recovery_audit VALUES(?,?,?,?,?,?,?)',digest([runId,revision]),runId,revision,old.status,resolution,reason,new Date().toISOString());
   this.s.run('UPDATE task_runs SET status=?,completed_at_utc=CASE WHEN ?=\'RESUME\' THEN NULL ELSE completed_at_utc END,revision=revision+1,updated_at_utc=? WHERE run_id=?',resolution==='RESUME'?'RUNNING':'UNKNOWN',resolution,new Date().toISOString(),runId);
   return {status:resolution==='RESUME'?'RUNNING':'UNKNOWN',revision:revision+1,notice:'No success inferred. Original diagnostics preserved; no remote action executed.'};
  });
 }
 aggregate(trackKey?:string,roundId?:string,offset=0,taskId?:string,sessionId?:string){
  const clauses:string[]=[],args:string[]=[];
  if(roundId){clauses.push('EXISTS(SELECT 1 FROM round_observations r WHERE r.observation_id=l.session_id AND r.round_id=?)');args.push(roundId);}
  if(trackKey){clauses.push('l.track_key=?');args.push(trackKey);}
  if(taskId){clauses.push("json_extract(evidence_json,'$.task_run_id')=?");args.push(taskId);}
  if(sessionId){clauses.push("coalesce(json_extract(evidence_json,'$.session_id'),session_id)=?");args.push(sessionId);}
  const where=clauses.length?'WHERE '+clauses.join(' AND '):'';
  return {groups:this.s.all(`SELECT l.track_key,coalesce(json_extract(evidence_json,'$.session_id'),session_id) session_group,
   json_extract(evidence_json,'$.task_run_id') task_run_id,count(*) observation_count,min(playback_observed_at_utc) first_observed,
   max(playback_observed_at_utc) last_observed,max(observed_play_count) max_observed_play_count,
   group_concat(DISTINCT playback_status) observed_statuses
   FROM listening_sessions l ${where} GROUP BY l.track_key,session_group,task_run_id ORDER BY last_observed DESC LIMIT 20 OFFSET ?`,...args,offset),next_offset:offset+20,
   notice:'Only explicit session_id/task_run_id evidence groups observations; missing identity stays separate. Counts are not summed playback durations or listening credit. Raw observations retained.'};
 }
}
