import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { MemoryStore } from "../src/memory/store.js";
import { backupMemory, restoreMemory } from "../src/memory/admin.js";
import { importHistoricalSnapshot } from "../src/memory/history.js";
import { sanitizeJson } from "../src/memory/validation.js";
import { memoryFailure, registerMemoryTools } from "../src/memory/registerTools.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

function fixture(t: any) {
  const directory = mkdtempSync(join(tmpdir(), "jarvis-test-"));
  const path = join(directory, "memory.sqlite");
  const store = new MemoryStore(path, { initialize: true });
  t.after(() => { if (store.db.isOpen) store.close(); rmSync(directory, { recursive: true, force: true }); });
  return { directory, path, store };
}
const track = { request_id: "track-1", platform: "netease", external_track_id: "19576058", title: "There She Goes", artists: ["The La’s"], source: "test" };
const action = { operation_id: "op-1", idempotency_key: "intent-1", action_type: "PLAYLIST_ADD", track_key: "netease:19576058" };
const plan = { request_id: "plan", schedule_key: "test-schedule", scheduled_for_utc: "2026-10-20T22:40:00+08:00", status: "PLANNED" };
function dispatch(store: MemoryStore) {
  return store.finalizeAction({ request_id: "dispatch", operation_id: "op-1", expected_revision: 0,
    operation_state: "DISPATCHED", remote_ack_status: "UNKNOWN", remote_verification_status: "UNKNOWN" });
}

test("memory initialization, five domain tables, indexes, repeat migration and durability", t => {
  const { store, path } = fixture(t);
  store.migrate(); store.migrate();
  assert.equal(store.all("SELECT name FROM sqlite_master WHERE type='table'").length, 17);
  assert.equal(store.health().journal_mode, "wal");
  assert.equal(store.health().foreign_keys, true);
  assert.equal(store.health().synchronous, 2);
  assert.equal(store.check().integrity, "ok");
  store.upsertTrack(track);
  store.close();
  const reopened = new MemoryStore(path);
  try { assert.equal(reopened.context({}).tracks.length, 1); } finally { reopened.close(); }
});
test("tracks deduplicate, discovery remains null, UTC normalization and conflict handling", t => {
  const { store } = fixture(t);
  const first = store.upsertTrack(track);
  assert.equal(first.record.first_seen_at_utc, null);
  assert.equal(store.upsertTrack(track).duplicate, true);
  assert.throws(() => store.upsertTrack({ ...track, title: "changed" }), /IDEMPOTENCY_CONFLICT/);
  store.upsertTrack({ ...track, request_id: "track-2", first_seen_at_utc: "2026-10-20T22:00:00+08:00" });
  const rows = store.context({}).tracks;
  assert.equal(rows.length, 1); assert.equal(rows[0].first_seen_at_utc, "2026-10-20T14:00:00.000Z");
  assert.equal(rows[0].imported_at_utc, first.record.imported_at_utc);
});
test("prepare same key returns original intent; operation identity is unique", t => {
  const { store } = fixture(t); store.upsertTrack(track);
  const first = store.prepareAction(action);
  const repeated = store.prepareAction({ ...action, operation_id: "different" });
  assert.equal(repeated.record.operation_id, first.record.operation_id);
  assert.equal(repeated.duplicate, true);
  assert.throws(() => store.prepareAction({ ...action, idempotency_key: "new" }));
  assert.equal(store.context({}).personality, null);
});
test("timeout remains UNKNOWN, retry never grants dispatch, recovery requires evidence", t => {
  const { store } = fixture(t); store.upsertTrack(track); store.prepareAction(action);
  assert.equal(dispatch(store).dispatch_permitted, true);
  assert.equal(dispatch(store).dispatch_permitted, false);
  store.finalizeAction({ request_id: "timeout", operation_id: "op-1", expected_revision: 1,
    operation_state: "UNKNOWN", remote_ack_status: "UNKNOWN", remote_verification_status: "UNKNOWN",
    diagnostics: { errorType: "TIMEOUT" } });
  assert.equal(store.context({}).recovery_required.length, 1);
  assert.throws(() => store.finalizeAction({ request_id: "replay", operation_id: "op-1", expected_revision: 2,
    operation_state: "DISPATCHED", remote_ack_status: "UNKNOWN", remote_verification_status: "UNKNOWN" }), /INVALID_TRANSITION/);
  const verified = store.finalizeAction({ request_id: "verify", operation_id: "op-1", expected_revision: 2,
    operation_state: "CONFIRMED", remote_ack_status: "UNKNOWN", remote_verification_status: "PRESENT",
    diagnostics: { writeOutcome: "UNKNOWN", verificationAttempts: 1, alreadyExists: null, reason: "CONFIRMED_PRESENT" } });
  assert.equal(verified.record.remote_ack_status, "UNKNOWN");
  assert.equal(store.context({}).recovery_required.length, 0);
  assert.equal(store.all("SELECT * FROM memory_requests WHERE request_key LIKE 'action:%'").length, 3);
});
test("external mock succeeded but process exited before local finalization: reopen never replays", t => {
  const { store, path } = fixture(t); store.upsertTrack(track); store.prepareAction(action);
  let writes = 0; if (dispatch(store).dispatch_permitted) writes++;
  store.close();
  const reopened = new MemoryStore(path);
  try {
    assert.equal(reopened.prepareAction(action).duplicate, true);
    if (dispatch(reopened).dispatch_permitted) writes++;
    assert.equal(writes, 1);
    assert.equal(reopened.context({}).recovery_required[0].operation_state, "DISPATCHED");
    reopened.finalizeAction({ request_id: "recovery", operation_id: "op-1", expected_revision: 1,
      operation_state: "CONFIRMED", remote_ack_status: "UNKNOWN", remote_verification_status: "PRESENT",
      diagnostics: { verification: "mock read", attribution: "UNKNOWN" } });
  } finally { reopened.close(); }
});
test("task identity canonicalizes timezone, deduplicates trigger and records actual start", t => {
  const { store } = fixture(t);
  const first = store.updateTask(plan);
  const repeated = store.updateTask({ ...plan, request_id: "trigger-again", scheduled_for_utc: "2026-10-20T14:40:00Z" });
  assert.equal(first.record.run_id, repeated.record.run_id);
  const running = store.updateTask({ ...plan, request_id: "start", status: "RUNNING", expected_revision: 0, started_at_utc: "2026-10-20T14:40:52.596Z" });
  assert.equal(running.record.attempt_count, 1);
  assert.equal(store.updateTask(plan).duplicate, true);
  assert.throws(() => store.updateTask({ ...plan, request_id: "stale", status: "RUNNING", expected_revision: 0 }), /REVISION_CONFLICT/);
});
test("session observations preserve unknown duration and level; stable retry does not duplicate", t => {
  const { store } = fixture(t); store.upsertTrack(track);
  const input = { request_id: "session", session_id: "session", track_key: "netease:19576058", playback_source: "test", history_status: "PRESENT", observed_play_count: 1 };
  const result = store.recordSession(input);
  assert.equal(result.record.started_at_utc, null); assert.equal(result.record.level_credit_status, "UNKNOWN");
  assert.equal(store.recordSession(input).duplicate, true);
  assert.throws(() => store.recordSession({ ...input, request_id: "different" }), /SESSION_EXISTS/);
});
test("invalid fields, time values, foreign keys and transaction rollback", t => {
  const { store } = fixture(t);
  assert.throws(() => store.upsertTrack({}), /INVALID_INPUT/);
  assert.throws(() => store.upsertTrack({ ...track, first_seen_at_utc: "2026-10-20" }), /INVALID_INPUT/);
  assert.throws(() => store.upsertTrack({ ...track, unexpected: 1 }), /INVALID_INPUT/);
  assert.throws(() => store.prepareAction(action));
  assert.throws(() => store.transaction(() => { store.upsertTrack(track); store.prepareAction({ ...action, task_run_id: "missing" }); }));
  assert.equal(store.context({}).tracks.length, 0);
  assert.equal(store.all("SELECT * FROM memory_requests").length, 0);
});
test("diagnostic sanitization, depth/size limits, SQL data binding, no credential text", t => {
  const { store } = fixture(t);
  const sanitized = sanitizeJson({ cookie: "sensitive", nested: { access_token: "sensitive", message: "Bearer sensitive", writeOutcome: "ACKNOWLEDGED" } });
  assert.ok(!JSON.stringify(sanitized).includes("sensitive"));
  assert.throws(() => sanitizeJson({ data: "x".repeat(17000) }), /TOO_LARGE/);
  assert.throws(() => store.upsertTrack({ ...track, title: "MUSIC_U=sensitive" }), /INVALID_INPUT/);
  store.upsertTrack({ ...track, title: "'); DROP TABLE tracks;--" });
  assert.equal(store.context({}).tracks.length, 1);
});
test("concurrent separate processes compete for one local dispatch claim", async t => {
  const { store, path } = fixture(t); store.upsertTrack(track); store.prepareAction(action);
  const moduleUrl = new URL("../src/memory/store.ts", import.meta.url).href;
  const program = `import { MemoryStore } from ${JSON.stringify(moduleUrl)}; const s=new MemoryStore(process.argv[1]); try { const r=s.finalizeAction({request_id:'claim-'+process.pid,operation_id:'op-1',expected_revision:0,operation_state:'DISPATCHED',remote_ack_status:'UNKNOWN',remote_verification_status:'UNKNOWN'}); console.log(r.dispatch_permitted?'won':'lost'); } catch(e) { if(!['REVISION_CONFLICT'].includes(e.message)) process.exitCode=1; console.log('lost'); } finally {s.close();}`;
  const outputs = await Promise.all(Array.from({ length: 4 }, () => new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", program, path]);
    let output = "", errors = "";
    child.stdout.on("data", chunk => output += chunk); child.stderr.on("data", chunk => errors += chunk);
    child.on("error", reject); child.on("close", code => code === 0 ? resolve(output) : reject(new Error(errors)));
  })));
  assert.equal(outputs.filter(s => s.trim() === "won").length, 1);
  assert.equal(store.context({}).decisions[0].revision, 1);
});
test("lock contention fails clearly without writing and succeeds after lock releases", t => {
  const { store, path } = fixture(t);
  const other = new MemoryStore(path);
  try {
    store.db.exec("BEGIN IMMEDIATE");
    try { assert.throws(() => other.upsertTrack(track), error => memoryFailure(error) === "DATABASE_BUSY"); }
    finally { store.db.exec("ROLLBACK"); }
    assert.equal(other.upsertTrack(track).duplicate, false);
  } finally { other.close(); }
});
test("online WAL backup, fresh-target restore, integrity and capacity limits", async t => {
  const { store, path, directory } = fixture(t); store.upsertTrack(track);
  const backupDir = join(directory, "backups");
  const saved = await backupMemory(path, backupDir, { count: 1, bytes: 10000000 });
  await assert.rejects(backupMemory(path, backupDir, { count: 1, bytes: 10000000 }), /CAPACITY/);
  const target = join(directory, "restored.sqlite");
  await restoreMemory(saved, target);
  const restored = new MemoryStore(target);
  try { assert.equal(restored.check().integrity, "ok"); assert.equal(restored.context({}).tracks.length, 1); }
  finally { restored.close(); }
  await assert.rejects(restoreMemory(saved, target), /MUST_BE_NEW/);
  await assert.rejects(restoreMemory(saved, path), /MUST_BE_NEW/);
});
test("historical snapshot imports atomically and idempotently with no invented personality", t => {
  const { store } = fixture(t);
  importHistoricalSnapshot(store); importHistoricalSnapshot(store);
  const context = store.context({ limit: 10 });
  assert.equal(context.tracks.length, 5); assert.equal(context.sessions.length, 1);
  assert.equal(context.tasks.length, 1); assert.equal(context.decisions.length, 1);
  assert.equal(context.personality, null);
  assert.ok(context.tracks.every((r: any) => r.first_seen_at_utc === null));
  assert.equal(context.sessions[0].history_verified_at_utc, null);
  assert.equal(context.sessions[0].level_credit_status, "UNKNOWN");
  assert.equal(context.tasks[0].started_at_utc, "2026-10-20T14:40:52.596Z");
  // Budgeted context may omit long JSON; verify original archival facts directly.
  const evidence = JSON.parse(store.get("SELECT diagnostics_json FROM music_decisions WHERE decision_id=?",context.decisions[0].decision_id)!.diagnostics_json);
  assert.equal(evidence.alreadyExists, false); assert.equal(evidence.verificationAttempts, 1);
});
test("future schema is refused, missing/read-only/unwritable database errors are explicit", t => {
  const { store, path, directory } = fixture(t);
  assert.throws(() => new MemoryStore(join(directory, "missing.sqlite")), /NOT_INITIALIZED/);
  assert.throws(() => new MemoryStore(join(directory, "missing-parent", "new.sqlite"), { initialize: true }));
  const readonly = new MemoryStore(path, { readOnly: true });
  try { assert.throws(() => readonly.upsertTrack(track)); } finally { readonly.close(); }
  const folder = join(directory, "folder"); mkdirSync(folder);
  assert.throws(() => new MemoryStore(folder, { initialize: true }));
  store.close();
  const raw = new DatabaseSync(path); raw.exec("PRAGMA user_version=99"); raw.close();
  assert.throws(() => new MemoryStore(path, { initialize: true }), /SCHEMA_TOO_NEW/);
});
test("MCP registration and all seven tools via protocol with isolated store", async t => {
  const { store } = fixture(t);
  const server = new McpServer({ name: "memory-test", version: "1" }); registerMemoryTools(server, () => store);
  const client = new Client({ name: "memory-client", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(a); await client.connect(b);
  try {
    assert.equal((await client.listTools()).tools.length, 7);
    async function call(name: string, input: any) {
      const result = await client.callTool({ name: "jarvis_memory_" + name, arguments: input });
      assert.equal(result.isError, false, JSON.stringify(result)); return result.structuredContent as any;
    }
    assert.equal((await call("health", {})).status, "SUCCESS");
    await call("upsert_track", track); await call("prepare_action", action);
    await call("finalize_action", { request_id: "mcp-skip", operation_id: "op-1", expected_revision: 0,
      operation_state: "SKIPPED", remote_ack_status: "NOT_SENT", remote_verification_status: "UNKNOWN" });
    await call("record_session", { request_id: "mcp-session", session_id: "mcp-session", track_key: "netease:19576058", playback_source: "mock" });
    await call("update_task", plan);
    assert.equal((await call("get_context", {})).data.personality, null);
    const failure = await client.callTool({ name: "jarvis_memory_prepare_action", arguments: { ...action, operation_id: "x", idempotency_key: "x", track_key: "missing" } });
    assert.equal(failure.isError, true); assert.ok(!JSON.stringify(failure).includes(store.path));
  } finally { await client.close(); await server.close(); }
});

test("acknowledgement alone cannot confirm; stale and terminal updates are rejected", t => {
  const { store } = fixture(t); store.upsertTrack(track); store.prepareAction(action); dispatch(store);
  const input = { request_id: "ack", operation_id: "op-1", expected_revision: 1,
    operation_state: "CONFIRMED", remote_ack_status: "ACKNOWLEDGED", remote_verification_status: "UNKNOWN" };
  assert.throws(() => store.finalizeAction(input), /VERIFICATION_REQUIRED/);
  assert.throws(() => store.finalizeAction({ ...input, operation_state: "FAILED" }), /REJECTION_REQUIRED/);
  assert.throws(() => store.finalizeAction({ ...input, remote_verification_status: "PRESENT" }), /EVIDENCE_REQUIRED/);
  const finalized = { ...input, remote_verification_status: "PRESENT", diagnostics: { verification: "mock", alreadyExists: true } };
  store.finalizeAction(finalized);
  assert.equal(store.finalizeAction(finalized).duplicate, true);
  assert.throws(() => store.finalizeAction({ ...finalized, request_id: "terminal", expected_revision: 2, operation_state: "UNKNOWN" }), /INVALID_TRANSITION/);
  assert.equal(store.all("SELECT * FROM memory_requests WHERE request_key LIKE 'prepare:%'").length, 1);
});
test("get_context pagination limits results and returns only the active personality", t => {
  const { store } = fixture(t); importHistoricalSnapshot(store);
  assert.equal(store.context({ limit: 2 }).tracks.length, 2);
  assert.equal(store.context({ limit: 2, offset: 4 }).tracks.length, 1);
  assert.equal(store.context({ track_key: "netease:19576058" }).tracks.length, 1);
  assert.throws(() => store.context({ limit: 51 }), /INVALID_INPUT/);
  // Direct fixtures only; v0.1 exposes no personality creation tool or automatic summarizer.
  store.run("INSERT INTO personality_snapshots VALUES(?,?,?,?,?,?)", "draft", 1, "test fixture", "[]", new Date().toISOString(), "DRAFT");
  assert.equal(store.context({}).personality, null);
  store.run("INSERT INTO personality_snapshots VALUES(?,?,?,?,?,?)", "active", 2, "test fixture", "[]", new Date().toISOString(), "ACTIVE");
  assert.equal(store.context({}).personality.version, 2);
  assert.throws(() => store.run("INSERT INTO personality_snapshots VALUES(?,?,?,?,?,?)", "second", 3, "test fixture", "[]", new Date().toISOString(), "ACTIVE"));
});
test("historical import rolls back all tracks when a conflicting archive identity exists", t => {
  const { store } = fixture(t);
  store.prepareAction({ operation_id: "history:experiment-03.3:playlist-add", idempotency_key: "conflict", action_type: "TEST" });
  assert.throws(() => importHistoricalSnapshot(store));
  assert.equal(store.context({}).tracks.length, 0);
  assert.equal(store.context({}).tasks.length, 0);
});
test("zero-version preexisting empty database migrates repeatedly", t => {
  const { directory } = fixture(t);
  const path = join(directory, "v0.sqlite"); const raw = new DatabaseSync(path); raw.close();
  assert.throws(() => new MemoryStore(path), /MIGRATION_REQUIRED/);
  const migrated = new MemoryStore(path, { initialize: true });
  try { migrated.migrate(); assert.equal(migrated.check().schema_version, 2); } finally { migrated.close(); }
});
test("diagnostics reject deep objects and redact NetEase credential fields", () => {
  assert.deepEqual(sanitizeJson({ MUSIC_U: "credential", __csrf: "credential", diagnostics: { writeCode: 200 } }), {
    MUSIC_U: "[REDACTED]", __csrf: "[REDACTED]", diagnostics: { writeCode: 200 },
  });
  let value: any = {}; for (let i = 0; i < 10; i++) value = { nested: value };
  assert.throws(() => sanitizeJson(value), /INVALID_DIAGNOSTICS/);
  assert.throws(() => sanitizeJson({ "cookie=credential": "x" }), /INVALID_DIAGNOSTICS/);
});
test("MCP unavailable database returns safe error without swallowing failure", async () => {
  const server = new McpServer({ name: "memory-error", version: "1" });
  registerMemoryTools(server, () => { throw new Error("/home/admin/private.sqlite cookie=credential"); });
  const client = new Client({ name: "error-client", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(a); await client.connect(b);
  try {
    const result = await client.callTool({ name: "jarvis_memory_health", arguments: {} });
    assert.equal(result.isError, true);
    assert.deepEqual(result.structuredContent, { ok: false, status: "ERROR", data: null, error: { code: "DATABASE_UNAVAILABLE" } });
    assert.ok(!JSON.stringify(result).includes("credential"));
  } finally { await client.close(); await server.close(); }
});
