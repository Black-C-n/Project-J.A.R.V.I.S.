// Read-only production verification. No music mutation and no task creation.
import assert from 'node:assert/strict';
let id=0;
async function rpc(path,method,params={}){
 const response=await fetch('http://127.0.0.1:8788'+path,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params}),signal:AbortSignal.timeout(15000)});
 assert.equal(response.status,200);const body=await response.json();assert.ok(!body.error);return body.result;
}
for(const path of ['/mcp','/mcp/music']){
 const list=await rpc(path,'tools/list');
 for(const name of ['jarvis_round_begin','jarvis_round_finalize','jarvis_memory_record_audio_review','jarvis_memory_get_personality','jarvis_memory_maintenance_plan','cove_bridge_wait'])assert.ok(list.tools.some(t=>t.name===name));
 for(const [name,args] of [['jarvis_memory_health',{}],['jarvis_round_get_status',{}],['jarvis_memory_get_personality',{}],['jarvis_memory_maintenance_plan',{}],['jarvis_memory_text_archive_inputs',{}],['netease_together_now',{}]]){
  const result=await rpc(path,'tools/call',{name,arguments:args});assert.ok(!result.isError,name);
  if(name==='jarvis_memory_health')assert.equal(result.structuredContent.data.schema_version,2);
 }
 console.log(JSON.stringify({path,tool_count:list.tools.length,read_only_checks:'PASS'}));
}
