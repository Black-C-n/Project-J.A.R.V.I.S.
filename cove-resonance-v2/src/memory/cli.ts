import { mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryStore } from "./store.js";
import { backupMemory, restoreMemory } from "./admin.js";
import { importHistoricalSnapshot } from "./history.js";
import { memoryFailure } from "./registerTools.js";
import { MemoryError } from "./validation.js";

async function main(): Promise<void> {
  const [command = "check", ...args] = process.argv.slice(2);
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    if (!["--db", "--backup-dir", "--from", "--test-target"].includes(args[i]) || !args[i + 1] || flags.has(args[i])) throw new MemoryError("INVALID_ARGUMENTS");
    flags.set(args[i], args[i + 1]);
  }
  // Intentionally ignore JARVIS_MEMORY_DB here: default admin operations stay isolated.
  const sandbox = resolve(".memory-test");
  mkdirSync(sandbox, { recursive: true, mode: 0o700 });
  const path = resolve(flags.get("--db") ?? sandbox + "/memory.sqlite");
  let data: unknown;
  if (command === "restore") {
    if (!flags.get("--from") || !flags.get("--test-target")) throw new MemoryError("RESTORE_REQUIRES_EXPLICIT_TEST_TARGET");
    await restoreMemory(resolve(flags.get("--from")!), resolve(flags.get("--test-target")!));
    data = { restored: true, integrity: "ok" };
  } else if (command === "backup") {
    const destination = await backupMemory(path, resolve(flags.get("--backup-dir") ?? process.env.JARVIS_MEMORY_BACKUP_DIR ?? sandbox + "/backups"), {
      count: Number(process.env.JARVIS_MEMORY_BACKUP_COUNT ?? 7), bytes: Number(process.env.JARVIS_MEMORY_BACKUP_BYTES ?? 536870912),
    });
    // Administrator CLI may print backup paths; MCP never exposes paths.
    data = { backup: destination };
  } else {
    if (!["init", "migrate", "check", "import-history"].includes(command)) throw new MemoryError("UNKNOWN_COMMAND");
    if ((command === 'init' || command === 'migrate') && existsSync(path)) {
      const existing = new MemoryStore(path,{readOnly:true});
      const version = existing.health().schema_version; existing.close();
      if(version<2) await backupMemory(path,resolve(flags.get('--backup-dir') ?? process.env.JARVIS_MEMORY_BACKUP_DIR ?? sandbox+'/backups'));
    }
    const store = new MemoryStore(path, { initialize: command === "init" || command === "migrate", readOnly: command === "check" });
    try { data = command === "import-history" ? importHistoricalSnapshot(store) : store.check(); }
    finally { store.close(); }
  }
  console.log(JSON.stringify({ ok: true, status: "SUCCESS", data }));
}
main().catch(error => {
  console.error(JSON.stringify({ ok: false, status: "ERROR", error: { code: memoryFailure(error) } }));
  process.exitCode = 1;
});
