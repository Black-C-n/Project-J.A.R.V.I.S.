import { configuredEvidence, type PlaybackEvidence } from "./playbackEvidence.js";
import { MemoryStore } from "./store.js";

export async function guardedCollection<T>(target: string, ids: string[], write: () => Promise<T>,
  confirmed: (result: T) => boolean, manualGrant?: string, store: PlaybackEvidence = configuredEvidence()): Promise<T> {
  const memoryPath = process.env.JARVIS_MEMORY_DB?.trim();
  if (memoryPath) {
    const memory = new MemoryStore(memoryPath,{readOnly:true});
    try {
      if (target === "like" || target === "unlike") {
        for (const song of ids) if (memory.get(`SELECT 1 FROM music_decisions
          WHERE operation_state IN ('DISPATCHED','UNKNOWN') AND (track_key=? OR track_key IS NULL)
          AND (action_type='LIKE' OR (action_type='OTHER' AND
            (target_ref IS NULL OR target_ref IN ('like','unlike',?,?)))) LIMIT 1`,
          "netease:" + song, "netease:like:" + song, "netease:unlike:" + song))
          throw new Error("COLLECTION_BLOCKED_LEGACY_UNRESOLVED_WRITE");
      }
      const action = target === "like" ? "LIKE" : "PLAYLIST_ADD";
      // Historical unknown intent also blocks new writes; ambiguous target/song blocks conservatively.
      for (const song of ids) if(memory.get(`SELECT 1 FROM music_decisions WHERE operation_state IN ('DISPATCHED','UNKNOWN')
        AND action_type=? AND (track_key=? OR track_key IS NULL)
        AND (target_ref=? OR target_ref=? OR target_ref IS NULL) LIMIT 1`,action,"netease:"+song,target,target.replace(/^playlist:/,"")))
        throw new Error("COLLECTION_BLOCKED_LEGACY_UNRESOLVED_WRITE");
    } finally {memory.close();}
  }
  if (!store.claim(target, ids, manualGrant)) throw new Error("COLLECTION_BLOCKED_PREVIOUS_WRITE");
  try {
    const result = await write();
    store.finish(target, ids, confirmed(result));
    return result;
  } catch (e) {
    store.finish(target, ids, false);
    throw e;
  }
}
