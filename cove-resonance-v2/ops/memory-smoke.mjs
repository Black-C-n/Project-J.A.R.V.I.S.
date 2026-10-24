// Read-only production smoke: no credentials, writes, playback or listener calls.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const [mode = 'verify', baselineFile] = process.argv.slice(2);
const base = process.env.MEMORY_SMOKE_BASE ?? 'http://127.0.0.1:8788';
let id = 0;
async function rpc(path, method, params) {
  const response = await fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200);
  const body = await response.json(); assert.ok(!body.error, JSON.stringify(body.error));
  return body.result;
}
const surfaces = {};
for (const path of ['/mcp', '/mcp/music']) {
  surfaces[path] = (await rpc(path, 'tools/list', {})).tools;
}
if (mode === 'baseline') {
  assert.ok(baselineFile); writeFileSync(baselineFile, JSON.stringify(surfaces, null, 2), { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ baseline: true, count: surfaces['/mcp'].length }));
} else {
  assert.equal(mode, 'verify'); assert.ok(baselineFile);
  const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'));
  for (const path of ['/mcp', '/mcp/music']) {
    const current = new Map(surfaces[path].map(tool => [tool.name, tool]));
    for (const tool of baseline[path]) assert.deepEqual(current.get(tool.name), tool, 'Existing tool changed: ' + tool.name);
    assert.equal(surfaces[path].filter(tool => tool.name.startsWith('jarvis_memory_')).length, 7);
    for (const name of ['jarvis_memory_health', 'jarvis_memory_get_context']) {
      const result = await rpc(path, 'tools/call', { name, arguments: {} });
      assert.equal(result.isError, false); assert.equal(result.structuredContent.status, 'SUCCESS');
      if (name.endsWith('get_context')) {
        const data = result.structuredContent.data;
        for (const key of ['tracks', 'sessions', 'decisions', 'tasks']) assert.equal(data[key].length, 0, 'Production history must stay empty');
        assert.equal(data.personality, null);
      } else console.log(JSON.stringify({ endpoint: path, health: result.structuredContent.data }));
    }
    const playback = await rpc(path, 'tools/call', { name: 'netease_together_now', arguments: {} });
    assert.ok(!playback.isError); assert.ok(['PLAY', 'PAUSE', 'UNKNOWN'].includes(playback.structuredContent.playStatus));
    console.log(JSON.stringify({ endpoint: path, unchanged_original_tools: baseline[path].length, total_tools: surfaces[path].length, empty_memory: true, playback_read: 'ok' }));
  }
}
