import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerNeteaseAccountTools } from "../src/netease/accountTools.js";
import { NeteaseClient } from "../src/netease/client.js";
import { addPlaylistSongs, PlaylistAddGuard, writePlaylistOnce } from "../src/netease/playlistAdd.js";
import { createPlaylistTransport } from "../src/netease/playlistTransport.js";

const require = createRequire(import.meta.url);
const quiet = { log: () => {}, delaysMs: [0, 0, 0], readTimeoutMs: 20, writeTimeoutMs: 20 };
const secretError = new Error("Cookie=MUSIC_U=DO_NOT_LOG Token=DO_NOT_LOG");
function scenario(reads: Array<string[] | Error | "hang">, code: number | null | "hang" = 200) {
  let readCount = 0;
  const writes: string[][] = [];
  const logs: unknown[] = [];
  const guard = new PlaylistAddGuard();
  const input = {
    scope: "test-account", playlistId: "123", songIds: ["1", "2"],
    read: async (): Promise<string[]> => {
      const value = reads[Math.min(readCount++, reads.length - 1)];
      if (value === "hang") return new Promise(() => {});
      if (value instanceof Error) throw value;
      return value;
    },
    write: async (ids: string[]) => {
      writes.push(ids);
      if (code === "hang") return new Promise<null>(() => {});
      return code;
    },
  };
  return {
    input, writes, logs, guard,
    run: () => addPlaylistSongs(input, { ...quiet, guard, log: (record) => logs.push(record) }),
  };
}

test("normal write confirms; only missing IDs are submitted", async () => {
  const s = scenario([["1"], ["1", "2"]]);
  const result = await s.run();
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.ok, true);
  assert.equal(result.songs[0].alreadyExists, true);
  assert.deepEqual(s.writes, [["2"]]);
});

test("first verification throws, second succeeds without a second write", async () => {
  const s = scenario([[], secretError, ["1", "2"]]);
  const result = await s.run();
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.diagnostics.verificationAttempts, 2);
  assert.equal(s.writes.length, 1);
  assert.ok(!JSON.stringify([result, s.logs]).includes("DO_NOT_LOG"));
});

test("all verification failures return UNKNOWN; subsequent invocation cannot rewrite", async () => {
  const s = scenario([[], secretError, secretError, secretError, []]);
  const first = await s.run();
  assert.equal(first.status, "UNKNOWN");
  assert.equal(first.ok, false);
  assert.equal(first.diagnostics.verificationAttempts, 3);
  const second = await s.run();
  assert.equal(second.status, "UNKNOWN");
  assert.equal(second.diagnostics.reason, "PREVIOUS_WRITE_UNRESOLVED");
  assert.equal(s.writes.length, 1);
});

test("explicit rejection returns FAILED, with no write retry", async () => {
  const s = scenario([[]], 403);
  const result = await s.run();
  assert.equal(result.status, "FAILED");
  assert.equal(result.diagnostics.writeOutcome, "REJECTED");
  assert.equal(s.writes.length, 1);
});

test("already-present songs, including duplicate input IDs, never write", async () => {
  const s = scenario([["1", "2"]]);
  s.input.songIds.push("1");
  const result = await s.run();
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.alreadyExists, true);
  assert.equal(s.writes.length, 0);
  assert.deepEqual(result.songIds, ["1", "2", "1"]);
});

test("write timeout reconciles to success or UNKNOWN; neither retries the write", async () => {
  for (const observed of [[], ["1", "2"]]) {
    const s = scenario([[], observed], "hang");
    const result = await s.run();
    assert.equal(result.status, observed.length ? "SUCCESS" : "UNKNOWN");
    assert.deepEqual(result.diagnostics.errors, [{ stage: "write", type: "TIMEOUT" }]);
    await s.run();
    assert.equal(s.writes.length, 1);
  }
});

test("batch has existing, newly confirmed, and unresolved items", async () => {
  const s = scenario([["1"], ["1", "2"]]);
  s.input.songIds.push("3");
  const result = await s.run();
  assert.equal(result.status, "UNKNOWN");
  assert.deepEqual(result.songs.map((song) => song.status), ["SUCCESS", "SUCCESS", "UNKNOWN"]);
  assert.deepEqual(s.writes, [["2", "3"]]);
  await s.run();
  assert.equal(s.writes.length, 1);
});

test("preflight error or timeout fails closed before writing", async () => {
  for (const value of [secretError, "hang" as const]) {
    const s = scenario([value]);
    const result = await s.run();
    assert.equal(result.status, "UNKNOWN");
    assert.equal(result.diagnostics.writeAttempted, false);
    assert.equal(s.writes.length, 0);
  }
});

test("verification timeouts are bounded to three reads", async () => {
  const s = scenario([[], "hang"]);
  const result = await s.run();
  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.diagnostics.verificationAttempts, 3);
  assert.equal(s.writes.length, 1);
});

test("stale successful reads are not proof of failure; provider 512/502 stay ambiguous", async () => {
  for (const code of [200, 512, 502, null]) {
    const s = scenario([[]], code);
    assert.equal((await s.run()).status, "UNKNOWN");
    await s.run();
    assert.equal(s.writes.length, 1);
  }
});

test("overlapping concurrent batches cannot race the preflight", async () => {
  const s = scenario([[], ["1", "2"]], "hang");
  const first = s.run();
  const second = await s.run();
  assert.equal(second.status, "UNKNOWN");
  assert.equal(second.diagnostics.reason, "PLAYLIST_OPERATION_IN_PROGRESS");
  assert.equal((await first).status, "SUCCESS");
  assert.equal(s.writes.length, 1);
});

test("guard capacity fails closed without evicting unresolved writes", async () => {
  const s = scenario([[]]);
  for (let i = 0; i < 10000; i++) s.guard.pending.add(`unresolved:${i}`);
  assert.equal((await s.run()).diagnostics.reason, "IDEMPOTENCY_CAPACITY_NO_WRITE");
  assert.equal(s.writes.length, 0);
  assert.equal(s.guard.pending.size, 10000);
});

test("single-write transport never repeats code 512 and preserves SDK request semantics", async () => {
  for (const code of [200, 403, 512, 502]) {
    let writes = 0;
    const result = await writePlaylistOnce("fake-cookie", "123", ["1", "2"], async (uri, data, options) => {
      writes++;
      assert.equal(uri, "/api/playlist/manipulate/tracks");
      assert.deepEqual(data, { op: "add", pid: "123", trackIds: '["1","2"]', imme: "true" });
      assert.equal(options.cookie, "fake-cookie");
      assert.equal(options.crypto, "");
      if (code !== 200) throw { status: code, body: { code }, cookie: ["DO_NOT_LOG"] };
      return { status: 200, body: { code }, cookie: ["DO_NOT_LOG"] };
    });
    assert.equal(result, code);
    assert.equal(writes, 1);
  }
});

test("pinned SDK reproduces original false failure and hidden 512 write retry with mocks", async () => {
  const module = require("NeteaseCloudMusicApi/module/playlist_tracks.js");
  const response = await module({ op: "add", pid: "123", tracks: "1" },
    async () => ({ status: 200, body: { code: 200 }, cookie: [] }));
  assert.equal(response.body.code, undefined);
  assert.equal(response.body.body.code, 200);
  let calls = 0;
  await module({ op: "add", pid: "123", tracks: "1" }, async () => {
    if (++calls === 1) throw { body: { code: 512 } };
    return { status: 200, body: { code: 200 } };
  });
  assert.equal(calls, 2);
});

test("membership uses complete trackIds, not hydrated page; incomplete snapshots fail closed", async (t) => {
  const axios = require("axios");
  const ids = Array.from({ length: 151 }, (_, i) => String(i + 1));
  let count = ids.length;
  t.mock.method(axios, "default", async () => {
    return { status: 200, headers: {}, data: { code: 200, playlist: {
      id: 123, privacy: 10, trackCount: count, trackIds: ids.map((id) => ({ id })), tracks: [],
    } } };
  });
  const client = new NeteaseClient("fake");
  assert.deepEqual(await client.getPlaylistTrackIds("123"), ids);
  count++;
  await assert.rejects(client.getPlaylistTrackIds("123"), /incomplete/);
});

test("isolated SDK transport suppresses sensitive SDK error logs and sets network deadline", async (t) => {
  const axios = require("axios");
  const globalLog = console.log;
  const mockedLog = t.mock.method(console, "log", () => {});
  let receivedSignal: AbortSignal | undefined;
  t.mock.method(axios, "default", async (settings: { timeout: number; signal: AbortSignal }) => {
    assert.equal(settings.timeout, 20);
    receivedSignal = settings.signal;
    return { status: 403, headers: { "set-cookie": ["MUSIC_U=DO_NOT_LOG"] }, data: { code: 403 } };
  });
  const transport = createPlaylistTransport(20);
  await assert.rejects(transport("/api/v6/playlist/detail", { id: "123" }, { crypto: "", cookie: "fake" }));
  assert.equal(mockedLog.mock.callCount(), 0);
  assert.equal(console.log, mockedLog); // loader did not globally replace it
  assert.ok(receivedSignal);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(receivedSignal.aborted, true);
  mockedLog.mock.restore();
  assert.equal(console.log, globalLog);
});

test("default guard survives separate invocation objects (per-request clients)", async () => {
  let writes = 0;
  const makeInput = () => ({
    scope: "separate-clients", playlistId: "456", songIds: ["1"],
    read: async () => [],
    write: async () => { writes++; return 200; },
  });
  assert.equal((await addPlaylistSongs(makeInput(), quiet)).status, "UNKNOWN");
  assert.equal((await addPlaylistSongs(makeInput(), quiet)).status, "UNKNOWN");
  assert.equal(writes, 1);
});

test("verification never combines incompatible snapshots into a false success", async () => {
  const s = scenario([[], ["1"], ["2"], ["1"]]);
  assert.equal((await s.run()).status, "UNKNOWN");
  assert.equal(s.writes.length, 1);
});

test("observed presence wins over an apparent provider rejection", async () => {
  const s = scenario([[], ["1", "2"]], 403);
  const result = await s.run();
  assert.equal(result.status, "SUCCESS");
  assert.equal(result.diagnostics.writeOutcome, "REJECTED");
});

test("unstructured write exceptions remain UNKNOWN and never leak details", async () => {
  const s = scenario([[]]);
  s.input.write = async (ids) => { s.writes.push(ids); throw secretError; };
  const result = await s.run();
  assert.equal(result.status, "UNKNOWN");
  assert.ok(!JSON.stringify([result, s.logs]).includes("DO_NOT_LOG"));
  await s.run();
  assert.equal(s.writes.length, 1);
});

test("MCP SUCCESS / UNKNOWN / FAILED preserve legacy fields and pass real SDK output validation", async () => {
  for (const [reads, code] of [
    [[["1", "2"]], 200],
    [[[], secretError], 200],
    [[[]], 403],
  ] as Array<[Array<string[] | Error>, number]>) {
    const s = scenario(reads, code);
    const expected = await s.run();
    const api = new NeteaseClient("unused-mock");
    api.addToPlaylist = async () => expected;
    const server = new McpServer({ name: "test", version: "1" });
    registerNeteaseAccountTools(server, api);
    const client = new Client({ name: "test", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(a);
      await client.connect(b);
      const response = await client.callTool({
        name: "netease_add_to_playlist", arguments: { playlistId: "123", songIds: ["1", "2"] },
      });
      assert.notEqual(response.isError, true);
      assert.deepEqual(response.structuredContent, expected);
    } finally {
      await client.close();
      await server.close();
    }
  }
});
