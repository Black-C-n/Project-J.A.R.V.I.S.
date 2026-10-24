import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {MemoryStore} from '../src/memory/store.js';
import {SCHEMA} from '../src/memory/schema.js';
import {Rounds,type RoundRemote} from '../src/memory/rounds.js';
import {Personality} from '../src/memory/personality.js';
import {Maintenance} from '../src/memory/maintenance.js';
import {TextArchive} from '../src/memory/textArchive.js';
import {registerV03Tools} from '../src/memory/registerV03.js';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {attachReviewValidation, memoryDiagnostic} from '../src/memory/reviewDiagnostics.js';

class Remote implements RoundRemote {
 members=new Set<string>();likes=new Set<string>();calls:string[]=[];removeUnknown=false;likeMode='SUCCESS';blocked=false;
 async membership(){return [...this.members];}
 async add(song:string){this.calls.push('add:'+song);this.members.add(song);return {status:'SUCCESS'};}
 async remove(song:string){this.calls.push('remove:'+song);if(!this.removeUnknown)this.members.delete(song);return {status:'UNKNOWN'};}
 async liked(song:string){return this.likes.has(song);}
 async like(song:string){this.calls.push('like:'+song);if(this.likeMode==='SUCCESS')this.likes.add(song);return {status:this.likeMode};}
 unresolved(){return this.blocked;}
}
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'jarvis-v03-')),path=join(dir,'memory.sqlite'),s=new MemoryStore(path,{initialize:true}),remote=new Remote(),r=new Rounds(s,remote);
 const rid=r.begin({request_id:'round-start'}).round.round_id;
 const add=(song:string)=>{
  s.upsertTrack({request_id:'track:'+song,platform:'netease',external_track_id:song,title:'Song '+song,artists:[],source:'isolated'});
  const observation='obs:'+song;
  s.recordSession({request_id:observation,session_id:observation,track_key:'netease:'+song,playback_source:'mock NIM',playback_status:'PLAYING',playback_observed_at_utc:new Date().toISOString(),evidence:{session_id:'session:'+song}});
  return {round_id:rid,track_key:'netease:'+song,observation_id:observation,reason:'curiosity'};
 };
 const review=(song:string,decision='NOT_LIKE')=>({review_id:'review:'+song,round_id:rid,track_key:'netease:'+song,evidence_type:'DIRECT_AUDIO',audio_received:true,complete:true,version_match:true,
  upload_ref:'chat-attachment:'+song,expected_version:'studio',received_version:'studio',melody_rhythm:'syncopated chorus',instrumentation_timbre:'distorted bass',structure:'quiet verse loud chorus',emotion:'restrained',sound_evidence:['01:20 bass enters beneath vocal'],aesthetic_reason:'contrast works',decision});
 return {dir,path,s,r,remote,rid,add,review,close(){s.close();rmSync(dir,{recursive:true,force:true});}};
}
test('v1 migration is explicit, additive, repeatable and preserves source audits',()=>{
 const dir=mkdtempSync(join(tmpdir(),'jarvis-migrate-')),path=join(dir,'db');
 const raw=new DatabaseSync(path);raw.exec(SCHEMA);raw.close();
 const old=new MemoryStore(path);assert.throws(()=>new Rounds(old),/V03_MIGRATION_REQUIRED/);
 old.upsertTrack({request_id:'legacy',platform:'netease',external_track_id:'123',title:'Legacy',artists:[],source:'test'});
 const before=JSON.stringify(old.all('SELECT * FROM tracks'));old.close();
 const s=new MemoryStore(path,{initialize:true});s.migrate();assert.equal(JSON.stringify(s.all('SELECT * FROM tracks')),before);assert.equal(s.health().schema_version,2);assert.equal(s.check().integrity,'ok');s.close();rmSync(dir,{recursive:true,force:true});
});
test('round identity, recovery in another connection, five tracks and duplicate observations',async()=>{
 const f=fixture();try{
  assert.equal(f.r.begin({request_id:'round-start'}).round.round_id,f.rid);
  assert.equal(f.r.begin({request_id:'new-window'}).resume_required,true);
  for(let i=1;i<=5;i++){const a=f.add(String(i));await f.r.add(a);await f.r.add(a);}
  assert.equal(f.remote.calls.length,5);assert.equal(f.r.status(f.rid).total_tracks,5);
  const other=new MemoryStore(f.path);assert.equal(new Rounds(other).status(f.rid).tracks.length,5);other.close();
 }finally{f.close();}
});
test('concurrent windows acquire only one durable remote dispatch',async()=>{
 const f=fixture();const other=new MemoryStore(f.path);
 try{
  const input=f.add('1'),r2=new Rounds(other,f.remote);
  await Promise.all([f.r.add(input),r2.add(input)]);
  assert.equal(f.remote.calls.filter(x=>x==='add:1').length,1);
  f.r.review(f.review('1'));await Promise.all([f.r.finalize(f.rid),r2.finalize(f.rid)]);
  assert.equal(f.remote.calls.filter(x=>x==='remove:1').length,1);
  assert.ok(f.s.get('SELECT count(*) n FROM round_operation_audit')!.n>=4);
 }finally{other.close();f.close();}
});
test('complete review required; text and partial never upgraded; review IDs immutable',async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));
  assert.throws(()=>f.r.review({...f.review('1'),audio_received:false}),/COMPLETE_AUDIO/);
  assert.throws(()=>f.r.review({...f.review('1'),upload_ref:undefined}),/COMPLETE_AUDIO/);
  f.r.review({...f.review('1'),evidence_type:'PARTIAL_AUDIO',complete:false});
  assert.equal((await f.r.finalize(f.rid)).retained[0].reason,'COMPLETE_MATCHED_AUDIO_REQUIRED');
  assert.throws(()=>f.r.review(f.review('1')),/IDEMPOTENCY_CONFLICT/);
  f.r.review({...f.review('1'),review_id:'complete:1'});
  assert.equal((await f.r.finalize(f.rid)).round.status,'COMPLETED');
 }finally{f.close();}
});
test('selective cleanup preserves missing/wrong-version audio and unrelated tracks',async()=>{
 const f=fixture();try{
  f.remote.members.add('999');
  for(const song of ['1','2','3'])await f.r.add(f.add(song));
  f.r.review(f.review('1'));
  assert.throws(()=>f.r.review({...f.review('2'),version_match:false}),/MATCHED_AUDIO_VERSION_REQUIRED/);
  f.r.review({...f.review('2'),evidence_type:'PARTIAL_AUDIO',complete:false,version_match:false});
  const result=await f.r.finalize(f.rid);
  assert.equal(result.round.status,'REVIEWING');assert.deepEqual([...f.remote.members].sort(),['2','3','999']);
  assert.equal(result.retained.length,2);
 }finally{f.close();}
});
for(const mode of ['SUCCESS','FAILED','UNKNOWN'])test('collection independent from evaluation: '+mode,async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));f.r.review(f.review('1','LIKE'));f.remote.likeMode=mode;
  const op=await f.r.operation(f.rid,'netease:1','LIKE');assert.equal(op.state,mode==='SUCCESS'?'CONFIRMED':mode);
  assert.ok(f.r.latest(f.rid,'netease:1'));await f.r.operation(f.rid,'netease:1','LIKE');
  assert.equal(f.remote.calls.filter(x=>x==='like:1').length,1);
  assert.equal((await f.r.finalize(f.rid)).round.status,mode==='UNKNOWN'?'REVIEWING':'COMPLETED');
 }finally{f.close();}
});
test('unknown removal never retries across restart, read-only reconciliation completes',async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));f.r.review(f.review('1'));f.remote.removeUnknown=true;
  await f.r.finalize(f.rid);
  const other=new MemoryStore(f.path),r=new Rounds(other,f.remote);
  await r.finalize(f.rid);assert.equal(f.remote.calls.filter(x=>x==='remove:1').length,1);
  f.remote.members.delete('1');assert.equal((await r.finalize(f.rid)).round.status,'COMPLETED');other.close();
 }finally{f.close();}
});
test('cross-round shared tracks are retained until other pending review completes',async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));f.r.review(f.review('1'));
  const other=f.r.begin({request_id:'other',new_round:true}).round.round_id;
  f.s.recordSession({request_id:'other-obs',session_id:'other-obs',track_key:'netease:1',playback_source:'mock',playback_status:'PLAYING',playback_observed_at_utc:new Date().toISOString()});
  await f.r.add({round_id:other,track_key:'netease:1',observation_id:'other-obs',reason:'shared'});
  assert.equal((await f.r.finalize(f.rid)).round.status,'COMPLETED');assert.ok(f.remote.members.has('1'));
  f.r.review({...f.review('1'),review_id:'other-review',round_id:other});
  assert.equal((await f.r.finalize(other)).round.status,'COMPLETED');assert.ok(!f.remote.members.has('1'));
 }finally{f.close();}
});
test('SQLite write failures roll back and preserve saved reviews across retries',async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));
  const lock=new DatabaseSync(f.path);lock.exec('BEGIN IMMEDIATE');
  assert.throws(()=>f.r.review(f.review('1')),/locked/);lock.exec('ROLLBACK');lock.close();
  f.r.review(f.review('1'));
  f.s.db.exec("CREATE TRIGGER fail_operation BEFORE INSERT ON round_operations WHEN NEW.kind='REMOVE' BEGIN SELECT RAISE(ABORT,'injected write failure'); END");
  await assert.rejects(f.r.finalize(f.rid),/injected/);assert.ok(f.r.latest(f.rid,'netease:1'));assert.ok(!f.remote.calls.includes('remove:1'));
  f.s.db.exec('DROP TRIGGER fail_operation');assert.equal((await f.r.finalize(f.rid)).round.status,'COMPLETED');
 }finally{f.close();}
});
test('post-network SQLite failure leaves DISPATCHED, never resends',async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));f.r.review(f.review('1'));
  f.s.db.exec("CREATE TRIGGER fail_result BEFORE UPDATE ON round_operations BEGIN SELECT RAISE(ABORT,'injected result failure'); END");
  await assert.rejects(f.r.finalize(f.rid),/injected/);f.s.db.exec('DROP TRIGGER fail_result');
  await f.r.finalize(f.rid);assert.equal(f.remote.calls.filter(x=>x==='remove:1').length,1);assert.ok(f.r.latest(f.rid,'netease:1'));
 }finally{f.close();}
});
test('personality sources, versions, duplicate processing and conflicts',async()=>{
 const f=fixture();try{
  for(const song of ['1','2'])await f.r.add(f.add(song));
  for(const song of ['1','2'])f.r.review(f.review(song));
  const p=new Personality(f.s);assert.equal(p.get().personality,null);
  const input={request_id:'p1',expected_version:0,summary:'Evolving rhythm preference',preferences:['syncopation'],aversions:[],curiosities:[],uncertain:['distortion'],contradictions:['likes some soft and loud arrangements'],stability:'TENTATIVE',sources:[{review_id:'review:1',hash:f.r.latest(f.rid,'netease:1')!.input_hash}]};
  assert.equal(p.update(input).version,1);assert.equal(p.update(input).version,1);
  assert.throws(()=>p.update({...input,request_id:'p2'}),/VERSION_CONFLICT/);
  assert.throws(()=>p.update({...input,request_id:'p2',expected_version:1}),/SOURCE_ALREADY_PROCESSED/);
  assert.equal(p.inputs().inputs.length,1);
  p.update({...input,request_id:'p2',expected_version:1,sources:[{review_id:'review:2',hash:f.r.latest(f.rid,'netease:2')!.input_hash}]});
  assert.equal(p.get(1).personality!.status,'RETIRED');assert.equal(p.get().personality!.version,2);
 }finally{f.close();}
});
test('stale task recovery and EVALUATE compatibility preserve historical audit',()=>{
 const f=fixture();try{
  const planned=f.s.updateTask({request_id:'task0',schedule_key:'M1',scheduled_for_utc:'2026-01-01T00:00:00Z',status:'PLANNED'}).record;
  f.s.updateTask({request_id:'task1',schedule_key:'M1',scheduled_for_utc:'2026-01-01T00:00:00Z',status:'RUNNING',expected_revision:0,started_at_utc:'2026-01-01T00:00:00Z'});
  f.s.run("UPDATE task_runs SET updated_at_utc='2026-01-01T00:00:00Z'");
  const m=new Maintenance(f.s);assert.equal(m.plan().tasks.length,1);
  assert.throws(()=>m.recoverTask(planned.run_id,1,'INTERRUPTED','user confirmed',false),/APPROVAL/);
  assert.equal(m.recoverTask(planned.run_id,1,'INTERRUPTED','user confirmed',true).status,'UNKNOWN');
  f.s.prepareAction({operation_id:'eval1',idempotency_key:'eval1',action_type:'EVALUATE',reason:'lyrics only'});
  f.s.finalizeAction({request_id:'eval-end',operation_id:'eval1',expected_revision:0,operation_state:'SKIPPED',remote_ack_status:'NOT_SENT',remote_verification_status:'UNKNOWN'});
  const r=f.s.get('SELECT * FROM evaluation_semantics')!;assert.equal(r.operation_state,'SKIPPED');assert.equal(r.local_evaluation_status,'SAVED_TEXT_ONLY');assert.equal(r.remote_operation_status,'NOT_EXECUTED');
  const archive=new TextArchive(f.s),input=archive.inputs().inputs[0];
  archive.save({request_id:'archive',expected_version:0,summary:'Historical text reasoning only',sources:[{decision_id:input.decision_id,hash:input.hash}]});
  assert.equal(archive.inputs().inputs.length,0);assert.equal(f.s.get('SELECT operation_state FROM music_decisions')!.operation_state,'SKIPPED');
 }finally{f.close();}
});
test('aggregate explicit session identifiers without deleting raw observations',()=>{
 const f=fixture();try{
  f.r.register(f.add('1'));
  f.s.recordSession({request_id:'obs2',session_id:'obs2',track_key:'netease:1',playback_source:'history',evidence:{session_id:'session:1'}});
  const rows=new Maintenance(f.s).aggregate('netease:1').groups;assert.equal(rows[0].observation_count,2);
  assert.equal(f.s.get('SELECT count(*) n FROM listening_sessions')!.n,2);
 }finally{f.close();}
});
test('maintenance read-only plan, approval, verified backup and no deletion',async()=>{
 const f=fixture();try{
  const m=new Maintenance(f.s),before=f.s.db.prepare('SELECT total_changes() n').get()!.n,plan=m.plan();
  assert.equal(f.s.db.prepare('SELECT total_changes() n').get()!.n,before);
  await assert.rejects(m.execute(plan.plan_id,false,join(f.dir,'backups')),/APPROVAL/);
  assert.equal((await m.execute(plan.plan_id,true,join(f.dir,'backups'))).deleted,0);
 }finally{f.close();}
});
test('MCP schemas and actual calls work with isolated storage and fake remote',async()=>{
 const f=fixture(),server=new McpServer({name:'isolated',version:'1'}),client=new Client({name:'test',version:'1'});
 try{
  registerV03Tools(server,{} as never,()=>f.s,f.remote);
  const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
  assert.ok((await client.listTools()).tools.some(t=>t.name==='jarvis_round_finalize'));
  const res=await client.callTool({name:'jarvis_round_get_status',arguments:{round_id:f.rid}});assert.equal(res.isError,false);
  const bad=await client.callTool({name:'jarvis_memory_record_audio_review',arguments:{}});assert.equal(bad.isError,true);
 }finally{await client.close();await server.close();f.close();}
});

test('legacy deadline does not expire or transition a resumed round',async()=>{
 const f=fixture();try{
  for(const song of ['1','2','3','4','5'])await f.r.add(f.add(song));
  const deadline=new Date(Date.now()-1).toISOString();
  f.s.run('UPDATE exploration_rounds SET deadline=? WHERE round_id=?',deadline,f.rid);
  const before=JSON.stringify(f.s.all('SELECT * FROM round_tracks'));
  const observations=JSON.stringify(f.s.all('SELECT * FROM round_observations'));
  const calls=[...f.remote.calls];
  assert.equal(f.r.status(f.rid).round.status,'EXPLORING');
  const resumed=f.r.begin({request_id:'resume',round_id:f.rid});
  assert.equal(resumed.round.status,'EXPLORING');assert.equal(resumed.round.deadline,null);assert.equal(resumed.exploration_expired,false);assert.equal(resumed.round.exploration_ended_at,null);
  assert.equal(resumed.round.revision,0);
  assert.equal(f.r.begin({request_id:'resume',round_id:f.rid}).round.revision,0);
  assert.equal(f.r.begin({request_id:'round-start'}).round.revision,0);
  assert.equal(JSON.stringify(f.s.all('SELECT * FROM round_tracks')),before);
  assert.equal(JSON.stringify(f.s.all('SELECT * FROM round_observations')),observations);
  assert.deepEqual(f.remote.calls,calls);assert.equal(f.s.get('SELECT count(*) n FROM exploration_rounds')!.n,1);
  await f.r.add(f.add('6'));assert.equal(f.r.status(f.rid).total_tracks,6);
 }finally{f.close();}
});

test('review association and complete matched evidence fail before any collection',async()=>{
 const f=fixture();try{
  await f.r.add(f.add('1'));f.add('2');
  assert.throws(()=>f.r.review(f.review('2')),/ROUND_TRACK_NOT_FOUND/);
  assert.throws(()=>f.r.review({...f.review('1'),round_id:'missing'}),/ROUND_NOT_FOUND/);
  for(const patch of [{complete:false},{audio_received:false},{upload_ref:undefined},{sound_evidence:[]},{version_match:false}]){
   assert.throws(()=>f.r.review({...f.review('1','LIKE'),...patch}));
   await assert.rejects(f.r.operation(f.rid,'netease:1','LIKE'),/LIKE_REVIEW_REQUIRED/);
  }
  f.s.db.exec("CREATE TRIGGER reject_review BEFORE INSERT ON audio_reviews BEGIN SELECT RAISE(ABORT,'isolated failure'); END");
  assert.throws(()=>f.r.review(f.review('1','LIKE')),/isolated failure/);
  await assert.rejects(f.r.operation(f.rid,'netease:1','LIKE'),/LIKE_REVIEW_REQUIRED/);
  assert.equal(f.r.latest(f.rid,'netease:1'),undefined);
  assert.equal(f.r.status(f.rid).round.status,'EXPLORING');
  assert.deepEqual(f.remote.calls,['add:1']);
 }finally{f.close();}
});

for(const decision of ['LIKE','NOT_LIKE','UNDECIDED'])test('MCP full review readback and stable retry: '+decision,async()=>{
 const f=fixture(),server=new McpServer({name:'isolated',version:'1'}),client=new Client({name:'test',version:'1'});
 try{
  await f.r.add(f.add('1'));
  f.s.run('UPDATE exploration_rounds SET deadline=? WHERE round_id=?',new Date(Date.now()-1).toISOString(),f.rid);
  registerV03Tools(server,{} as never,()=>f.s,f.remote);
  const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);attachReviewValidation(a);await client.connect(b);
  const args=f.review('1',decision),name='jarvis_memory_record_audio_review';
  assert.equal((await client.callTool({name,arguments:args})).isError,false);
  const read=await client.callTool({name:'jarvis_memory_get_audio_review',arguments:{review_id:args.review_id}});
  const data=read.structuredContent as any;
  assert.deepEqual(JSON.parse(data.data.review.payload),args);
  const retry=await client.callTool({name,arguments:args});assert.equal((retry.structuredContent as any).data.duplicate,true);
  assert.equal(f.s.get('SELECT count(*) n FROM audio_reviews')!.n,1);
  assert.equal(f.r.status(f.rid).round.revision,1);
  const conflict=await client.callTool({name,arguments:{...args,emotion:'different'}});
  assert.equal((conflict.structuredContent as any).error.code,'IDEMPOTENCY_CONFLICT');
  if(decision!=='LIKE')await assert.rejects(f.r.operation(f.rid,'netease:1','LIKE'),/LIKE_REVIEW_REQUIRED/);
  assert.deepEqual(f.remote.calls,['add:1']);
 }finally{await client.close();await server.close();f.close();}
});

test('schema rejection has safe code and fields without payload; internal stack locations retained',async()=>{
 const f=fixture(),server=new McpServer({name:'isolated',version:'1'}),client=new Client({name:'test',version:'1'});
 const logs:string[]=[],original=console.error;console.error=(v)=>logs.push(String(v));
 try{
  registerV03Tools(server,{} as never,()=>f.s,f.remote);
  const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);attachReviewValidation(a);await client.connect(b);
  for(const patch of [{emotion:'x'.repeat(501)},{audio_received:'true'},{upload_ref:'token=DO_NOT_EXPOSE'},{unexpected_secret:'DO_NOT_EXPOSE'}]){
   const result=await client.callTool({name:'jarvis_memory_record_audio_review',arguments:{...f.review('1'),...patch}});
   assert.equal(result.isError,true);const error=(result.structuredContent as any).error;
   assert.equal(error.code,'INVALID_INPUT');assert.ok(error.error_id);assert.ok(error.fields.length);
   assert.ok(!JSON.stringify(result).includes('DO_NOT_EXPOSE'));
  }
  const diagnostic=memoryDiagnostic(new Error('token=DO_NOT_EXPOSE'),'isolated');
  assert.equal(diagnostic.code,'DATABASE_UNAVAILABLE');
  assert.ok(JSON.parse(logs.at(-1)!).stack.length>0);
  assert.ok(!logs.join('').includes('DO_NOT_EXPOSE'));
 }finally{console.error=original;await client.close();await server.close();f.close();}
});

