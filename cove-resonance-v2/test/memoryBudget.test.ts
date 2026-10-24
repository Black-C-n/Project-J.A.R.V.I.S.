import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore } from "../src/memory/store.js";
import { registerMemoryTools } from "../src/memory/registerTools.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
function fixture(t:any){
  const dir=mkdtempSync(join(tmpdir(),"jarvis-budget-")); const s=new MemoryStore(join(dir,"m.sqlite"),{initialize:true});
  t.after(()=>{s.close();rmSync(dir,{recursive:true,force:true});});return s;
}
test("global records and bytes bounded; unresolved action takes precedence; originals survive",t=>{
  const s=fixture(t);
  for(let i=0;i<30;i++)s.upsertTrack({request_id:"t"+i,platform:"netease",external_track_id:String(i),title:"音乐".repeat(200),artists:[],source:"test"});
  s.prepareAction({operation_id:"op",idempotency_key:"op",action_type:"TEST",diagnostics:{description:"评价".repeat(2000)}});
  s.finalizeAction({request_id:"dispatch",operation_id:"op",expected_revision:0,operation_state:"DISPATCHED",remote_ack_status:"UNKNOWN",remote_verification_status:"UNKNOWN"});
  const c=s.context({limit:50,max_records:3,max_bytes:2048});
  assert.equal(c.recovery_required[0].operation_id,"op");
  assert.ok(["tracks","sessions","decisions","tasks","recovery_required"].reduce((n,k)=>n+c[k].length,0)<=3);
  assert.ok(Buffer.byteLength(JSON.stringify(c))<=2048);
  assert.equal(s.get("SELECT count(*) n FROM tracks")!.n,30);
  assert.ok(s.get("SELECT length(response_json) n FROM memory_requests WHERE request_key='prepare:op'")!.n>2000);
});
test("category paging does not skip byte-trimmed records; long-term starts empty",t=>{
  const s=fixture(t);assert.equal(s.context({category:"long_term"}).personality,null);
  for(let i=0;i<8;i++)s.upsertTrack({request_id:"t"+i,platform:"netease",external_track_id:String(i),title:"Music".repeat(90),artists:[],source:"test"});
  const seen=new Set();let offset=0;
  for(let i=0;i<10;i++){
    const c=s.context({category:"tracks",limit:5,max_bytes:2048,offset});
    if(!c.tracks.length)break;
    for(const row of c.tracks){assert.ok(!seen.has(row.track_key));seen.add(row.track_key);}
    assert.ok(c.pagination);offset=c.pagination.next_offsets.tracks;
  }
  assert.equal(seen.size,8);
});
test("large imported personality and write responses have bounded complete MCP envelopes",async t=>{
  const s=fixture(t);
  s.run("INSERT INTO personality_snapshots VALUES(?,?,?,?,?,?)","p",1,"音乐".repeat(50000),"[]",new Date().toISOString(),"ACTIVE");
  const server=new McpServer({name:"budget",version:"1"});registerMemoryTools(server,()=>s);
  const client=new Client({name:"test",version:"1"});const[a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
  try{
    for(const [name,args]of [["get_context",{category:"long_term",max_bytes:2048}],["prepare_action",{operation_id:"op",idempotency_key:"op",action_type:"TEST",diagnostics:{description:"音乐".repeat(2000)}}]] as const){
      const r=await client.callTool({name:"jarvis_memory_"+name,arguments:args});
      assert.equal(r.isError,false);assert.ok(Buffer.byteLength(JSON.stringify(r))<=32768);
    }
    assert.equal(s.get("SELECT length(summary) n FROM personality_snapshots")!.n,100000);
  }finally{await client.close();await server.close();}
});
