import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlaybackEvidence, type Observation } from "../src/memory/playbackEvidence.js";
import { guardedCollection } from "../src/memory/collection.js";
import { MemoryStore } from "../src/memory/store.js";
import { importHistoricalSnapshot } from "../src/memory/history.js";
import { NeteaseClient } from "../src/netease/client.js";
import { copyEvidence } from "../src/memory/evidenceBackup.js";

function fixture(t: any) {
  const dir = mkdtempSync(join(tmpdir(),"jarvis-evidence-")); const path = join(dir,"evidence.sqlite");
  const store = new PlaybackEvidence(path,true);
  t.after(() => { if (store.db.isOpen) store.close(); rmSync(dir,{ recursive:true,force:true }); });
  return {store,path,dir};
}
const event = (seq: number, changes: Partial<Observation> = {}): Observation => ({
  roomId:"room",songId:"123",seq,receivedAt:100000+seq*10000,progressMs:(seq-1)*10000,durationMs:30000,
  kind:seq === 1 ? "PLAY" : seq === 4 ? "NATURAL_END" : "PROGRESS",verifiedNaturalEnd:seq === 4,...changes,
});
function complete(s: PlaybackEvidence) { for (let i=1;i<=4;i++) s.observe(event(i)); }
test("complete observed sequence plus verified natural end permits one durable collection", async t => {
  const {store}=fixture(t); complete(store); assert.equal(store.eligibility("123").eligible,true);
  let writes=0;
  await guardedCollection("playlist:1",["123"],async()=>++writes,()=>true,undefined,store);
  await assert.rejects(guardedCollection("playlist:1",["123"],async()=>++writes,()=>true,undefined,store),/BLOCKED/);
  assert.equal(writes,1); assert.equal(store.db.prepare("SELECT state FROM collection_claims").get()!.state,"CONFIRMED");
});
for (const [name, change, expected] of [
  ["half-song switch",{songId:"456",kind:"GOTO",progressMs:0},"INCOMPLETE"],
  ["progress jump",{progressMs:25000},"INCOMPLETE"],
  ["pause",{kind:"PAUSE"},"INCOMPLETE"],
  ["missing event",{seq:5},"UNKNOWN"],
  ["delayed event",{receivedAt:150001},"UNKNOWN"],
  ["duration changes",{durationMs:40000},"INCOMPLETE"],
] as const) test(name,t=>{
  const {store}=fixture(t); const start=store.observe(event(1)); store.observe(event(2,change));
  assert.equal(store.eligibility("123").eligible,false);
  assert.equal(store.db.prepare("SELECT status FROM evidence_sessions WHERE id=?").get(start.id)!.status,expected);
});
test("disconnect and restart invalidate active observations",t=>{
  const {store,path}=fixture(t); store.observe(event(1)); store.interrupt("DISCONNECTED");
  assert.equal(store.eligibility("123").eligible,false);
  store.observe(event(2,{kind:"PLAY",progressMs:0})); store.close();
  const reopened=new PlaybackEvidence(path); try { reopened.interrupt("RESTART");
    assert.equal(reopened.db.prepare("SELECT count(*) n FROM evidence_sessions WHERE status='PLAYING'").get()!.n,0);
  } finally {reopened.close();}
});
test("identical duplicate is idempotent; conflicting duplicate revokes eligibility",t=>{
  const {store}=fixture(t); store.observe(event(1)); store.observe(event(1,{receivedAt:110500}));
  assert.equal(store.db.prepare("SELECT count(*) n FROM evidence_events").get()!.n,1);
  for(let i=2;i<=4;i++)store.observe(event(i));
  store.observe(event(4,{progressMs:15000})); assert.equal(store.eligibility("123").eligible,false);
});
test("out of order event cannot start a new eligible session",t=>{
  const {store}=fixture(t); store.observe(event(2,{kind:"PLAY",progressMs:0}));
  assert.equal(store.observe(event(1)).status,"UNKNOWN");
});
test("missing natural end or cached ratio at 100 percent never completes",t=>{
  const {store}=fixture(t); for(let i=1;i<=3;i++)store.observe(event(i));
  assert.equal(store.observe(event(4,{kind:"PROGRESS",verifiedNaturalEnd:false})).status,"UNKNOWN");
  assert.equal(store.eligibility("123").eligible,false);
});
test("unverified end cannot complete",t=>{
  const {store}=fixture(t); for(let i=1;i<=3;i++)store.observe(event(i));
  assert.equal(store.observe(event(4,{verifiedNaturalEnd:false})).status,"UNKNOWN");
});
test("different song id and unknown claim are blocked across restart",async t=>{
  const {store,path}=fixture(t); complete(store);
  assert.equal(store.claim("playlist:1",["456"]),true);
  let writes=0;
  await assert.rejects(guardedCollection("playlist:1",["123"],async()=>{writes++;throw new Error("timeout");},()=>false,undefined,store),/timeout/);
  store.close(); const reopened=new PlaybackEvidence(path);
  try {assert.equal(reopened.claim("playlist:1",["123"]),false);assert.equal(writes,1);}finally{reopened.close();}
});
test("crash after dispatch claim never repeats write; parallel handles have one winner",t=>{
  const {store,path}=fixture(t); complete(store); const second=new PlaybackEvidence(path);
  try {assert.equal(store.claim("playlist:1",["123"]),true);assert.equal(second.claim("playlist:1",["123"]),false);}finally{second.close();}
});
test("collection needs no playback or grant while duplicate writes remain blocked",async t=>{
  const {store}=fixture(t); let writes=0;
  await guardedCollection("playlist:1",["123"],async()=>++writes,()=>true,undefined,store);
  await guardedCollection("like",["456"],async()=>++writes,()=>false,"obsolete-grant",store);
  assert.equal(writes,2);
  await assert.rejects(guardedCollection("like",["456"],async()=>++writes,()=>false,undefined,store),/PREVIOUS_WRITE/);
  assert.equal(writes,2);
  assert.equal(store.inspect("789").eligible,true);
  assert.equal(store.inspect("789").playbackCompleted,false);
});
test("song switch completes previous song even without a trusted observation sequence",t=>{
  const {store}=fixture(t);
  store.observe(event(1)); store.interrupt("CONTROL_REQUEST");
  store.songChanged("room","123","previous",30000,115000);
  assert.equal(store.eligibility("123").eligible,true);
  assert.equal(store.eligibility("123").reason,"SONG_CHANGED");
  store.songChanged("room","456","HTTP-only previous",30000,120000);
  assert.equal(store.eligibility("456").eligible,true);
  store.songChanged("room","456","HTTP-only previous",30000,120000);
  assert.equal(store.db.prepare("SELECT count(*) n FROM evidence_sessions WHERE song_id='456'").get()!.n,1);
});
test("historical ENDED records never confer eligibility and wrong database is refused",t=>{
  const {store,dir}=fixture(t); const path=join(dir,"memory.sqlite"); const memory=new MemoryStore(path,{initialize:true});
  try {importHistoricalSnapshot(memory); memory.recordSession({request_id:"old",session_id:"old",track_key:"netease:19576058",playback_source:"legacy",playback_status:"ENDED"});
    assert.equal(store.eligibility("19576058").eligible,false); assert.throws(()=>new PlaybackEvidence(path,true),/SCHEMA_MISMATCH/);
    assert.equal(memory.health().schema_version,2);
  }finally{memory.close();}
});
test("real client collection entry, legacy add and like fail closed without configured evidence",async()=>{
  const old=process.env.JARVIS_EVIDENCE_DB;delete process.env.JARVIS_EVIDENCE_DB;
  try { const client=new NeteaseClient("test");
    await assert.rejects(client.addToPlaylist("1",["123"]),/EVIDENCE_NOT_CONFIGURED/);
    await assert.rejects(client.updatePlaylistTracks("1",["123"],"add"),/EVIDENCE_NOT_CONFIGURED/);
    await assert.rejects(client.likeSong("123"),/EVIDENCE_NOT_CONFIGURED/);
  } finally {if(old!==undefined)process.env.JARVIS_EVIDENCE_DB=old;}
});
test("incremental organization is bounded, resumable and preserves unclassified source statements",t=>{
  const {store,dir}=fixture(t);const memory=new MemoryStore(join(dir,"source.sqlite"),{initialize:true});
  try {
    for(let i=0;i<60;i++)memory.prepareAction({operation_id:"op"+i,idempotency_key:"op"+i,action_type:i%2 ? "EVALUATE":"PLAY",reason:"A source statement, not inferred taste"});
    const first=store.organize(memory.db);assert.equal(first.scanned,50);assert.equal(first.extracted,25);
    const second=store.organize(memory.db);assert.equal(second.scanned,10);assert.equal(second.extracted,5);
    assert.equal(store.organize(memory.db).extracted,0);
    assert.equal(memory.get("SELECT count(*) n FROM music_decisions")!.n,60);
    const batch=store.summaryInputs(0) as any;assert.equal(batch.inputs.length,5);
    assert.equal(batch.inputs[0].input.preference,"UNKNOWN");assert.equal(batch.inputs[0].input.epistemic_type,"UNCLASSIFIED");
    assert.equal((store.summaryInputs(batch.next_cursor) as any).inputs[0].cursor,batch.next_cursor+1);
    assert.equal(store.maintenance().capacity_warning,false);
  }finally{memory.close();}
});
test("legacy unresolved intent blocks even an independently authorized collection",async t=>{
  const {store,dir}=fixture(t);const path=join(dir,"legacy.sqlite");const memory=new MemoryStore(path,{initialize:true});
  memory.prepareAction({operation_id:"legacy",idempotency_key:"legacy",action_type:"PLAYLIST_ADD",target_ref:"1"});
  memory.finalizeAction({request_id:"legacy-send",operation_id:"legacy",expected_revision:0,operation_state:"DISPATCHED",remote_ack_status:"UNKNOWN",remote_verification_status:"UNKNOWN"});
  memory.close();const old=process.env.JARVIS_MEMORY_DB;process.env.JARVIS_MEMORY_DB=path;let writes=0;
  try {await assert.rejects(guardedCollection("playlist:1",["123"],async()=>++writes,()=>true,store.issueManualGrant("playlist:1",["123"]),store),/LEGACY_UNRESOLVED/);assert.equal(writes,0);}
  finally{if(old===undefined)delete process.env.JARVIS_MEMORY_DB;else process.env.JARVIS_MEMORY_DB=old;}
});
test("online evidence backup and fresh-path restore preserve unresolved dispatch claims",async t=>{
  const {store,path,dir}=fixture(t);complete(store);assert.equal(store.claim("playlist:1",["123"]),true);
  const target=join(dir,"backup.sqlite");await copyEvidence(path,target);
  await assert.rejects(copyEvidence(path,target),/MUST_BE_NEW/);
  const restored=new PlaybackEvidence(target);try{assert.equal(restored.claim("playlist:1",["123"]),false);assert.equal(restored.eligibility("123").eligible,true);}finally{restored.close();}
});
