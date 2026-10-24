// Read-only MCP checks; never invokes account mutations or playback controls.
import assert from 'node:assert/strict';
let id=1;
async function rpc(path,method,params={}) {
  const response=await fetch('http://127.0.0.1:8788'+path,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:id++,method,params})});
  assert.equal(response.status,200);const body=await response.json();assert.ok(!body.error);return body.result;
}
for(const path of ['/mcp','/mcp/music']) {
  const list=await rpc(path,'tools/list');const names=new Set(list.tools.map(t=>t.name));
  for(const name of ['jarvis_memory_playback_evidence','jarvis_memory_summary_inputs','jarvis_memory_get_context','netease_add_to_playlist','netease_together_now'])assert.ok(names.has(name));
  const add=list.tools.find(t=>t.name==='netease_add_to_playlist');assert.ok(add.inputSchema.properties.manualGrant);
  const memory=list.tools.find(t=>t.name==='jarvis_memory_upsert_track');assert.equal(memory.inputSchema.properties.request_id.pattern,'^[A-Za-z0-9_.:@/+ -]+$');
  for(const [name,args]of [['jarvis_memory_health',{}],['jarvis_memory_get_context',{max_records:2,max_bytes:2048}],['jarvis_memory_playback_evidence',{songId:'0'}],['jarvis_memory_summary_inputs',{after:0}],['netease_together_now',{}]]) {
    const result=await rpc(path,'tools/call',{name,arguments:args});assert.ok(!result.isError, name);
    assert.ok(Buffer.byteLength(JSON.stringify(result))<32768);
    if(name==='jarvis_memory_health')assert.equal(result.structuredContent.data.schema_version,1);
    if(name==='jarvis_memory_playback_evidence')assert.equal(result.structuredContent.eligible,true);
  }
  console.log(JSON.stringify({path,tool_count:list.tools.length,read_only_checks:'PASS'}));
}
