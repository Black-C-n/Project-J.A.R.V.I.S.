import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { MemoryStore } from "./store.js";
import { id, text, parse, MemoryError } from "./validation.js";

export const PENDING_PLAYLIST = '18510674160';
const now = () => new Date().toISOString();
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const beginInput = z.strictObject({ request_id: id, round_id: id.optional(), new_round:z.boolean().default(false) });
export const addInput = z.strictObject({ round_id: id, track_key: id, observation_id: id, reason: text });
export const reviewInput = z.strictObject({
 review_id: id, round_id: id, track_key: id,
 evidence_type: z.enum(['TEXT_ONLY','DIRECT_AUDIO','PARTIAL_AUDIO','UNKNOWN']),
 audio_received: z.boolean(), complete: z.boolean(), version_match: z.boolean(),
 upload_ref: text.optional(), expected_version: text, received_version: text,
 melody_rhythm: text, instrumentation_timbre: text, structure: text, emotion: text,
 sound_evidence: z.array(text).max(12), aesthetic_reason: text,
 decision: z.enum(['LIKE','NOT_LIKE','UNDECIDED']),
});
export interface RoundRemote {
 membership(): Promise<string[]>;
 add(song: string): Promise<unknown>;
 remove(song: string): Promise<unknown>;
 liked(song: string): Promise<boolean>;
 like(song: string): Promise<unknown>;
 // Existing v0.2 claims and historical UNKNOWN must block independently.
 unresolved(song: string): boolean;
 confirmLike?(song:string,operationStartedAt:string):void;
 observedSongs?(start:string,end:string):string[];
}
type Row = Record<string, any>;

/** No model calls, audio acquisition, timers or background exploration. */
export class Rounds {
 constructor(readonly store: MemoryStore, readonly remote?: RoundRemote) {
  if (store.get('PRAGMA user_version')!.user_version < 2) throw new MemoryError('V03_MIGRATION_REQUIRED');
 }
 begin(input: unknown): Row {
  const v = parse(beginInput,input);
  return this.store.transaction(() => {
   if(v.round_id) return this.resume(v.round_id);
   const old = this.store.get('SELECT round_id FROM exploration_rounds WHERE request_key=?',v.request_id);
   if(old) return this.resume(old.round_id);
   const active = this.store.all("SELECT round_id FROM exploration_rounds WHERE status!='COMPLETED' ORDER BY created_at LIMIT 21");
   if(active.length && !v.new_round) return {resume_required:true,rounds:active,notice:'Select an unfinished round_id; new_round=true only for an explicitly requested independent round.'};
   if(safeActive(this.store))throw new MemoryError('EXPLORATION_ALREADY_RUNNING');
   const rid = 'round:'+randomUUID(), t=now();
   this.store.run('INSERT INTO exploration_rounds(round_id,request_key,status,created_at,deadline) VALUES(?,?,?,?,?)',rid,v.request_id,'EXPLORING',t,t);
   return this.status(rid);
  });
 }
 /** Explicit resume is local-only; status remains read-only. */
 private resume(roundId:string):Row {
  return this.status(roundId);
 }
 private endExploration(roundId:string):void {
  const t=now();
  this.store.run(`UPDATE exploration_rounds SET status='REVIEWING',
   exploration_ended_at=coalesce(exploration_ended_at,?),revision=revision+1
   WHERE round_id=? AND status='EXPLORING'`,t,roundId);
 }
 status(roundId?: string, offset=0): Row {
  if(!roundId) return {rounds:this.store.all("SELECT * FROM exploration_rounds WHERE status!='COMPLETED' ORDER BY created_at LIMIT 20 OFFSET ?",offset),next_offset:offset+20};
  const round=this.store.get('SELECT * FROM exploration_rounds WHERE round_id=?',roundId);
  if(!round) throw new MemoryError('ROUND_NOT_FOUND');
  const tracks=this.store.all(`SELECT t.*, (SELECT review_id FROM audio_reviews a WHERE a.round_id=t.round_id AND a.track_key=t.track_key ORDER BY rowid DESC LIMIT 1) review_id
   FROM round_tracks t WHERE round_id=? ORDER BY track_key LIMIT 20 OFFSET ?`,roundId,offset);
  return {round:{...round,deadline:null}, exploration_expired:false, tracks, next_offset:offset+tracks.length,
   observations:this.store.all('SELECT * FROM round_observations WHERE round_id=? ORDER BY track_key LIMIT 20 OFFSET ?',roundId,offset),
   total_tracks:this.store.get('SELECT count(*) n FROM round_tracks WHERE round_id=?',roundId)!.n,
   operations:this.store.all('SELECT * FROM round_operations WHERE round_id=? ORDER BY rowid DESC LIMIT 20',roundId),
   notice:'Foreground calls only. No fixed time limit; review or finalize ends exploration. Playback evidence is not proof of audible output.'};
 }
 register(input: unknown): Row {
  const v=parse(addInput,input), s=this.store;
  return s.transaction(()=>{
   const round=this.status(v.round_id).round;
   if(round.status==='COMPLETED')throw new MemoryError('ROUND_CLOSED');
   const observation=s.get('SELECT * FROM listening_sessions WHERE session_id=? AND track_key=?',v.observation_id,v.track_key);
   if(!observation || !['PLAYING','PAUSED','ENDED'].includes(observation.playback_status) || !observation.playback_observed_at_utc)
    throw new MemoryError('PLAYBACK_OBSERVATION_REQUIRED');
   if(observation.playback_observed_at_utc<round.created_at || observation.playback_observed_at_utc>roundEnd(round))
    throw new MemoryError('OBSERVATION_OUTSIDE_ROUND');
   if(!/^netease:\d+$/.test(v.track_key))throw new MemoryError('NETEASE_TRACK_REQUIRED');
   if(s.get("SELECT 1 FROM round_operations WHERE track_key=? AND kind='REMOVE' AND state IN ('DISPATCHED','UNKNOWN')",v.track_key))
    throw new MemoryError('REMOVAL_UNRESOLVED');
   if(!s.get('SELECT 1 FROM round_tracks WHERE round_id=? AND track_key=?',v.round_id,v.track_key)) {
    if(s.get('SELECT count(*) n FROM round_tracks WHERE round_id=?',v.round_id)!.n>=100)throw new MemoryError('ROUND_TRACK_LIMIT');
    s.run('INSERT INTO round_tracks(round_id,track_key,reason) VALUES(?,?,?)',v.round_id,v.track_key,v.reason);
   }
   s.run('INSERT OR IGNORE INTO round_observations VALUES(?,?,?)',v.round_id,v.track_key,v.observation_id);
   s.run("UPDATE round_tracks SET reason=? WHERE round_id=? AND track_key=? AND reason='Observed playback; selection reason awaiting ChatGPT'",v.reason,v.round_id,v.track_key);
   return {registered:true,round_id:v.round_id,track_key:v.track_key};
  });
 }
 async add(input: unknown): Promise<Row> {
  const v=parse(addInput,input); this.register(v);
  return {registered:true,playlist:await this.operation(v.round_id,v.track_key,'ADD')};
 }
 review(input: unknown): Row {
  const v=parse(reviewInput,input), s=this.store;
  if(v.evidence_type==='DIRECT_AUDIO' && (!v.audio_received || !v.complete || !v.upload_ref || !v.sound_evidence.length))
   throw new MemoryError('COMPLETE_AUDIO_EVIDENCE_REQUIRED');
  if(v.evidence_type==='DIRECT_AUDIO' && !v.version_match)throw new MemoryError('MATCHED_AUDIO_VERSION_REQUIRED');
  if(v.evidence_type==='PARTIAL_AUDIO' && (!v.audio_received || v.complete || !v.upload_ref || !v.sound_evidence.length))
   throw new MemoryError('PARTIAL_AUDIO_EVIDENCE_REQUIRED');
  if(['TEXT_ONLY','UNKNOWN'].includes(v.evidence_type) && (v.complete || v.audio_received))throw new MemoryError('CONTRADICTORY_AUDIO_EVIDENCE');
  return s.transaction(()=>{
   const hash=digest(v), old=s.get('SELECT * FROM audio_reviews WHERE review_id=?',v.review_id);
   if(old){if(old.input_hash!==hash)throw new MemoryError('IDEMPOTENCY_CONFLICT');return {saved:true,review_id:v.review_id,duplicate:true};}
   if(this.status(v.round_id).round.status==='COMPLETED')throw new MemoryError('ROUND_CLOSED');
   if(!s.get('SELECT 1 FROM round_tracks WHERE round_id=? AND track_key=?',v.round_id,v.track_key))
    throw new MemoryError('ROUND_TRACK_NOT_FOUND');
   if(s.get("SELECT 1 FROM round_operations WHERE round_id=? AND track_key=? AND kind IN ('LIKE','REMOVE')",v.round_id,v.track_key))
    throw new MemoryError('REVIEW_LOCKED_BY_REMOTE_OPERATION');
   if(Buffer.byteLength(JSON.stringify(v))>8192)throw new MemoryError('REVIEW_TOO_LARGE');
   s.run('INSERT INTO audio_reviews(review_id,round_id,track_key,evidence_type,complete,version_match,decision,payload,input_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',v.review_id,v.round_id,v.track_key,v.evidence_type,Number(v.complete),Number(v.version_match),v.decision,JSON.stringify(v),hash,now());
   this.endExploration(v.round_id);
   return {saved:true,review_id:v.review_id,collection_status:'NOT_EXECUTED',audio_attestation:'Reported by official ChatGPT; server does not inspect attachments.'};
  });
 }
 latest(rid:string,key:string): Row|undefined {return this.store.get('SELECT * FROM audio_reviews WHERE round_id=? AND track_key=? ORDER BY rowid DESC LIMIT 1',rid,key);}
 eligible(rid:string,key:string): string|null {
  const r=this.latest(rid,key);
  if(!r)return 'AUDIO_MISSING';
  if(r.evidence_type!=='DIRECT_AUDIO' || !r.complete || !r.version_match)return 'COMPLETE_MATCHED_AUDIO_REQUIRED';
  return null;
 }
 legacyUnknown(key:string):boolean {
  return !!this.store.get("SELECT 1 FROM music_decisions WHERE operation_state IN ('DISPATCHED','UNKNOWN') AND (track_key=? OR track_key IS NULL) AND action_type IN ('LIKE','PLAYLIST_ADD','OTHER') LIMIT 1",key);
 }
 async operation(rid:string,key:string,kind:'ADD'|'LIKE'|'REMOVE'):Promise<Row> {
  if(!this.remote)throw new MemoryError('REMOTE_UNAVAILABLE');
  const remote=this.remote,s=this.store,song=key.replace('netease:','');
  if(!s.get('SELECT 1 FROM round_tracks WHERE round_id=? AND track_key=?',rid,key))throw new MemoryError('ROUND_TRACK_NOT_FOUND');
  if(kind==='LIKE' && (this.eligible(rid,key) || this.latest(rid,key)?.decision!=='LIKE'))throw new MemoryError('LIKE_REVIEW_REQUIRED');
  const opid=digest([rid,key,kind]);
  const prior=s.get('SELECT * FROM round_operations WHERE operation_id=?',opid);
  if(prior?.state==='CONFIRMED' || prior?.state==='FAILED')return prior;
  const desired=async()=>kind==='LIKE'?remote.liked(song):(await remote.membership()).includes(song)===(kind==='ADD');
  // An uncertain request is never replayed, even when current membership is absent.
  if(prior) {
   if(prior.state==='DISPATCHED')return {...prior,reason:'IN_FLIGHT_OR_INTERRUPTED_REQUIRES_RECOVERY'};
   try {if(await desired()){
    if(kind==='LIKE')remote.confirmLike?.(song,prior.created_at);
    s.run("UPDATE round_operations SET state='CONFIRMED',detail='READ_ONLY_RECONCILED',updated_at=? WHERE operation_id=?",now(),opid);
   }}catch{/* Keep UNKNOWN. */}
   return s.get('SELECT * FROM round_operations WHERE operation_id=?',opid)!;
  }
  if(this.legacyUnknown(key) || remote.unresolved(song))return {state:'UNKNOWN',detail:'LEGACY_UNRESOLVED_NO_WRITE'};
  let already:boolean;
  try {already=await desired();}catch{return {state:'UNKNOWN',detail:'PREFLIGHT_FAILED_NO_WRITE'};}
  const claimed=s.transaction(()=>{
   if(s.get('SELECT 1 FROM round_operations WHERE operation_id=?',opid))return false;
   if(this.status(rid).round.status==='COMPLETED')throw new MemoryError('ROUND_CLOSED');
   if(s.get("SELECT 1 FROM round_operations WHERE track_key=? AND state IN ('DISPATCHED','UNKNOWN') LIMIT 1",key))return false;
   if(kind==='REMOVE') {
    if(this.eligible(rid,key))throw new MemoryError('AUDIO_REVIEW_REQUIRED');
    if(this.shared(rid,key))throw new MemoryError('OTHER_ROUND_PENDING');
   }
   s.run('INSERT INTO round_operations VALUES(?,?,?,?,?,?,?,?)',opid,rid,key,kind,already?'CONFIRMED':'DISPATCHED',already?'ALREADY_DESIRED':'CLAIMED_BEFORE_NETWORK',now(),now());
   return true;
  });
  if(!claimed)return {state:'UNKNOWN',detail:'CONCURRENT_OR_UNRESOLVED_OPERATION'};
  if(already)return s.get('SELECT * FROM round_operations WHERE operation_id=?',opid)!;
  let result:unknown;
  try {result=await (kind==='ADD'?remote.add(song):kind==='REMOVE'?remote.remove(song):remote.like(song));}catch{/* No raw transport errors retained. */}
  let confirmed=false;
  try {confirmed=await desired();}catch{/* Unknown remains durable. */}
  if(confirmed && kind==='LIKE')remote.confirmLike?.(song,s.get('SELECT created_at FROM round_operations WHERE operation_id=?',opid)!.created_at);
  const rejected=result && typeof result==='object' && 'status' in result && result.status==='FAILED';
  s.run('UPDATE round_operations SET state=?,detail=?,updated_at=? WHERE operation_id=?',confirmed?'CONFIRMED':rejected?'FAILED':'UNKNOWN',confirmed?'READBACK_CONFIRMED':rejected?'EXPLICIT_REJECTION':'READBACK_UNCONFIRMED',now(),opid);
  return s.get('SELECT * FROM round_operations WHERE operation_id=?',opid)!;
 }
 shared(rid:string,key:string):boolean {return !!this.store.get(`SELECT 1 FROM round_tracks t JOIN exploration_rounds r USING(round_id)
  WHERE t.track_key=? AND t.round_id!=? AND r.status!='COMPLETED' AND t.cleanup='PENDING' LIMIT 1`,key,rid);}
 async finalize(rid:string):Promise<Row> {
  const s=this.store, status=this.status(rid);
  if(status.round.status==='COMPLETED')return status;
  const unlinked=s.all(`SELECT session_id,track_key FROM listening_sessions l WHERE playback_status IN ('PLAYING','PAUSED','ENDED')
   AND playback_observed_at_utc>=? AND playback_observed_at_utc<=?
   AND NOT EXISTS(SELECT 1 FROM round_tracks t WHERE t.round_id=? AND t.track_key=l.track_key) LIMIT 100`,status.round.created_at,roundEnd(status.round),rid);
  if(unlinked.length)return {...status,blocked:'UNREGISTERED_PLAYBACK',observations:unlinked};
  const missing=(this.remote?.observedSongs?.(status.round.created_at,roundEnd(status.round))??[])
   .filter(song=>!s.get('SELECT 1 FROM round_tracks WHERE round_id=? AND track_key=?',rid,'netease:'+song));
  if(missing.length)return {...status,blocked:'UNREGISTERED_NIM_PLAYBACK',song_ids:missing};
  this.endExploration(rid);
  const retained:Row[]=[], tracks=s.all('SELECT * FROM round_tracks WHERE round_id=? ORDER BY track_key',rid);
  let processed=0;
  for(const t of tracks){
   if(t.cleanup!=='PENDING')continue;
   const key=t.track_key, reason=this.eligible(rid,key);
   if(reason){retained.push({track_key:key,reason});continue;}
   if(this.legacyUnknown(key) || this.remote?.unresolved(key.replace('netease:','')) || s.get("SELECT 1 FROM round_operations WHERE track_key=? AND kind!='REMOVE' AND state IN ('UNKNOWN','DISPATCHED')",key)){
    retained.push({track_key:key,reason:'UNRESOLVED_OPERATION'});continue;
   }
   const review=this.latest(rid,key)!;
   if(review.decision==='LIKE' && !s.get("SELECT 1 FROM round_operations WHERE round_id=? AND track_key=? AND kind='LIKE' AND state IN ('CONFIRMED','FAILED')",rid,key)){
    retained.push({track_key:key,reason:'COLLECTION_NOT_RESOLVED'});continue;
   }
   if(this.shared(rid,key)) {s.run("UPDATE round_tracks SET cleanup='SHARED' WHERE round_id=? AND track_key=?",rid,key);continue;}
   if(processed++>=5){retained.push({track_key:key,reason:'NEXT_FINALIZE_BATCH_REQUIRED'});continue;}
   const op=await this.operation(rid,key,'REMOVE');
   if(op.state==='CONFIRMED')s.run("UPDATE round_tracks SET cleanup='REMOVED' WHERE round_id=? AND track_key=?",rid,key);
   else retained.push({track_key:key,reason:op.detail??op.state});
  }
  s.transaction(()=>{
   if(!s.get("SELECT 1 FROM round_tracks WHERE round_id=? AND cleanup='PENDING'",rid))
    s.run("UPDATE exploration_rounds SET status='COMPLETED',completed_at=?,revision=revision+1 WHERE round_id=?",now(),rid);
  });
  return {...this.status(rid),retained};
 }
}

function safeActive(store:MemoryStore):boolean {
 return !!store.get("SELECT 1 FROM exploration_rounds WHERE status='EXPLORING' LIMIT 1");
}
function roundEnd(round:Row):string {
 return round.exploration_ended_at ?? now();
}
