// Additive migration. Existing observations and audit records are never rewritten.
export const V03_SCHEMA = `
CREATE TABLE exploration_rounds (
 round_id TEXT PRIMARY KEY, request_key TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL CHECK(status IN ('EXPLORING','REVIEWING','COMPLETED')),
 created_at TEXT NOT NULL, deadline TEXT NOT NULL, completed_at TEXT,
 revision INTEGER NOT NULL DEFAULT 0, exploration_ended_at TEXT
) STRICT;
CREATE INDEX rounds_active ON exploration_rounds(status,deadline);
CREATE TABLE round_tracks (
 round_id TEXT NOT NULL REFERENCES exploration_rounds(round_id),
 track_key TEXT NOT NULL REFERENCES tracks(track_key), reason TEXT NOT NULL,
 cleanup TEXT NOT NULL DEFAULT 'PENDING' CHECK(cleanup IN ('PENDING','REMOVED','SHARED')),
 PRIMARY KEY(round_id,track_key)
) STRICT;
CREATE INDEX round_tracks_song ON round_tracks(track_key,cleanup);
CREATE TABLE round_observations (
 round_id TEXT NOT NULL, track_key TEXT NOT NULL, observation_id TEXT NOT NULL REFERENCES listening_sessions(session_id),
 PRIMARY KEY(round_id,observation_id), FOREIGN KEY(round_id,track_key) REFERENCES round_tracks(round_id,track_key)
) STRICT;
CREATE TABLE audio_reviews (
 review_id TEXT PRIMARY KEY, round_id TEXT NOT NULL, track_key TEXT NOT NULL,
 evidence_type TEXT NOT NULL CHECK(evidence_type IN ('TEXT_ONLY','DIRECT_AUDIO','PARTIAL_AUDIO','UNKNOWN')),
 complete INTEGER NOT NULL CHECK(complete IN (0,1)), version_match INTEGER NOT NULL CHECK(version_match IN (0,1)),
 decision TEXT NOT NULL CHECK(decision IN ('LIKE','NOT_LIKE','UNDECIDED')),
 payload TEXT NOT NULL CHECK(json_valid(payload)), input_hash TEXT NOT NULL, created_at TEXT NOT NULL,
 FOREIGN KEY(round_id,track_key) REFERENCES round_tracks(round_id,track_key)
) STRICT;
CREATE INDEX review_round_track ON audio_reviews(round_id,track_key,created_at);
CREATE TABLE round_operations (
 operation_id TEXT PRIMARY KEY, round_id TEXT NOT NULL, track_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('ADD','LIKE','REMOVE')),
 state TEXT NOT NULL CHECK(state IN ('DISPATCHED','CONFIRMED','FAILED','UNKNOWN')),
 detail TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 FOREIGN KEY(round_id,track_key) REFERENCES round_tracks(round_id,track_key), UNIQUE(round_id,track_key,kind)
) STRICT;
CREATE INDEX round_operation_pending ON round_operations(track_key,state);
CREATE TABLE round_operation_audit (
 sequence INTEGER PRIMARY KEY, operation_id TEXT NOT NULL REFERENCES round_operations(operation_id),
 state TEXT NOT NULL, detail TEXT NOT NULL, recorded_at TEXT NOT NULL
) STRICT;
CREATE TRIGGER round_operation_created AFTER INSERT ON round_operations BEGIN
 INSERT INTO round_operation_audit(operation_id,state,detail,recorded_at) VALUES(NEW.operation_id,NEW.state,NEW.detail,NEW.updated_at);
END;
CREATE TRIGGER round_operation_updated AFTER UPDATE ON round_operations BEGIN
 INSERT INTO round_operation_audit(operation_id,state,detail,recorded_at) VALUES(NEW.operation_id,NEW.state,NEW.detail,NEW.updated_at);
END;
CREATE TABLE personality_sources (
 snapshot_id TEXT NOT NULL REFERENCES personality_snapshots(snapshot_id),
 source_id TEXT NOT NULL UNIQUE REFERENCES audio_reviews(review_id), source_hash TEXT NOT NULL,
 PRIMARY KEY(snapshot_id,source_id)
) STRICT;
CREATE TABLE personality_details (
 snapshot_id TEXT PRIMARY KEY REFERENCES personality_snapshots(snapshot_id), payload TEXT NOT NULL CHECK(json_valid(payload))
) STRICT;
CREATE TABLE task_recovery_audit (
 recovery_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES task_runs(run_id),
 previous_revision INTEGER NOT NULL, previous_status TEXT NOT NULL, resolution TEXT NOT NULL,
 reason TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE text_summary_versions (
 version INTEGER PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, summary TEXT NOT NULL,
 input_hash TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE TABLE text_summary_sources (
 decision_id TEXT PRIMARY KEY REFERENCES music_decisions(decision_id),
 version INTEGER NOT NULL REFERENCES text_summary_versions(version), source_hash TEXT NOT NULL
) STRICT;
CREATE VIEW evaluation_semantics AS SELECT decision_id,operation_id,track_key,reason,operation_state,
 CASE WHEN action_type='EVALUATE' AND reason IS NOT NULL THEN 'SAVED_TEXT_ONLY'
 ELSE 'NO_SAVED_EVALUATION' END local_evaluation_status,
 CASE WHEN remote_ack_status='NOT_SENT' THEN 'NOT_EXECUTED' ELSE operation_state END remote_operation_status
 FROM music_decisions WHERE action_type='EVALUATE';
PRAGMA user_version=2;
`;
