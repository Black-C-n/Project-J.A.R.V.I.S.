import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { compileFunction } from "node:vm";

export type PlaylistRequest = (
  uri: string, data: Record<string, unknown>, options: Record<string, unknown>,
) => Promise<unknown>;
const require = createRequire(import.meta.url);

// The pinned SDK logs its entire answer (including Set-Cookie) on errors.
// Load only this transport with a private console and a bounded axios call.
// Do not patch global console, axios, require.cache, or other Cove transports.
// Encryption, cookie processing, URLs and provider request data stay in the SDK.
export function createPlaylistTransport(timeoutMs = 2500): PlaylistRequest {
  const filename = require.resolve("NeteaseCloudMusicApi/util/request.js");
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  const scopedRequire = (name: string) => {
    if (name !== "axios") return localRequire(name);
    const axios = localRequire("axios").default;
    return {
      default: (settings: Record<string, unknown>) => axios({
        ...settings, timeout: timeoutMs, signal: AbortSignal.timeout(timeoutMs),
      }),
    };
  };
  compileFunction(readFileSync(filename, "utf8"),
    ["require", "module", "exports", "__filename", "__dirname", "console"],
    { filename },
  )(scopedRequire, module, module.exports, filename, dirname(filename), { log: () => {} });
  return module.exports as PlaylistRequest;
}

let transport: PlaylistRequest | undefined;
export const playlistRequest: PlaylistRequest = (uri, data, options) =>
  (transport ??= createPlaylistTransport())(uri, data, options);
