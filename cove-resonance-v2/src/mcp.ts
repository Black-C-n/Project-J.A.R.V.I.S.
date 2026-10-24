import { registerEnhancedTools } from "./enhanced/register.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerMemoryTools } from "./memory/registerTools.js";
import { registerV03Tools } from "./memory/registerV03.js";
import { registerEvidenceTool } from "./memory/registerEvidence.js";
import { registerBridgeApp } from "./bridge/registerApp.js";
import { registerBridgeTools } from "./bridge/registerTools.js";
import { registerBridgeWaitTool } from "./bridge/registerWaitTool.js";
import { acceptsProfileSource, buildProfileInstructions, type McpProfile } from "./profiles.js";
import { registerNeteaseAccountTools } from "./netease/accountTools.js";
import { NeteaseClient } from "./netease/client.js";
import { registerNeteaseTogetherTools } from "./netease/registerTogetherTools.js";
import type { PlaybackStateStore } from "./netease/playbackState.js";
import type { TogetherWorker } from "./netease/togetherWorker.js";
import type { InMemoryEventQueue } from "./queue.js";

export { RESOURCE_URI } from "./bridge/registerApp.js";
export type { McpProfile } from "./profiles.js";

export function createMcpServer(
  queue: InMemoryEventQueue,
  playbackState: PlaybackStateStore,
  togetherWorker: TogetherWorker,
  profile: McpProfile = "default",
): McpServer {
  const server = new McpServer(
    { name: profile === "music" ? "cove-resonance-music" : "cove-resonance", version: "0.2.0" },
    { instructions: buildProfileInstructions(profile) },
  );
  const eventFilter = (event: { source: string }) => acceptsProfileSource(profile, event.source);

  const neteaseAccountClient = new NeteaseClient(process.env.NETEASE_COOKIE?.trim() ?? "");
  registerNeteaseAccountTools(server, neteaseAccountClient);
  registerBridgeApp(server);
  registerNeteaseTogetherTools(server, playbackState, togetherWorker, queue, eventFilter);
  registerBridgeTools(server, queue, eventFilter, togetherWorker);
  registerBridgeWaitTool(server, queue, eventFilter);
  registerMemoryTools(server);
  registerEvidenceTool(server);
  registerV03Tools(server, neteaseAccountClient);

  registerEnhancedTools(server);
  return server;
}
