import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlaybackEvidence } from "../src/memory/playbackEvidence.js";
import { MemoryStore } from "../src/memory/store.js";
import { setLikeState, writeLikeOnce } from "../src/netease/likeState.js";

function fixture(t: any) {
  const dir = mkdtempSync(join(tmpdir(), "like-repair-"));
  const path = join(dir, "evidence.sqlite");
  const store = new PlaybackEvidence(path, true);
  t.after(() => { if (store.db.isOpen) store.close(); rmSync(dir, { recursive: true, force: true }); });
  return { store, path, dir };
}

test("wire request preserves boolean false and uses one private transport call", async () => {
  let calls = 0;
  const code = await writeLikeOnce("test-cookie", "123", false, async (uri, data, options) => {
    calls++; assert.equal(uri, "/api/radio/like"); assert.equal(data.like, false);
    assert.equal(data.trackId, "123"); assert.equal(options.crypto, "weapi");
    return { body: { code: 200 } };
  });
  assert.equal(code, 200); assert.equal(calls, 1);
});

test("unlike ACK with unchanged membership is UNKNOWN and cannot replay after reopen", async t => {
  const { store, path } = fixture(t); let writes = 0;
  const run = (s: PlaybackEvidence) => setLikeState("123", false, async () => true, async () => { writes++; return 200; }, undefined, s);
  assert.equal((await run(store)).status, "UNKNOWN"); store.close();
  const reopened = new PlaybackEvidence(path);
  try { await assert.rejects(run(reopened), /BLOCKED/); } finally { reopened.close(); }
  assert.equal(writes, 1);
});

test("unlike succeeds only after independent absence readback", async t => {
  const { store } = fixture(t); let reads = 0, writes = 0;
  const r = await setLikeState("123", false, async () => ++reads === 1, async () => { writes++; return 200; }, undefined, store);
  assert.equal(r.status, "SUCCESS"); assert.equal(reads, 2); assert.equal(writes, 1);
  assert.equal(store.db.prepare("SELECT state FROM collection_claims").get()!.state, "CONFIRMED");
});

test("already absent does not write; failed preflight does not write", async t => {
  const { store } = fixture(t); let writes = 0;
  const write = async () => { writes++; return 200; };
  assert.equal((await setLikeState("123", false, async () => false, write, undefined, store)).status, "SUCCESS");
  assert.equal((await setLikeState("456", false, async () => { throw new Error("private-error"); }, write, undefined, store)).status, "UNKNOWN");
  assert.equal(writes, 0);
});

test("lost ACK can be reconciled by readback, failed verification remains UNKNOWN", async t => {
  const { store } = fixture(t); let reads = 0;
  assert.equal((await setLikeState("123", false, async () => ++reads === 1,
    async () => { throw new Error("secret"); }, undefined, store)).status, "SUCCESS");
  reads = 0;
  assert.equal((await setLikeState("456", false, async () => { if (++reads === 1) return true; throw new Error("secret"); },
    async () => 200, undefined, store)).status, "UNKNOWN");
});

test("in-flight unlike blocks concurrent like across two database connections", async t => {
  const { store, path } = fixture(t); const other = new PlaybackEvidence(path);
  let release!: (v: number) => void, writes = 0;
  const pending = setLikeState("123", false, async () => true, () => { writes++; return new Promise<number>(r => { release = r; }); }, undefined, store);
  await new Promise(r => setImmediate(r));
  try {
    await assert.rejects(setLikeState("123", true, async () => false, async () => { writes++; return 200; }, "manual-override", other), /BLOCKED/);
  } finally { release(200); await pending; other.close(); }
  assert.equal(writes, 1);
});

test("historical OTHER unlike UNKNOWN blocks both directions before network", async t => {
  const { store, dir } = fixture(t); const path = join(dir, "memory.sqlite");
  const memory = new MemoryStore(path, { initialize: true });
  memory.run(`INSERT INTO music_decisions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    "d", "op", "key", null, null, "OTHER", "netease:unlike:123", "old", "UNKNOWN", "UNKNOWN", "UNKNOWN", "{}", "2026-01-01", "2026-01-01", 0);
  memory.close(); const previous = process.env.JARVIS_MEMORY_DB; process.env.JARVIS_MEMORY_DB = path;
  let reads = 0, writes = 0;
  try {
    for (const like of [true, false]) await assert.rejects(setLikeState("123", like, async () => { reads++; return true; }, async () => { writes++; return 200; }, undefined, store), /LEGACY_UNRESOLVED/);
  } finally { if (previous === undefined) delete process.env.JARVIS_MEMORY_DB; else process.env.JARVIS_MEMORY_DB = previous; }
  assert.equal(reads, 0); assert.equal(writes, 0);
});

test("invalid IDs and reset tombstones prevent all network access", async t => {
  const { store } = fixture(t); let calls = 0;
  const read = async () => { calls++; return true; }, write = async () => { calls++; return 200; };
  await assert.rejects(setLikeState("bad", false, read, write, undefined, store), /INVALID/);
  assert(store.claim("unlike", ["2653415582"])); store.finish("unlike", ["2653415582"], false);
  await assert.rejects(setLikeState("2653415582", false, read, write, undefined, store), /BLOCKED/);
  await assert.rejects(setLikeState("2653415582", true, read, write, undefined, store), /BLOCKED/);
  assert.equal(calls, 0);
});
