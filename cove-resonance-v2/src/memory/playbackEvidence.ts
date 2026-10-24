import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export type EvidenceStatus = "PLAYING" | "COMPLETED" | "INCOMPLETE" | "UNKNOWN";
export type Observation = {
  roomId: string; songId: string; seq: number; receivedAt: number;
  progressMs: number; durationMs: number; title?: string;
  kind: "PLAY" | "PROGRESS" | "PAUSE" | "GOTO" | "NATURAL_END" | "UNKNOWN";
  // Only a verified provider adapter may set this. No MCP input maps to it.
  verifiedNaturalEnd?: boolean;
};
type Session = {
  id: string; roomId: string; songId: string; title: string; durationMs: number;
  status: EvidenceStatus; reason: string; startedAt: number; endedAt: number | null;
  lastAt: number; lastSeq: number; progressMs: number; observations: number;
};
const digest = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const numericId = (v: string) => /^\d{1,40}$/.test(v);
const APP_ID = 1246900786;

/** Separate journal: never opens or migrates the v1 Memory database. */
export class PlaybackEvidence {
  readonly db: DatabaseSync;
  constructor(path: string, initialize = false) {
    if (!initialize && !existsSync(path)) throw new Error("EVIDENCE_NOT_INITIALIZED");
    this.db = new DatabaseSync(path);
    try {
      this.db.exec("PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON; PRAGMA cache_size=-1024; PRAGMA trusted_schema=OFF;");
      const app = this.db.prepare("PRAGMA application_id").get()!.application_id;
      const version = this.db.prepare("PRAGMA user_version").get()!.user_version;
      if (initialize && app === 0 && version === 0 && !this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table'").get()) {
        this.db.exec(`BEGIN IMMEDIATE;
          CREATE TABLE evidence_sessions(id TEXT PRIMARY KEY, room_id TEXT NOT NULL, song_id TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('PLAYING','COMPLETED','INCOMPLETE','UNKNOWN')), data TEXT NOT NULL CHECK(json_valid(data))) STRICT;
          CREATE INDEX evidence_song ON evidence_sessions(song_id,status);
          CREATE UNIQUE INDEX evidence_active ON evidence_sessions(room_id) WHERE status='PLAYING';
          CREATE TABLE evidence_events(event_key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, session_id TEXT REFERENCES evidence_sessions(id), data TEXT NOT NULL CHECK(json_valid(data))) STRICT;
          CREATE TABLE collection_claims(claim_key TEXT PRIMARY KEY, session_id TEXT REFERENCES evidence_sessions(id),
            target TEXT NOT NULL,song_id TEXT NOT NULL,
            state TEXT NOT NULL CHECK(state IN ('DISPATCHED','CONFIRMED','UNKNOWN')), created_at INTEGER NOT NULL) STRICT;
          CREATE INDEX collection_song ON collection_claims(song_id,created_at DESC);
          CREATE TABLE collection_denials(target TEXT NOT NULL,song_id TEXT NOT NULL,reason TEXT NOT NULL,count INTEGER NOT NULL,last_at INTEGER NOT NULL,
            PRIMARY KEY(target,song_id,reason)) STRICT;
          CREATE TABLE manual_grants(grant_hash TEXT PRIMARY KEY,target TEXT NOT NULL,songs TEXT NOT NULL,expires_at INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0) STRICT;
          CREATE TABLE evidence_rooms(room_id TEXT PRIMARY KEY,seq INTEGER NOT NULL,received_at INTEGER NOT NULL) STRICT;
          CREATE TABLE organization_cursor(name TEXT PRIMARY KEY,last_rowid INTEGER NOT NULL) STRICT;
          CREATE TABLE evaluation_inputs(source_id TEXT PRIMARY KEY,source_hash TEXT NOT NULL,payload TEXT NOT NULL CHECK(json_valid(payload)),created_at INTEGER NOT NULL) STRICT;
          PRAGMA application_id=${APP_ID}; PRAGMA user_version=1; COMMIT;`);
      } else if (app !== APP_ID || version !== 1) throw new Error("EVIDENCE_SCHEMA_MISMATCH");
      this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA wal_autocheckpoint=256; PRAGMA journal_size_limit=8388608; PRAGMA max_page_count=65536;");
    } catch (e) { this.db.close(); throw e; }
  }
  close(): void { this.db.close(); }
  /** Product policy: an observed song switch completes the previous song, not proof of natural/audible playback. */
  songChanged(roomId: string, songId: string, title: string, durationMs: number, at = Date.now()): void {
    if (!numericId(songId) || !roomId) throw new Error("INVALID_OBSERVATION");
    this.tx(() => {
      const row = this.db.prepare("SELECT data FROM evidence_sessions WHERE room_id=? AND song_id=? ORDER BY rowid DESC LIMIT 1").get(roomId, songId);
      const s: Session = row ? JSON.parse(String(row.data)) : {
        id: randomUUID(), roomId, songId, title: title.slice(0,200), durationMs,
        status: "UNKNOWN", reason: "OBSERVED", startedAt: at, endedAt: null,
        lastAt: at, lastSeq: 0, progressMs: 0, observations: 0,
      };
      this.stop(s, "COMPLETED", "SONG_CHANGED", at);
    });
  }
  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.db.exec("COMMIT"); return r; }
    catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }
  private save(s: Session): void {
    this.db.prepare(`INSERT INTO evidence_sessions VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,data=excluded.data`)
      .run(s.id, s.roomId, s.songId, s.status, JSON.stringify(s));
  }
  private stop(s: Session, status: EvidenceStatus, reason: string, at: number): Session {
    s.status = status; s.reason = reason; s.endedAt = at; this.save(s); return s;
  }
  interrupt(reason: "DISCONNECTED" | "RESTART" | "ROOM_LEFT" | "OBSERVATION_FAILURE" | "CONTROL_REQUEST", at = Date.now()): void {
    this.tx(() => {
      for (const r of this.db.prepare("SELECT data FROM evidence_sessions WHERE status='PLAYING'").all()) {
        this.stop(JSON.parse(String(r.data)), "UNKNOWN", reason, at);
      }
    });
  }
  observe(o: Observation): Session {
    if (!numericId(o.songId) || !o.roomId || o.roomId.length > 160 || ![o.seq,o.receivedAt,o.progressMs,o.durationMs].every(Number.isSafeInteger)
      || o.seq < 0 || o.receivedAt < 0 || o.progressMs < 0 || o.durationMs < 0) throw new Error("INVALID_OBSERVATION");
    const safe = { ...o, title: (o.title ?? "").slice(0, 200) };
    return this.tx(() => {
      const key = digest([o.roomId, o.seq]);
      const fingerprint = digest({ ...safe, receivedAt: 0 });
      const old = this.db.prepare("SELECT * FROM evidence_events WHERE event_key=?").get(key);
      if (old) {
        const s = JSON.parse(String(this.db.prepare("SELECT data FROM evidence_sessions WHERE id=?").get(String(old.session_id))!.data)) as Session;
        if (old.fingerprint !== fingerprint) {
          this.stop(s, "UNKNOWN", "CONFLICTING_DUPLICATE", o.receivedAt);
          // Also invalidate a later active session when delayed conflicting data arrives.
          for (const r of this.db.prepare("SELECT data FROM evidence_sessions WHERE room_id=? AND status='PLAYING'").all(o.roomId))
            this.stop(JSON.parse(String(r.data)), "UNKNOWN", "CONFLICTING_DUPLICATE", o.receivedAt);
        }
        return s;
      }
      const row = this.db.prepare("SELECT data FROM evidence_sessions WHERE room_id=? AND status='PLAYING'").get(o.roomId);
      let s: Session | undefined = row ? JSON.parse(String(row.data)) : undefined;
      const watermark = this.db.prepare("SELECT seq,received_at FROM evidence_rooms WHERE room_id=?").get(o.roomId);
      const late = !!watermark && (o.seq <= Number(watermark.seq) || o.receivedAt <= Number(watermark.received_at));
      if (!late) this.db.prepare("INSERT INTO evidence_rooms VALUES(?,?,?) ON CONFLICT(room_id) DO UPDATE SET seq=excluded.seq,received_at=excluded.received_at")
        .run(o.roomId,o.seq,o.receivedAt);
      if (s && s.songId !== o.songId) {
        this.stop(s, "INCOMPLETE", "SONG_CHANGED_WITHOUT_END", o.receivedAt); s = undefined;
      }
      if (!s) {
        s = { id: randomUUID(), roomId: o.roomId, songId: o.songId, title: safe.title, durationMs: o.durationMs,
          status: "PLAYING", reason: "OBSERVING", startedAt: o.receivedAt, endedAt: null,
          lastAt: o.receivedAt, lastSeq: o.seq, progressMs: o.progressMs, observations: 1 };
        if (!["PLAY","GOTO"].includes(o.kind) || o.progressMs > 1000 || o.durationMs <= 0)
          this.stop(s, "UNKNOWN", "START_NOT_PROVEN", o.receivedAt);
      } else {
        const elapsed = o.receivedAt - s.lastAt;
        const advance = o.progressMs - s.progressMs;
        s.observations++;
        if (o.seq <= s.lastSeq || elapsed <= 0) this.stop(s, "UNKNOWN", "OUT_OF_ORDER", o.receivedAt);
        else if (elapsed > 15000 || o.seq !== s.lastSeq + 1) this.stop(s, "UNKNOWN", "OBSERVATION_GAP", o.receivedAt);
        else if (o.kind === "PAUSE" || o.kind === "GOTO") this.stop(s, "INCOMPLETE", "INTERRUPTED", o.receivedAt);
        else if (o.durationMs !== s.durationMs || advance < 0 || Math.abs(advance - elapsed) > 1500
          || o.progressMs > o.durationMs + 1000) this.stop(s, "INCOMPLETE", "PROGRESS_ANOMALY", o.receivedAt);
        else if (o.kind === "NATURAL_END") {
          const complete = o.verifiedNaturalEnd === true && s.observations >= 3
            && o.progressMs >= s.durationMs - 500 && o.receivedAt - s.startedAt >= s.durationMs - 1500;
          this.stop(s, complete ? "COMPLETED" : "UNKNOWN", complete ? "VERIFIED_NATURAL_END" : "END_NOT_PROVEN", o.receivedAt);
        } else if (o.kind !== "PROGRESS" && o.kind !== "PLAY") this.stop(s, "UNKNOWN", "UNSUPPORTED_EVENT", o.receivedAt);
        else if (o.progressMs >= s.durationMs) this.stop(s, "UNKNOWN", "END_NOT_PROVEN", o.receivedAt);
        s.lastAt = o.receivedAt; s.lastSeq = o.seq; s.progressMs = o.progressMs;
      }
      if (late) this.stop(s, "UNKNOWN", "OUT_OF_ORDER", o.receivedAt);
      this.save(s);
      this.db.prepare("INSERT INTO evidence_events VALUES(?,?,?,?)").run(key, fingerprint, s.id, JSON.stringify(safe));
      return s;
    });
  }
  eligibility(songId: string): { eligible: boolean; sessionId: string | null; reason: string } {
    const row = this.db.prepare("SELECT id,data FROM evidence_sessions WHERE song_id=? AND status='COMPLETED' LIMIT 1").get(songId);
    return { eligible: !!row, sessionId: row ? String(row.id) : null, reason: row ? JSON.parse(String(row.data)).reason : "NO_COMPLETE_PLAYBACK_EVIDENCE" };
  }
  inspect(songId: string): Record<string, unknown> {
    if(!numericId(songId))throw new Error("INVALID_SONG_ID");
    const sessions = this.db.prepare("SELECT data FROM evidence_sessions WHERE song_id=? ORDER BY rowid DESC LIMIT 5").all(songId)
      .map(r => JSON.parse(String(r.data)) as Session)
      .map(s => s.status === "PLAYING" && Date.now()-s.lastAt > 15000 ? {...s,status:"UNKNOWN",reason:"OBSERVATION_STALE"} : s);
    const operations=this.db.prepare("SELECT target,song_id,session_id,state,created_at FROM collection_claims WHERE song_id=? ORDER BY created_at DESC LIMIT 5").all(songId);
    const playback = this.eligibility(songId);
    return {songId,...playback,playbackCompleted:playback.eligible,eligible:true,reason:"PLAYBACK_NOT_REQUIRED",sessions,operations,
      notice:"Collection does not require playback evidence or a manual grant. Song switches count as completed playback by policy. Previous writes remain non-replayable. Completion does not establish audible output or history credit."};
  }
  organize(source: DatabaseSync): Record<string, unknown> {
    // Only immutable initial EVALUATE reasons are extracted. Mutable action outcomes are not summarized.
    return this.tx(()=>{
      const cursor=Number(this.db.prepare("SELECT last_rowid FROM organization_cursor WHERE name='evaluations'").get()?.last_rowid ?? 0);
      const rows=source.prepare("SELECT rowid,decision_id,track_key,substr(reason,1,500) reason,action_type,created_at_utc FROM music_decisions WHERE rowid>? ORDER BY rowid LIMIT 50").all(cursor);
      let extracted=0;
      for(const row of rows){
        if(row.action_type !== "EVALUATE" || !row.reason)continue;
        const payload=JSON.stringify({source_database:"memory-v1",source_id:row.decision_id,track_key:row.track_key,
          source_time:row.created_at_utc,statement:String(row.reason).slice(0,500),
          epistemic_type:"UNCLASSIFIED",preference:"UNKNOWN",review_required:true});
        const r=this.db.prepare("INSERT OR IGNORE INTO evaluation_inputs VALUES(?,?,?,?)").run(String(row.decision_id),digest(payload),payload,Date.now());
        extracted+=Number(r.changes);
      }
      if(rows.length)this.db.prepare("INSERT INTO organization_cursor VALUES('evaluations',?) ON CONFLICT(name) DO UPDATE SET last_rowid=excluded.last_rowid").run(Number(rows.at(-1)!.rowid));
      return {scanned:rows.length,extracted,more:rows.length===50};
    });
  }
  summaryInputs(after: number): Record<string,unknown> {
    if(!Number.isSafeInteger(after)||after<0)throw new Error("INVALID_CURSOR");
    const rows=this.db.prepare("SELECT rowid,source_id,source_hash,payload FROM evaluation_inputs WHERE rowid>? ORDER BY rowid LIMIT 5").all(after);
    return {inputs:rows.map(r=>({cursor:r.rowid,source_id:r.source_id,source_hash:r.source_hash,input:JSON.parse(String(r.payload))})),
      next_cursor:rows.at(-1)?.rowid ?? after,notice:"Source material only, not a personality summary. UNKNOWN stays unknown; no preferences inferred."};
  }
  maintenance(): Record<string,unknown> {
    const checkpoint=this.db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
    const pages=Number(this.db.prepare("PRAGMA page_count").get()!.page_count);
    return {checkpoint,capacity_warning:pages>=52428};
  }
  /** Commit before the network call. A crash at any later point never permits another write. */
  issueManualGrant(target: string, songIds: string[], at = Date.now()): string {
    if (!/^(playlist:\d{1,40}|like)$/.test(target) || !songIds.length || songIds.length > 50 || !songIds.every(numericId)) throw new Error("INVALID_COLLECTION_TARGET");
    const grant = randomUUID() + randomUUID();
    this.db.prepare("INSERT INTO manual_grants VALUES(?,?,?,?,0)").run(digest(grant),target,JSON.stringify([...new Set(songIds)].sort()),at + 300000);
    return grant;
  }
  claim(target: string, songIds: string[], manualGrant?: string): boolean {
    return this.tx(() => {
      const ids = [...new Set(songIds)];
      if (!target || target.length > 100 || !ids.length || ids.length > 50 || !ids.every(numericId)) throw new Error("INVALID_COLLECTION_TARGET");
      // Opposite-direction in-flight/uncertain writes cannot safely race or cancel.
      // This check and the durable claim share the same SQLite writer transaction.
      if ((target === "like" || target === "unlike") && ids.some(song => this.db.prepare(
        "SELECT 1 FROM collection_claims WHERE song_id=? AND target IN ('like','unlike') AND state IN ('DISPATCHED','UNKNOWN') LIMIT 1"
      ).get(song))) return false;
      // manualGrant remains accepted for compatibility; playback is no longer a prerequisite.
      if (ids.some(song => this.db.prepare("SELECT 1 FROM collection_claims WHERE claim_key=?").get(digest([target,song])))) {
        for(const song of ids)this.db.prepare(`INSERT INTO collection_denials VALUES(?,?,?,1,?) ON CONFLICT(target,song_id,reason)
          DO UPDATE SET count=count+1,last_at=excluded.last_at`).run(target,song,"PREVIOUS_WRITE_NOT_REPLAYABLE",Date.now());
        return false;
      }
      for (const song of ids) this.db.prepare("INSERT INTO collection_claims VALUES(?,?,?,?,?,?)")
        .run(digest([target,song]),this.eligibility(song).sessionId,target,song,"DISPATCHED",Date.now());
      return true;
    });
  }
  finish(target: string, songIds: string[], confirmed: boolean): void {
    this.tx(() => {
      for (const song of songIds) this.db.prepare("UPDATE collection_claims SET state=? WHERE claim_key=? AND state='DISPATCHED'")
        .run(confirmed ? "CONFIRMED" : "UNKNOWN",digest([target,song]));
    });
  }
}

let shared: PlaybackEvidence | undefined;
let observationFailed = false;
export function configuredEvidence(): PlaybackEvidence {
  const path = process.env.JARVIS_EVIDENCE_DB?.trim();
  if (!path) throw new Error("EVIDENCE_NOT_CONFIGURED");
  if (!shared) {
    const candidate = new PlaybackEvidence(path);
    try { candidate.interrupt("RESTART"); shared = candidate; }
    catch (error) { candidate.close(); throw error; }
  }
  return shared;
}
// Observation failures must not disable the independent durable collection journal.
export function captureEvidence(work: (store: PlaybackEvidence) => void): void {
  if (!process.env.JARVIS_EVIDENCE_DB || observationFailed) return;
  try { work(configuredEvidence()); }
  catch { observationFailed = true; console.error("Playback observation unavailable."); }
}
