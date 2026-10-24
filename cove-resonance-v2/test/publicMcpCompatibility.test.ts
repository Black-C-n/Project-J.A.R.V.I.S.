import assert from "node:assert/strict";
import test from "node:test";

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  const { createHttpServer } = await import("../src/server.js");
  if (previous === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previous;

  const server = createHttpServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run("http://127.0.0.1:" + address.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function rpc(base: string, path: string, id: number, method: string) {
  const response = await fetch(base + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept": "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: method === "initialize"
        ? {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "compat-test", version: "1.0.0" },
          }
        : {},
    }),
  });
  assert.equal(response.status, 200, path + ":" + method);
  return await response.json() as {
    result?: {
      serverInfo?: { name?: string };
      tools?: Array<{ name: string }>;
      resources?: Array<{ uri: string }>;
    };
  };
}

test("legacy /mcp and scoped /mcp/music both initialize", async () => {
  await withServer(async (base) => {
    const legacy = await rpc(base, "/mcp", 1, "initialize");
    const music = await rpc(base, "/mcp/music", 2, "initialize");
    assert.equal(legacy.result?.serverInfo?.name, "cove-resonance");
    assert.equal(music.result?.serverInfo?.name, "cove-resonance-music");
  });
});

test('HTTP review validation returns diagnostic envelope before SDK or database access',async()=>{
 await withServer(async base=>{
  for(const path of ['/mcp','/mcp/music']){
   const response=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},
    body:JSON.stringify({jsonrpc:'2.0',id:100,method:'tools/call',params:{name:'jarvis_memory_record_audio_review',arguments:{}}})});
   assert.equal(response.status,200);
   const body=await response.json() as any;
   assert.equal(body.id,100);assert.equal(body.result.isError,true);
   assert.equal(body.result.structuredContent.error.code,'INVALID_INPUT');
   assert.ok(body.result.structuredContent.error.error_id);
  }
 });
});

test('MCP ingress audit distinguishes parsing, unknown tools and review validation without payload logs',async()=>{
 const original=console.info,errors=console.error,logs:string[]=[];
 console.info=(v)=>logs.push(String(v));console.error=(v)=>logs.push(String(v));
 try{await withServer(async base=>{
  const post=async(body:string,headers:Record<string,string>={})=>fetch(base+'/mcp',{method:'POST',
   headers:{'content-type':'application/json',accept:'application/json, text/event-stream',...headers},body});
  const badJson=await post('{ DO_NOT_LOG_SECRET');assert.equal(badJson.status,400);await badJson.text();
  const unknown=await post(JSON.stringify({jsonrpc:'2.0',id:'DO_NOT_LOG_SECRET',method:'tools/call',params:{name:'DO_NOT_LOG_SECRET',arguments:{}}}));
  assert.equal((await unknown.json() as any).result.isError,true);
  const invalid=await post(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'jarvis_memory_record_audio_review',arguments:{upload_ref:'DO_NOT_LOG_SECRET'}}}));
  assert.equal((await invalid.json() as any).result.structuredContent.error.code,'INVALID_INPUT');
  const parsed=logs.filter(s=>s.includes('cove_mcp_request')).map(s=>JSON.parse(s));
  assert.ok(parsed.some(x=>x.code==='INVALID_JSON'));
  assert.ok(parsed.some(x=>x.tool==='OTHER' && x.tool_hash));
  assert.ok(parsed.some(x=>x.tool==='jarvis_memory_record_audio_review'));
  assert.ok(parsed.some(x=>x.phase==='rpc_result' && x.isError===true));
  assert.ok(parsed.some(x=>x.phase==='http_finished' && x.status===400));
  assert.ok(parsed.every(x=>x.trace_id));assert.ok(!logs.join('').includes('DO_NOT_LOG_SECRET'));
 });}finally{console.info=original;console.error=errors;}
});

test("legacy and scoped endpoints both keep the Music V2 tool surface", async () => {
  const required = [
    "jarvis_round_begin", "jarvis_round_add_track", "jarvis_round_get_status", "jarvis_round_finalize",
    "jarvis_memory_record_audio_review", "jarvis_round_collect", "jarvis_memory_get_personality",
    "jarvis_memory_update_personality", "jarvis_memory_maintenance_plan", "jarvis_memory_maintenance_execute",
    "jarvis_memory_playback_evidence",
    "jarvis_memory_summary_inputs",
    "jarvis_memory_health",
    "jarvis_memory_get_context",
    "jarvis_memory_upsert_track",
    "jarvis_memory_record_session",
    "jarvis_memory_update_task",
    "jarvis_memory_prepare_action",
    "jarvis_memory_finalize_action",
    "netease_together_now",
    "netease_together_realtime_status",
    "netease_together_leave",
    "netease_together_pause",
    "netease_together_resume",
    "netease_together_goto",
    "netease_together_next",
    "netease_together_enqueue_next",
    "netease_together_send_message",
    "open_cove_bridge",
    "cove_bridge_listener_session",
    "cove_bridge_reply",
    "cove_bridge_sync",
    "cove_bridge_delivered",
    "cove_bridge_dismissed",
    "cove_bridge_release",
    "cove_bridge_wait",
    "cove_bridge_wait_ack",
  ];
  await withServer(async (base) => {
    for (const path of ["/mcp", "/mcp/music"]) {
      const body = await rpc(base, path, 3, "tools/list");
      const names = new Set((body.result?.tools ?? []).map((tool) => tool.name));
      for (const name of required) assert.equal(names.has(name), true, path + ":" + name);
    }
  });
});

test("stable widget resource URI is preserved", async () => {
  await withServer(async (base) => {
    for (const path of ["/mcp", "/mcp/music"]) {
      const body = await rpc(base, path, 4, "resources/list");
      const uris = new Set((body.result?.resources ?? []).map((resource) => resource.uri));
      assert.equal(uris.has("ui://widget/cove-bridge.html"), true, path);
    }
  });
});
