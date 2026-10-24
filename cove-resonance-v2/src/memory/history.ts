import type { MemoryStore } from "./store.js";
import { taskIdentity } from "./store.js";

// User-supplied snapshot, not a live read. No network imports in this module.
export function importHistoricalSnapshot(store: MemoryStore): Record<string, unknown> {
  return store.transaction(() => {
    const source = "user-confirmed historical snapshot 2026-10-20 Asia/Shanghai";
    const songs = [
      ["19576058", "There She Goes", "The La’s"], ["4281481", "Alison", "Slowdive"],
      ["4281495", "Souvlaki Space Station", "Slowdive"], ["4281498", "When The Sun Hits", "Slowdive"],
      ["17124788", "Cherry-coloured Funk", "Cocteau Twins"],
    ];
    for (const [external_track_id, title, artist] of songs) {
      store.upsertTrack({ request_id: "history-20261020-track-" + external_track_id,
        platform: "netease", external_track_id, title, artists: [artist], source });
    }
    const schedule_key = "history:experiment-03.3";
    const scheduled_for_utc = "2026-10-20T14:40:00.000Z";
    const created = "2026-10-20T13:49:01.000Z";
    const started = "2026-10-20T14:40:52.596Z";
    const completed = "2026-10-20T14:52:09.299Z";
    const run = taskIdentity(schedule_key, scheduled_for_utc);
    const diagnostics = { source, historical_created_at_utc: created, snapshot_date: "2026-10-20",
      snapshot_timezone: "Asia/Shanghai", playlistId: "18506968453", playlistName: "J.A.R.V.I.S. Lab",
      historical_track_ids: songs.map(s => s[0]), live_reverification_required: true };
    store.updateTask({ request_id: "history-03.3-plan", schedule_key, scheduled_for_utc, status: "PLANNED", diagnostics });
    store.updateTask({ request_id: "history-03.3-start", schedule_key, scheduled_for_utc, status: "RUNNING",
      expected_revision: 0, started_at_utc: started, diagnostics });
    store.updateTask({ request_id: "history-03.3-complete", schedule_key, scheduled_for_utc, status: "SUCCEEDED",
      expected_revision: 1, completed_at_utc: completed, diagnostics,
      tool_calls: { writeOutcome: "ACKNOWLEDGED", writeCode: 200, verificationAttempts: 1 } });
    const operation_id = "history:experiment-03.3:playlist-add";
    store.prepareAction({ operation_id, idempotency_key: operation_id, task_run_id: run,
      track_key: "netease:17124788", action_type: "PLAYLIST_ADD", target_ref: "netease:playlist:18506968453", diagnostics });
    // UNKNOWN import bridge does not grant permission to execute an external action.
    store.finalizeAction({ request_id: "history-03.3-import", operation_id, expected_revision: 0,
      operation_state: "UNKNOWN", remote_ack_status: "UNKNOWN", remote_verification_status: "UNKNOWN", diagnostics });
    store.finalizeAction({ request_id: "history-03.3-verified", operation_id, expected_revision: 1,
      operation_state: "CONFIRMED", remote_ack_status: "ACKNOWLEDGED", remote_verification_status: "PRESENT",
      diagnostics: { ...diagnostics, historical_completed_at_utc: completed, writeOutcome: "ACKNOWLEDGED",
        writeCode: 200, verificationAttempts: 1, reason: "CONFIRMED_PRESENT", alreadyExists: false,
        independent_verification: { before_count: 4, after_count: 5 },
        attribution: "User-confirmed historical addition; not a present-day write" } });
    store.recordSession({ request_id: "history-19576058-observation", session_id: "history:20261020:19576058",
      track_key: "netease:19576058", playback_source: "Cove Together and iPad official NetEase client",
      playback_status: "OBSERVED", history_status: "PRESENT", observed_play_count: 1,
      evidence: { source, recent_history: "PRESENT", all_time_history: "PRESENT",
        observed_play_count: 1, precise_observation_time: "UNKNOWN", duration: "UNKNOWN", level_credit: "UNKNOWN" } });
    return { imported: true, tracks: 5, tasks: 1, decisions: 1, sessions: 1, personality: null,
      note: "Event timestamps are in evidence; created/imported timestamps record archival ingestion. No live verification performed." };
  });
}
