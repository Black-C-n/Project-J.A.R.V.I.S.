import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { backup } from "node:sqlite";
import { MemoryStore } from "./store.js";
import { MemoryError } from "./validation.js";

function reserve(path: string): void {
  // Exclusive create prevents overwriting any existing database, even with concurrent administrators.
  closeSync(openSync(path, "wx", 0o600));
}
export async function backupMemory(source: string, directory: string, limits = { count: 7, bytes: 512 * 1024 * 1024 }): Promise<string> {
  if (!Number.isSafeInteger(limits.count) || limits.count < 1 || !Number.isSafeInteger(limits.bytes) || limits.bytes < 1) throw new MemoryError("INVALID_BACKUP_LIMITS");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const lock = join(directory, ".backup.lock");
  try { mkdirSync(lock, { mode: 0o700 }); } catch { throw new MemoryError("BACKUP_LOCKED"); }
  let store: MemoryStore | undefined;
  let temporary: string | undefined;
  try {
    const files = readdirSync(directory).filter(f => /^jarvis-.*\.sqlite$/.test(f));
    const used = files.reduce((n, f) => n + statSync(join(directory, f)).size, 0);
    store = new MemoryStore(source, { readOnly: true });
    if (files.length >= limits.count || used + store.health().database_bytes > limits.bytes) throw new MemoryError("BACKUP_CAPACITY_EXCEEDED");
    const destination = join(directory, `jarvis-${Date.now()}-${randomUUID()}.sqlite`);
    temporary = destination + ".partial";
    reserve(temporary);
    await backup(store.db, temporary, { rate: 64 });
    const check = new MemoryStore(temporary, { readOnly: true });
    try { check.check(); } finally { check.close(); }
    if (used + statSync(temporary).size > limits.bytes) throw new MemoryError("BACKUP_CAPACITY_EXCEEDED");
    renameSync(temporary, destination);
    temporary = undefined;
    return destination;
  } finally {
    store?.close();
    if (temporary) rmSync(temporary, { force: true });
    rmSync(lock, { recursive: true });
  }
}
export async function restoreMemory(source: string, testTarget: string): Promise<void> {
  if (resolve(source) === resolve(testTarget) || existsSync(testTarget)
    || existsSync(testTarget + "-wal") || existsSync(testTarget + "-shm")) throw new MemoryError("RESTORE_TARGET_MUST_BE_NEW");
  if (!existsSync(dirname(testTarget))) throw new MemoryError("RESTORE_PARENT_MISSING");
  const origin = new MemoryStore(source, { readOnly: true });
  let reserved = false;
  try {
    origin.check();
    reserve(testTarget); reserved = true;
    await backup(origin.db, testTarget, { rate: 64 });
    const restored = new MemoryStore(testTarget, { readOnly: true });
    try { restored.check(); } finally { restored.close(); }
  } catch (error) {
    if (reserved) rmSync(testTarget, { force: true });
    throw error;
  } finally { origin.close(); }
}
