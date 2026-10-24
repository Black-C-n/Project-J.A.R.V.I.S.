import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { SCHEMA, SCHEMA_VERSION } from "./schema.js";
import { V03_SCHEMA } from "./v03Schema.js";
import { boundedMemory } from "./budget.js";
import { MemoryError, parse, trackInput, sessionInput, taskInput, prepareInput, finalizeInput, contextInput } from "./validation.js";

type Row = Record<string, any>;
const now = () => new Date().toISOString();
function canonical(value: any): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
const hash = (value: unknown) => createHash("sha256").update(canonical(value)).digest("hex");
export const taskIdentity = (schedule: string, time: string) => "task:" + hash([schedule, time]);

export class MemoryStore {
  readonly db: DatabaseSync;
  constructor(readonly path: string, options: { initialize?: boolean; readOnly?: boolean } = {}) {
    if (!options.initialize && !existsSync(path)) throw new MemoryError("DATABASE_NOT_INITIALIZED");
    // A missing parent is an administrator configuration error, never create it implicitly.
    this.db = new DatabaseSync(path, { readOnly: options.readOnly ?? false, enableForeignKeyConstraints: true });
    try {
      this.db.exec("PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA cache_size=-2048;");
      const version = this.get("PRAGMA user_version")!.user_version;
      if (version > SCHEMA_VERSION) throw new MemoryError("SCHEMA_TOO_NEW");
      if (!options.readOnly) {
        if (this.get("PRAGMA journal_mode=WAL")!.journal_mode !== "wal") throw new MemoryError("WAL_UNAVAILABLE");
        this.db.exec("PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=256; PRAGMA journal_size_limit=8388608; PRAGMA max_page_count=65536;");
      }
      if (options.initialize) this.migrate();
      else if (version < 1) throw new MemoryError("MIGRATION_REQUIRED");
    } catch (error) { this.db.close(); throw error; }
  }
  close(): void { this.db.close(); }
  get(sql: string, ...values: SQLInputValue[]): Row | undefined { return this.db.prepare(sql).get(...values); }
  all(sql: string, ...values: SQLInputValue[]): Row[] { return this.db.prepare(sql).all(...values); }
  run(sql: string, ...values: SQLInputValue[]): void { this.db.prepare(sql).run(...values); }
  transaction<T>(work: () => T): T {
    if (this.db.isTransaction) return work();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = work();
      if (value instanceof Promise) throw new MemoryError("ASYNC_TRANSACTION_FORBIDDEN");
      this.db.exec("COMMIT"); return value;
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
  migrate(): void {
    this.transaction(() => {
      const version = this.get("PRAGMA user_version")!.user_version;
      if (version > SCHEMA_VERSION) throw new MemoryError("SCHEMA_TOO_NEW");
      if (version === 0) this.db.exec(SCHEMA);
      if (version < 2) this.db.exec(V03_SCHEMA);
    });
  }
  private request(key: string, input: unknown, work: () => Row): Row {
    return this.transaction(() => {
      const digest = hash(input);
      const previous = this.get("SELECT * FROM memory_requests WHERE request_key=?", key);
      if (previous) {
        if (previous.input_hash !== digest) throw new MemoryError("IDEMPOTENCY_CONFLICT");
        return { ...JSON.parse(previous.response_json), duplicate: true, dispatch_permitted: false };
      }
      const result = { ...work(), duplicate: false };
      this.run("INSERT INTO memory_requests VALUES(?,?,?,?)", key, digest, JSON.stringify(result), now());
      return result;
    });
  }
  upsertTrack(input: unknown): Row {
    const v = parse(trackInput, input);
    return this.request("track:" + v.request_id, v, () => {
      const key = `${v.platform}:${v.external_track_id}`;
      this.run(`INSERT INTO tracks VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(platform,external_track_id)
        DO UPDATE SET title=excluded.title, artists_json=excluded.artists_json,
        first_seen_at_utc=CASE WHEN tracks.first_seen_at_utc IS NULL THEN excluded.first_seen_at_utc
        WHEN excluded.first_seen_at_utc IS NULL THEN tracks.first_seen_at_utc
        ELSE min(tracks.first_seen_at_utc,excluded.first_seen_at_utc) END`,
      key, v.platform, v.external_track_id, v.title, JSON.stringify(v.artists), v.first_seen_at_utc, now(), v.source);
      return { record: this.get("SELECT * FROM tracks WHERE track_key=?", key) };
    });
  }
  recordSession(input: unknown): Row {
    const v = parse(sessionInput, input);
    if (v.started_at_utc && v.ended_at_utc && v.started_at_utc > v.ended_at_utc) throw new MemoryError("INVALID_TIME_ORDER");
    if (v.history_status === "UNKNOWN" && v.observed_play_count !== null) throw new MemoryError("EVIDENCE_REQUIRED");
    if (v.level_credit_status !== "UNKNOWN" && !Object.keys(v.evidence).length) throw new MemoryError("EVIDENCE_REQUIRED");
    return this.request("session:" + v.request_id, v, () => {
      const old = this.get("SELECT * FROM listening_sessions WHERE session_id=?", v.session_id);
      if (old) throw new MemoryError("SESSION_EXISTS_USE_NEW_OBSERVATION");
      this.run("INSERT INTO listening_sessions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
        v.session_id, v.track_key, v.playback_source, v.started_at_utc, v.ended_at_utc,
        v.playback_status, v.playback_observed_at_utc, v.history_status, v.observed_play_count,
        v.history_verified_at_utc, v.level_credit_status, JSON.stringify(v.evidence), now());
      return { record: this.get("SELECT * FROM listening_sessions WHERE session_id=?", v.session_id) };
    });
  }
  updateTask(input: unknown): Row {
    const v = parse(taskInput, input);
    return this.request("task:" + v.request_id, v, () => {
      const key = taskIdentity(v.schedule_key, v.scheduled_for_utc);
      const old = this.get("SELECT * FROM task_runs WHERE run_id=?", key);
      if (!old) {
        if (v.status !== "PLANNED" || v.expected_revision !== undefined || v.started_at_utc || v.completed_at_utc) throw new MemoryError("TASK_MUST_START_PLANNED");
        const time = now();
        this.run("INSERT INTO task_runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", key, v.schedule_key, v.scheduled_for_utc,
          null, null, "PLANNED", 0, JSON.stringify(v.tool_calls), JSON.stringify(v.diagnostics), time, time, 0);
      } else if (v.status === "PLANNED" && v.expected_revision === undefined) {
        // A repeated scheduler trigger returns the stable run, even if already finished.
        return { record: old, existing: true };
      } else {
        if (v.expected_revision !== old.revision) throw new MemoryError("REVISION_CONFLICT");
        const transitions: Record<string, string[]> = {
          PLANNED: ["RUNNING", "UNKNOWN", "FAILED"], RUNNING: ["SUCCEEDED", "FAILED", "UNKNOWN"],
          UNKNOWN: ["SUCCEEDED", "FAILED"], SUCCEEDED: [], FAILED: [],
        };
        if (!transitions[old.status].includes(v.status)) throw new MemoryError("INVALID_TRANSITION");
        const started = old.started_at_utc ?? v.started_at_utc;
        if (old.started_at_utc && v.started_at_utc && old.started_at_utc !== v.started_at_utc) throw new MemoryError("IMMUTABLE_START_TIME");
        if (v.status === "RUNNING" && !started) throw new MemoryError("START_TIME_REQUIRED");
        if (v.status === "RUNNING" && v.completed_at_utc) throw new MemoryError("INVALID_TIME_ORDER");
        if (["SUCCEEDED", "FAILED"].includes(v.status) && !v.completed_at_utc) throw new MemoryError("COMPLETION_TIME_REQUIRED");
        if (started && v.completed_at_utc && started > v.completed_at_utc) throw new MemoryError("INVALID_TIME_ORDER");
        this.run(`UPDATE task_runs SET status=?,started_at_utc=?,completed_at_utc=?,attempt_count=?,
          tool_calls_json=?,diagnostics_json=?,updated_at_utc=?,revision=revision+1 WHERE run_id=?`,
        v.status, started, v.completed_at_utc, old.attempt_count + (v.status === "RUNNING" ? 1 : 0),
        JSON.stringify(v.tool_calls), JSON.stringify(v.diagnostics), now(), key);
      }
      return { record: this.get("SELECT * FROM task_runs WHERE run_id=?", key) };
    });
  }
  prepareAction(input: unknown): Row {
    const v = parse(prepareInput, input);
    return this.transaction(() => {
      const existing = this.get("SELECT * FROM music_decisions WHERE idempotency_key=?", v.idempotency_key);
      if (existing) return { record: existing, duplicate: true, dispatch_permitted: false };
      const time = now();
      this.run("INSERT INTO music_decisions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        "decision:" + hash(v.idempotency_key), v.operation_id, v.idempotency_key, v.task_run_id, v.track_key,
        v.action_type, v.target_ref, v.reason, "PREPARED", "NOT_SENT", "UNKNOWN", JSON.stringify(v.diagnostics), time, time, 0);
      const result = { record: this.get("SELECT * FROM music_decisions WHERE operation_id=?", v.operation_id), duplicate: false, dispatch_permitted: false };
      this.run("INSERT INTO memory_requests VALUES(?,?,?,?)", "prepare:" + v.idempotency_key, hash(v), JSON.stringify(result), time);
      return result;
    });
  }
  finalizeAction(input: unknown): Row {
    const v = parse(finalizeInput, input);
    return this.request("action:" + v.request_id, v, () => {
      const old = this.get("SELECT * FROM music_decisions WHERE operation_id=?", v.operation_id);
      if (!old) throw new MemoryError("NOT_FOUND");
      if (old.revision !== v.expected_revision) throw new MemoryError("REVISION_CONFLICT");
      const transitions: Record<string, string[]> = {
        PREPARED: ["DISPATCHED", "SKIPPED", "UNKNOWN"], DISPATCHED: ["CONFIRMED", "FAILED", "UNKNOWN"],
        UNKNOWN: ["UNKNOWN", "CONFIRMED", "FAILED"], CONFIRMED: [], FAILED: [], SKIPPED: [],
      };
      if (!transitions[old.operation_state].includes(v.operation_state)) throw new MemoryError("INVALID_TRANSITION");
      if (v.operation_state === "CONFIRMED" && v.remote_verification_status !== "PRESENT") throw new MemoryError("VERIFICATION_REQUIRED");
      if (v.operation_state === "FAILED" && v.remote_ack_status !== "REJECTED") throw new MemoryError("REJECTION_REQUIRED");
      if (v.operation_state === "FAILED" && v.remote_verification_status === "PRESENT") throw new MemoryError("CONTRADICTORY_EVIDENCE");
      if (v.operation_state === "DISPATCHED" && (v.remote_ack_status !== "UNKNOWN" || v.remote_verification_status !== "UNKNOWN")) throw new MemoryError("INVALID_DISPATCH_EVIDENCE");
      if (v.operation_state === "SKIPPED" && v.remote_ack_status !== "NOT_SENT") throw new MemoryError("INVALID_SKIP_EVIDENCE");
      if (v.remote_verification_status !== "UNKNOWN" && !Object.keys(v.diagnostics).length) throw new MemoryError("EVIDENCE_REQUIRED");
      this.run(`UPDATE music_decisions SET operation_state=?,remote_ack_status=?,remote_verification_status=?,
        diagnostics_json=?,updated_at_utc=?,revision=revision+1 WHERE operation_id=?`,
      v.operation_state, v.remote_ack_status, v.remote_verification_status, JSON.stringify(v.diagnostics), now(), v.operation_id);
      return { record: this.get("SELECT * FROM music_decisions WHERE operation_id=?", v.operation_id),
        dispatch_permitted: v.operation_state === "DISPATCHED" };
    });
  }
  context(input: unknown): Row {
    const v = parse(contextInput, input);
    const result: Row = {
      tracks:[],sessions:[],decisions:[],tasks:[],recovery_required:[],personality:null,
      pagination: { limit: v.limit, offset: v.offset, next_offset: v.offset + v.limit },
      notice: "Stored observations are not live account state. DISPATCHED without final evidence is uncertain; verify without replaying the write. No preferences are inferred.",
    };
    let remaining = v.max_records;
    const read = (category: string, table: string, where: string, values: SQLInputValue[], order: string) => {
      if (!remaining || (v.category !== "all" && v.category !== category)) return;
      // Bound strings inside SQLite, including imported personality text, before materializing rows.
      const columns = this.all(`PRAGMA table_info(${table})`).map(c => c.type === "TEXT"
        ? `CASE WHEN length(${c.name})>512 THEN ${c.name.endsWith("_json") ? "'{\"omitted\":true}'" : `substr(${c.name},1,480)||'[truncated]'`} ELSE ${c.name} END AS ${c.name}` : c.name).join(",");
      const rows = this.all(`SELECT ${columns} FROM ${table} ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,...values,Math.min(v.limit,remaining),v.offset);
      result[category] = rows; remaining -= rows.length;
    };
    read("recovery_required","music_decisions","WHERE operation_state IN ('DISPATCHED','UNKNOWN')",[],"updated_at_utc DESC,decision_id");
    // Keep unresolved rows concise so they take priority within the byte budget too.
    result.recovery_required = result.recovery_required.map((r: Row)=>({operation_id:r.operation_id,operation_state:r.operation_state,revision:r.revision}));
    if (remaining && (v.category === "all" || v.category === "long_term")) {
      result.personality = this.get(`SELECT snapshot_id,version,CASE WHEN length(summary)>480 THEN substr(summary,1,460)||'[truncated]' ELSE summary END summary,
        CASE WHEN length(evidence_refs_json)>512 THEN '{"omitted":true}' ELSE evidence_refs_json END evidence_refs_json,
        created_at_utc,status FROM personality_snapshots WHERE status='ACTIVE'`) ?? null;
      if(result.personality)remaining--;
    }
    const where = v.track_key ? "WHERE track_key=?" : "";
    const values: SQLInputValue[] = v.track_key ? [v.track_key] : [];
    read("tracks","tracks",where,values,"imported_at_utc DESC,track_key");
    read("sessions","listening_sessions",where,values,"created_at_utc DESC,session_id");
    const decisionWhere = v.operation_id ? `${where ? where + " AND" : "WHERE"} operation_id=?` : where;
    read("decisions","music_decisions",decisionWhere,v.operation_id ? [...values,v.operation_id] : values,"updated_at_utc DESC,decision_id");
    result.decisions=result.decisions.map((r:Row)=>r.action_type==='EVALUATE'?{...r,
      local_evaluation_status:r.reason?'SAVED_TEXT_ONLY':'NO_SAVED_EVALUATION',
      remote_operation_status:r.remote_ack_status==='NOT_SENT'?'NOT_EXECUTED':r.operation_state,
      evidence_type:'TEXT_ONLY',execution_outcome:'LEGACY_NOT_PROVEN'}:r);
    read("tasks","task_runs","",[],"updated_at_utc DESC,run_id");
    return boundedMemory(result,v.max_bytes);
  }
  health(): Row {
    const pages = this.get("PRAGMA page_count")!.page_count;
    const pageSize = this.get("PRAGMA page_size")!.page_size;
    return { schema_version: this.get("PRAGMA user_version")!.user_version,
      foreign_keys: this.get("PRAGMA foreign_keys")!.foreign_keys === 1,
      journal_mode: this.get("PRAGMA journal_mode")!.journal_mode,
      synchronous: this.get("PRAGMA synchronous")!.synchronous,
      database_bytes: pages * pageSize, capacity_warning: pages >= 52428,
      wal_bytes: existsSync(this.path + "-wal") ? statSync(this.path + "-wal").size : 0 };
  }
  check(): Row {
    const integrity = this.all("PRAGMA integrity_check");
    const foreignKeys = this.all("PRAGMA foreign_key_check");
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok" || foreignKeys.length) throw new MemoryError("INTEGRITY_CHECK_FAILED");
    return { integrity: "ok", foreign_keys: "ok", schema_version: this.get("PRAGMA user_version")!.user_version };
  }
}

let shared: MemoryStore | undefined;
export function configuredMemory(): MemoryStore {
  if (!process.env.JARVIS_MEMORY_DB?.trim()) throw new MemoryError("MEMORY_NOT_CONFIGURED");
  // Failed opens are not cached, so fixing permissions/configuration allows recovery.
  return shared ??= new MemoryStore(process.env.JARVIS_MEMORY_DB.trim());
}
