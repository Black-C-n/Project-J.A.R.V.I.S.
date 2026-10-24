import { DatabaseSync, backup } from "node:sqlite";
import { closeSync, openSync, rmSync, existsSync } from "node:fs";

/** Use the same operation to restore to a NEW path; never overwrite an active journal. */
export async function copyEvidence(source: string, destination: string): Promise<void> {
  if(existsSync(destination) || existsSync(destination+"-wal") || existsSync(destination+"-shm"))throw new Error("EVIDENCE_TARGET_MUST_BE_NEW");
  const db=new DatabaseSync(source,{readOnly:true});let reserved=false;
  try {
    if(db.prepare("PRAGMA application_id").get()!.application_id!==1246900786 || db.prepare("PRAGMA user_version").get()!.user_version!==1)throw new Error("EVIDENCE_SCHEMA_MISMATCH");
    closeSync(openSync(destination,"wx",0o600));reserved=true;
    await backup(db,destination,{rate:64});
    const restored=new DatabaseSync(destination,{readOnly:true});
    try {if(restored.prepare("PRAGMA integrity_check").get()!.integrity_check!=="ok" || restored.prepare("PRAGMA foreign_key_check").all().length)throw new Error("EVIDENCE_BACKUP_INVALID");}
    finally{restored.close();}
  }catch(e){if(reserved)rmSync(destination,{force:true});throw e;}finally{db.close();}
}
