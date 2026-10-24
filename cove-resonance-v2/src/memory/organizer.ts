import { MemoryStore } from "./store.js";
import { configuredEvidence } from "./playbackEvidence.js";

export function startMemoryOrganizer(): void {
  if (!process.env.JARVIS_EVIDENCE_DB || !process.env.JARVIS_MEMORY_DB) return;
  const run = () => {
    let memory: MemoryStore | undefined;
    try {
      memory = new MemoryStore(process.env.JARVIS_MEMORY_DB!, { readOnly: true });
      const evidence = configuredEvidence();
      evidence.organize(memory.db);
      if(evidence.maintenance().capacity_warning) console.warn("Memory evidence capacity above 80 percent; administrator backup/archive review required.");
    } catch { console.error("Memory organization deferred; no source data deleted."); }
    finally { memory?.close(); }
  };
  // One batch of at most 50 source rows every six hours; no catch-up loop or model API.
  const timer = setInterval(run, 6*60*60*1000); timer.unref();
}
