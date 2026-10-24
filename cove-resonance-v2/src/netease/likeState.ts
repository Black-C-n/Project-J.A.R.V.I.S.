import { createRequire } from "node:module";
import { guardedCollection } from "../memory/collection.js";
import type { PlaybackEvidence } from "../memory/playbackEvidence.js";
import { playlistRequest, type PlaylistRequest } from "./playlistTransport.js";
import { asRecord, readNumber } from "./types.js";

const require = createRequire(import.meta.url);

/** Bypass the SDK like module's boolean-false coercion; never retry a write. */
export async function writeLikeOnce(cookie: string, songId: string, like: boolean,
  request: PlaylistRequest = playlistRequest): Promise<number | null> {
  const option = require("NeteaseCloudMusicApi/util/option.js");
  try {
    const response = await request("/api/radio/like", {
      alg: "itembased", trackId: songId, like, time: "3",
    }, option({ cookie }, "weapi"));
    return readNumber(asRecord(asRecord(response).body).code);
  } catch (error) {
    // Never expose SDK error objects, cookies or request headers.
    return readNumber(asRecord(asRecord(error).body).code);
  }
}

export async function setLikeState(songId: string, like: boolean,
  read: () => Promise<boolean>, write: () => Promise<number | null>,
  manualGrant?: string, store?: PlaybackEvidence): Promise<{ status: "SUCCESS" | "UNKNOWN" | "FAILED" }> {
  if (!/^\d{1,40}$/.test(songId)) throw new Error("INVALID_SONG_ID");
  return guardedCollection(like ? "like" : "unlike", [songId], async () => {
    try { if (await read() === like) return { status: "SUCCESS" as const }; }
    catch { return { status: "UNKNOWN" as const }; }
    let code: number | null = null;
    try { code = await write(); } catch { /* Still perform read-only verification. */ }
    try {
      if (await read() === like) return { status: "SUCCESS" as const };
    } catch { return { status: "UNKNOWN" as const }; }
    return { status: [400, 401, 403, 404].includes(code ?? 0) ? "FAILED" as const : "UNKNOWN" as const };
  }, result => result.status === "SUCCESS", manualGrant, store);
}
