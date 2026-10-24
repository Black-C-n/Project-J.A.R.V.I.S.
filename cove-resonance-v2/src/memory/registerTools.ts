import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { boundedMemory } from "./budget.js";
import { configuredMemory, type MemoryStore } from "./store.js";
import { MemoryError, trackInput, sessionInput, taskInput, prepareInput, finalizeInput, contextInput } from "./validation.js";

export function memoryFailure(error: unknown): string {
  if (error instanceof MemoryError) return error.code;
  const code = (error as { errcode?: number })?.errcode;
  if (code === 5 || code === 6) return "DATABASE_BUSY";
  if (code === 13) return "DATABASE_CAPACITY_EXCEEDED";
  if (typeof code === "number" && (code & 255) === 8) return "DATABASE_READ_ONLY";
  if (code === 14) return "DATABASE_OPEN_FAILED";
  if (code === 11 || code === 26) return "DATABASE_CORRUPT";
  if (code === 19 || (typeof code === "number" && (code & 255) === 19)) return "CONSTRAINT_VIOLATION";
  return "DATABASE_UNAVAILABLE";
}

export function registerMemoryTools(server: McpServer, getStore: () => MemoryStore = configuredMemory): void {
  const definitions = [
    ["health", z.strictObject({}), (s: MemoryStore, _v: unknown) => s.health(), true,
      "Read local memory configuration and storage health. Does not initialize a missing database."],
    ["get_context", contextInput, (s: MemoryStore, v: unknown) => s.context(v), true,
      "Read stored observations within global max_records and UTF-8 max_bytes limits. category=long_term reads only the current personality (null when absent); specific categories support independent pagination using next_offsets. Truncated JSON is marked omitted. Unresolved actions have priority. Token estimate is approximate, not a model tokenizer. Not live state or inferred taste."],
    ["upsert_track", trackInput, (s: MemoryStore, v: unknown) => s.upsertTrack(v), false,
      "Store track metadata. Stable request_id deduplicates retries; unknown discovery time stays null."],
    ["record_session", sessionInput, (s: MemoryStore, v: unknown) => s.recordSession(v), false,
      "Append an observation with stable session_id and request_id. Playback, history and level credit are separate facts. Never plays music."],
    ["update_task", taskInput, (s: MemoryStore, v: unknown) => s.updateTask(v), false,
      "Record a planned run or revision-checked transition. Stable schedule/time identity; records only, never schedules or executes tasks."],
    ["prepare_action", prepareInput, (s: MemoryStore, v: unknown) => s.prepareAction(v), false,
      "Persist intent with a unique idempotency_key before any separately authorized remote action. Existing intent is returned; no remote write is performed."],
    ["finalize_action", finalizeInput, (s: MemoryStore, v: unknown) => s.finalizeAction(v), false,
      "Record revision-checked action evidence. First PREPARED->DISPATCHED claim permits one separate remote call; duplicate claims never permit it. On timeout record UNKNOWN. Resolve by read-only verification, never replay uncertain writes. CONFIRMED requires PRESENT evidence. Does not call NetEase."],
  ] as const;
  for (const [suffix, schema, execute, readOnly, description] of definitions) {
    server.registerTool("jarvis_memory_" + suffix, {
      title: "J.A.R.V.I.S. Memory: " + suffix, description,
      inputSchema: schema.shape,
      outputSchema: { ok: z.boolean(), status: z.enum(["SUCCESS", "ERROR"]), data: z.record(z.string(), z.unknown()).nullable(), error: z.object({ code: z.string() }).nullable() },
      annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    }, async (input: unknown) => {
      let result;
      try { const data = execute(getStore(), input); result = { ok: true, status: "SUCCESS" as const, data: suffix === "get_context" ? data : boundedMemory(data), error: null }; }
      catch (error) { result = { ok: false, status: "ERROR" as const, data: null, error: { code: memoryFailure(error) } }; }
      return { isError: !result.ok, structuredContent: result, content: [{ type: "text" as const, text: JSON.stringify(result) }] };
    });
  }
}
