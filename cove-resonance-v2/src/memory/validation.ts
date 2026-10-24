import { z } from "zod";

export class MemoryError extends Error {
  constructor(readonly code: string) { super(code); }
}
// Do not retain transport payloads, credentials, headers or filesystem paths.
const secretKey = /cookie|token|password|passwd|secret|authorization|credential|api.?key|private.?key|headers|raw.?request|raw.?response|MUSIC_U|MUSIC_A|csrf/i;
const sensitiveText = /(?:MUSIC_U|MUSIC_A|__csrf|cookie|token|password|secret|authorization|api.?key)\s*[=:]|Bearer\s+\S+|-----BEGIN .*PRIVATE KEY|(?:[A-Za-z]:[\\/]|\/(?:home|root|var|etc|tmp|opt|srv|Users)\/)/i;
export const text = z.string().trim().min(1).max(500).refine(v => !sensitiveText.test(v), "Sensitive text is not accepted");
export const id = text.max(160).regex(/^[A-Za-z0-9_.:@/+ -]+$/u);
export const utc = z.iso.datetime({ offset: true }).transform(v => new Date(v).toISOString());
const nullableTime = utc.nullable().default(null);
export function sanitizeJson(input: unknown): Record<string, unknown> {
  let count = 0;
  function walk(value: unknown, depth: number): unknown {
    if (++count > 2000 || depth > 8) throw new MemoryError("INVALID_DIAGNOSTICS");
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") return sensitiveText.test(value) ? "[REDACTED]" : value;
    if (Array.isArray(value)) return value.map(v => walk(v, depth + 1));
    if (typeof value === "object" && value && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([key, v]) => {
        if (sensitiveText.test(key)) throw new MemoryError("INVALID_DIAGNOSTICS");
        return [key, secretKey.test(key) ? "[REDACTED]" : walk(v, depth + 1)];
      }));
    }
    throw new MemoryError("INVALID_DIAGNOSTICS");
  }
  if (!input || Array.isArray(input) || typeof input !== "object") throw new MemoryError("INVALID_DIAGNOSTICS");
  // Limit original as well as sanitized size; never silently truncate evidence.
  if (Buffer.byteLength(JSON.stringify(input)) > 16384) throw new MemoryError("DIAGNOSTICS_TOO_LARGE");
  const result = walk(input, 0) as Record<string, unknown>;
  if (Buffer.byteLength(JSON.stringify(result)) > 16384) throw new MemoryError("DIAGNOSTICS_TOO_LARGE");
  return result;
}
const json = z.record(z.string().max(100), z.unknown()).default({}).transform(sanitizeJson);
export const trackInput = z.strictObject({
  request_id: id, platform: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/),
  external_track_id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  title: text, artists: z.array(text).max(30), first_seen_at_utc: nullableTime, source: text,
});
export const sessionInput = z.strictObject({
  request_id: id, session_id: id, track_key: id, playback_source: text,
  started_at_utc: nullableTime, ended_at_utc: nullableTime,
  playback_status: z.enum(["PLAYING", "PAUSED", "ENDED", "OBSERVED", "UNKNOWN"]).default("UNKNOWN"),
  playback_observed_at_utc: nullableTime,
  history_status: z.enum(["PRESENT", "ABSENT", "UNKNOWN"]).default("UNKNOWN"),
  observed_play_count: z.number().int().min(0).max(2147483647).nullable().default(null),
  history_verified_at_utc: nullableTime,
  level_credit_status: z.enum(["COUNTED", "NOT_COUNTED", "UNKNOWN"]).default("UNKNOWN"), evidence: json,
});
export const taskInput = z.strictObject({
  request_id: id, schedule_key: id, scheduled_for_utc: utc,
  status: z.enum(["PLANNED", "RUNNING", "SUCCEEDED", "FAILED", "UNKNOWN"]),
  expected_revision: z.number().int().min(0).optional(),
  started_at_utc: nullableTime, completed_at_utc: nullableTime,
  tool_calls: json, diagnostics: json,
});
export const prepareInput = z.strictObject({
  operation_id: id, idempotency_key: id, task_run_id: id.nullable().default(null),
  track_key: id.nullable().default(null), action_type: z.enum(["PLAYLIST_ADD", "LIKE", "PLAY", "EXPLORE", "EVALUATE", "TEST", "OTHER"]),
  target_ref: id.nullable().default(null), reason: text.nullable().default(null), diagnostics: json,
});
export const finalizeInput = z.strictObject({
  request_id: id, operation_id: id, expected_revision: z.number().int().min(0),
  operation_state: z.enum(["DISPATCHED", "CONFIRMED", "FAILED", "UNKNOWN", "SKIPPED"]),
  remote_ack_status: z.enum(["NOT_SENT", "ACKNOWLEDGED", "REJECTED", "UNKNOWN"]),
  remote_verification_status: z.enum(["PRESENT", "ABSENT", "UNKNOWN"]), diagnostics: json,
});
export const contextInput = z.strictObject({
  limit: z.number().int().min(1).max(50).default(5), offset: z.number().int().min(0).max(100000).default(0),
  track_key: id.optional(), operation_id: id.optional(),
  max_records: z.number().int().min(1).max(50).default(20),
  max_bytes: z.number().int().min(2048).max(8192).default(8192),
  category: z.enum(["all","tracks","sessions","decisions","tasks","recovery_required","long_term"]).default("all"),
});
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new MemoryError("INVALID_INPUT");
  return result.data;
}
