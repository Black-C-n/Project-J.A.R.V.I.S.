import { createRequire } from "node:module";
import { asRecord, readNumber } from "./types.js";
import { playlistRequest, type PlaylistRequest } from "./playlistTransport.js";

export type PlaylistStatus = "SUCCESS" | "UNKNOWN" | "FAILED";
export type PlaylistAddResult = {
  ok: boolean;
  playlistId: string;
  songIds: string[];
  status: PlaylistStatus;
  alreadyExists: boolean;
  songs: Array<{ songId: string; status: PlaylistStatus; alreadyExists: boolean }>;
  diagnostics: {
    writeAttempted: boolean;
    writeOutcome: "NOT_SENT" | "ACKNOWLEDGED" | "REJECTED" | "UNKNOWN";
    writeCode: number | null;
    verificationAttempts: number;
    reason: string;
    errors: Array<{ stage: string; type: string }>;
    retryWriteAllowed: false;
  };
};

const require = createRequire(import.meta.url);

// Use the pinned SDK's SAME transport/options, but not playlist_tracks: that
// module nests success responses and secretly writes a second time on code 512.
export async function writePlaylistOnce(
  cookie: string, playlistId: string, songIds: string[],
  request: PlaylistRequest = playlistRequest,
  operation: "add" | "del" = "add",
): Promise<number | null> {
  const createOption = require("NeteaseCloudMusicApi/util/option.js") as
    (query: Record<string, unknown>) => Record<string, unknown>;
  try {
    const response = asRecord(await request("/api/playlist/manipulate/tracks", {
      op: operation, pid: playlistId, trackIds: JSON.stringify(songIds), imme: "true",
    }, createOption({ cookie })));
    return readNumber(asRecord(response.body).code);
  } catch (error) {
    // SDK rejects provider responses as objects. Never propagate raw messages,
    // request objects or cookies into logs / tool results.
    const code = readNumber(asRecord(asRecord(error).body).code);
    if (code !== null) return code;
    throw new Error("playlist_write_transport");
  }
}

class DeadlineError extends Error {}
async function bounded<T>(work: () => Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(work),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DeadlineError()), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export class PlaylistAddGuard {
  readonly active = new Set<string>();
  readonly pending = new Set<string>();
}
// Shared across the per-HTTP-request clients, including both MCP profiles.
export const playlistAddGuard = new PlaylistAddGuard();

export async function addPlaylistSongs(input: {
  scope: string; playlistId: string; songIds: string[];
  read: () => Promise<string[]>;
  write: (songIds: string[]) => Promise<number | null>;
}, options: {
  guard?: PlaylistAddGuard;
  readTimeoutMs?: number;
  writeTimeoutMs?: number;
  delaysMs?: readonly number[];
  log?: (record: Record<string, unknown>) => void;
} = {}): Promise<PlaylistAddResult> {
  const { playlistId, songIds } = input;
  const ids = [...new Set(songIds)];
  const guard = options.guard ?? playlistAddGuard;
  const key = `${input.scope}:${playlistId}`;
  const songKey = (id: string) => `${key}:${id}`;
  const present = new Set<string>();
  const existing = new Set<string>();
  const rejected = new Set<string>();
  const diagnostics: PlaylistAddResult["diagnostics"] = {
    writeAttempted: false, writeOutcome: "NOT_SENT", writeCode: null,
    verificationAttempts: 0, reason: "", errors: [], retryWriteAllowed: false,
  };
  const log = (data: Record<string, unknown>) => {
    // Logging must not change the outcome of a provider side effect.
    try {
      (options.log ?? ((record) => console.info(JSON.stringify(record))))({
        tool: "netease_add_to_playlist", playlistId, songIds: ids, ...data,
      });
    } catch { /* deliberately ignore logger failures */ }
  };
  const failure = (stage: string, error: unknown) => {
    const type = error instanceof DeadlineError ? "TIMEOUT" : "READ_OR_TRANSPORT_ERROR";
    diagnostics.errors.push({ stage, type });
    log({ stage, errorType: type, verificationAttempts: diagnostics.verificationAttempts });
  };
  const finish = (reason: string): PlaylistAddResult => {
    diagnostics.reason = reason;
    const songs = ids.map((songId) => ({
      songId,
      status: (present.has(songId) ? "SUCCESS" : rejected.has(songId) ? "FAILED" : "UNKNOWN") as PlaylistStatus,
      alreadyExists: existing.has(songId),
    }));
    const status: PlaylistStatus = songs.every((song) => song.status === "SUCCESS")
      ? "SUCCESS" : songs.some((song) => song.status === "UNKNOWN") ? "UNKNOWN" : "FAILED";
    log({ stage: "result", status, ...diagnostics });
    return {
      ok: status === "SUCCESS", playlistId, songIds, status,
      alreadyExists: ids.every((id) => existing.has(id)), songs, diagnostics,
    };
  };
  if (guard.active.has(key)) return finish("PLAYLIST_OPERATION_IN_PROGRESS");
  guard.active.add(key);
  try {
    try {
      const snapshot = await bounded(input.read, options.readTimeoutMs ?? 3000);
      for (const id of ids) if (snapshot.includes(id)) {
        present.add(id);
        existing.add(id);
        guard.pending.delete(songKey(id));
      }
      log({ stage: "preflight", confirmedSongIds: [...present] });
    } catch (error) {
      failure("preflight", error);
      return finish("PREFLIGHT_UNAVAILABLE_NO_WRITE");
    }
    if (present.size === ids.length) return finish("ALREADY_EXISTS");
    const missing = ids.filter((id) => !present.has(id));
    // Fail closed for the entire batch when ANY song has an unresolved write.
    // No TTL eviction: time passing is not proof that an ambiguous write failed.
    if (missing.some((id) => guard.pending.has(songKey(id)))) {
      diagnostics.reason = "PREVIOUS_WRITE_UNRESOLVED";
    } else if (guard.pending.size + missing.length > 10000) {
      return finish("IDEMPOTENCY_CAPACITY_NO_WRITE");
    } else {
      missing.forEach((id) => guard.pending.add(songKey(id)));
      diagnostics.writeAttempted = true;
      diagnostics.writeOutcome = "UNKNOWN";
      try {
        diagnostics.writeCode = await bounded(
          () => input.write(missing), options.writeTimeoutMs ?? 5000,
        );
        if (diagnostics.writeCode === 200) {
          diagnostics.writeOutcome = "ACKNOWLEDGED";
        } else if ([400, 401, 403, 404].includes(diagnostics.writeCode ?? 0)) {
          // Explicit request/auth/permission/not-found rejection. 408, 5xx,
          // missing code and duplicate-related 512 remain ambiguous.
          diagnostics.writeOutcome = "REJECTED";
          missing.forEach((id) => {
            rejected.add(id);
            guard.pending.delete(songKey(id));
          });
        }
        log({ stage: "write", outcome: diagnostics.writeOutcome, code: diagnostics.writeCode });
        if (diagnostics.writeCode !== 200) {
          diagnostics.errors.push({ stage: "write", type: "PROVIDER_RESPONSE" });
        }
      } catch (error) {
        failure("write", error);
      }
    }
    const previousUnresolved = diagnostics.reason === "PREVIOUS_WRITE_UNRESOLVED";
    // Only these READS retry. Each attempt has a deadline; no write retry exists.
    for (const delay of (options.delaysMs ?? [0, 250, 750]).slice(0, 3)) {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(delay, 1000)));
      diagnostics.verificationAttempts += 1;
      try {
        const snapshot = await bounded(input.read, options.readTimeoutMs ?? 3000);
        // Use one current snapshot, not a union of different observations.
        present.clear();
        for (const id of ids) if (snapshot.includes(id)) {
          present.add(id);
          guard.pending.delete(songKey(id));
        }
        log({ stage: "verify", attempt: diagnostics.verificationAttempts, confirmedSongIds: [...present] });
        if (present.size === ids.length) return finish("CONFIRMED_PRESENT");
      } catch (error) {
        failure("verify", error);
      }
    }
    return finish(previousUnresolved ? "PREVIOUS_WRITE_UNRESOLVED"
      : diagnostics.writeOutcome === "REJECTED" ? "WRITE_REJECTED" : "VERIFICATION_INCOMPLETE");
  } finally {
    guard.active.delete(key);
  }
}
