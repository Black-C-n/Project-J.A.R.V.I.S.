// Static DDL only. Every runtime value is bound by the store.
export const SCHEMA_VERSION = 2;
export const SCHEMA = `
CREATE TABLE tracks (
 track_key TEXT PRIMARY KEY, platform TEXT NOT NULL, external_track_id TEXT NOT NULL,
 title TEXT NOT NULL, artists_json TEXT NOT NULL CHECK(json_valid(artists_json)),
 first_seen_at_utc TEXT, imported_at_utc TEXT NOT NULL, source TEXT NOT NULL,
 UNIQUE(platform, external_track_id)
) STRICT;
CREATE TABLE task_runs (
 run_id TEXT PRIMARY KEY, schedule_key TEXT NOT NULL, scheduled_for_utc TEXT NOT NULL,
 started_at_utc TEXT, completed_at_utc TEXT,
 status TEXT NOT NULL CHECK(status IN ('PLANNED','RUNNING','SUCCEEDED','FAILED','UNKNOWN')),
 attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
 tool_calls_json TEXT NOT NULL CHECK(json_valid(tool_calls_json)),
 diagnostics_json TEXT NOT NULL CHECK(json_valid(diagnostics_json)),
 created_at_utc TEXT NOT NULL, updated_at_utc TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
 UNIQUE(schedule_key, scheduled_for_utc)
) STRICT;
CREATE TABLE listening_sessions (
 session_id TEXT PRIMARY KEY, track_key TEXT NOT NULL REFERENCES tracks(track_key),
 playback_source TEXT NOT NULL, started_at_utc TEXT, ended_at_utc TEXT,
 playback_status TEXT NOT NULL CHECK(playback_status IN ('PLAYING','PAUSED','ENDED','OBSERVED','UNKNOWN')),
 playback_observed_at_utc TEXT,
 history_status TEXT NOT NULL CHECK(history_status IN ('PRESENT','ABSENT','UNKNOWN')),
 observed_play_count INTEGER CHECK(observed_play_count>=0), history_verified_at_utc TEXT,
 level_credit_status TEXT NOT NULL CHECK(level_credit_status IN ('COUNTED','NOT_COUNTED','UNKNOWN')),
 evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)), created_at_utc TEXT NOT NULL,
 CHECK(started_at_utc IS NULL OR ended_at_utc IS NULL OR started_at_utc<=ended_at_utc)
) STRICT;
CREATE TABLE music_decisions (
 decision_id TEXT PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE, idempotency_key TEXT NOT NULL UNIQUE,
 task_run_id TEXT REFERENCES task_runs(run_id), track_key TEXT REFERENCES tracks(track_key),
 action_type TEXT NOT NULL, target_ref TEXT, reason TEXT,
 operation_state TEXT NOT NULL CHECK(operation_state IN ('PREPARED','DISPATCHED','CONFIRMED','FAILED','UNKNOWN','SKIPPED')),
 remote_ack_status TEXT NOT NULL CHECK(remote_ack_status IN ('NOT_SENT','ACKNOWLEDGED','REJECTED','UNKNOWN')),
 remote_verification_status TEXT NOT NULL CHECK(remote_verification_status IN ('PRESENT','ABSENT','UNKNOWN')),
 diagnostics_json TEXT NOT NULL CHECK(json_valid(diagnostics_json)),
 created_at_utc TEXT NOT NULL, updated_at_utc TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE personality_snapshots (
 snapshot_id TEXT PRIMARY KEY, version INTEGER NOT NULL UNIQUE CHECK(version>0), summary TEXT NOT NULL,
 evidence_refs_json TEXT NOT NULL CHECK(json_valid(evidence_refs_json)), created_at_utc TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('DRAFT','ACTIVE','RETIRED'))
) STRICT;
CREATE UNIQUE INDEX personality_one_active ON personality_snapshots(status) WHERE status='ACTIVE';
CREATE INDEX tracks_recent ON tracks(imported_at_utc DESC, track_key);
CREATE INDEX sessions_recent ON listening_sessions(created_at_utc DESC, session_id);
CREATE INDEX sessions_track ON listening_sessions(track_key, created_at_utc DESC);
CREATE INDEX decisions_recent ON music_decisions(updated_at_utc DESC, decision_id);
CREATE INDEX decisions_state ON music_decisions(operation_state, updated_at_utc DESC);
CREATE INDEX decisions_track ON music_decisions(track_key);
CREATE INDEX decisions_task ON music_decisions(task_run_id);
CREATE INDEX tasks_recent ON task_runs(updated_at_utc DESC, run_id);
CREATE INDEX tasks_status ON task_runs(status, scheduled_for_utc);
-- Supporting local dedupe/audit ledger, not a sixth domain entity.
CREATE TABLE memory_requests (
 request_key TEXT PRIMARY KEY, input_hash TEXT NOT NULL, response_json TEXT NOT NULL CHECK(json_valid(response_json)),
 created_at_utc TEXT NOT NULL
) STRICT;
CREATE INDEX requests_created ON memory_requests(created_at_utc);
PRAGMA user_version=1;
`;
