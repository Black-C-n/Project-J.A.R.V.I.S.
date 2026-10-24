// Administrator-only interface. Never registered as MCP; grants require host shell access.
import { PlaybackEvidence } from "./playbackEvidence.js";
import { MemoryStore } from "./store.js";
import { copyEvidence } from "./evidenceBackup.js";
const [command, path, target, songs] = process.argv.slice(2);
if (!path || !["init","grant","organize","backup"].includes(command)) throw new Error("Usage: evidenceCli init DB | grant DB playlist:ID|like SONG_IDS_CSV | organize DB MEMORY_DB | backup DB NEW_TARGET");
if(command==="backup") {
  if(!target)throw new Error("EVIDENCE_TARGET_REQUIRED");
  await copyEvidence(path,target);console.log("Evidence copied and verified.");
} else {
const store = new PlaybackEvidence(path, command === "init");
try {
  if (command === "grant") console.log(store.issueManualGrant(target ?? "", (songs ?? "").split(",")));
  else if(command === "organize") {
    const memory=new MemoryStore(target,{readOnly:true});
    try{console.log(JSON.stringify({...store.organize(memory.db),...store.maintenance()}));}finally{memory.close();}
  } else console.log("Evidence sidecar initialized; Memory v1 untouched.");
} finally { store.close(); }
}
