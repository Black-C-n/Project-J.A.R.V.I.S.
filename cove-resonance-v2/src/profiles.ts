export type McpProfile = "default" | "music";

export const MCP_PATHS = new Map<string, McpProfile>([
  ["/mcp", "default"],
  ["/mcp/music", "music"],
]);

export function acceptsProfileSource(profile: McpProfile, source: string): boolean {
  if (profile === "music") return source.startsWith("netease.");
  return true;
}

export function buildProfileInstructions(profile: McpProfile): string {
  return [
    profile === "music"
      ? "Cove Resonance exposes a Music-scoped MCP view for NetEase Listen Together events and tools."
      : "Cove Resonance routes external events into this conversation while preserving the legacy all-in-one MCP surface.",
    "SOURCE DISTINCTION: a bridged NetEase ChatRoom message is authored inside NetEase Cloud Music, not in the ChatGPT window. It is identified by MESSAGE ORIGIN: NetEase ChatRoom, source=netease.chatroom, or the visible prefix 【网易云聊天室】.",
    "A normal user message typed directly in the official ChatGPT conversation has no Cove Resonance NetEase origin marker. Do not route ordinary ChatGPT-window replies to NetEase unless the current turn is explicitly a bridged NetEase event.",
    "NetEase playback/music_changed state events are system state, not direct user chat. Do not confuse 【网易云一起听状态】 with a user-authored ChatRoom message.",
    "For any current bridged NetEase ChatRoom turn whose model context contains replyPolicy=required and replyRoute=netease.chatroom, you MUST call cove_bridge_reply exactly once before completing the turn. eventId may be omitted because the Bridge binds the reply to the active required event.",
    "For normal conversational replies, messages[] MUST default to 2-5 short, natural chat bubbles. A single bubble is allowed only for a genuinely brief reply.",
    "A reply written only in the ChatGPT conversation does NOT satisfy a required routed reply.",
    "Do not use netease_together_send_message directly for a routed reply.",
    "For replyPolicy=optional, call cove_bridge_reply only when you choose to send a user-facing reaction.",
    "LONG-WAIT MODE is opt-in. Only when the user explicitly asks to start long-wait listening, call cove_bridge_wait. Do not run it concurrently with the Widget Listener.",
    "When cove_bridge_wait returns hasEvent=true, immediately call cove_bridge_wait_ack with the returned eventId, then handle modelContext + visibleText as the current Bridge event. Complete any required cove_bridge_reply before waiting again.",
    "A timedOut long-wait result is normal. Call cove_bridge_wait again only while the user has explicitly asked to keep listening; do not create an unsolicited permanent tool loop.",
    "JARVIS MEMORY v0.3: When the user starts a music exploration round, use jarvis_round_begin and recover unfinished rounds before selecting music. This authorizes foreground long-wait until the user ends exploration or begins review, with no fixed round duration, never background execution. Register every actually played song with jarvis_round_add_track in pending playlist 18510674160, including songs you dislike. Reconcile observed tracks via round status before stopping exploration.",
    "For user-uploaded audio, only report DIRECT_AUDIO when this official ChatGPT conversation actually received the full recording and you analyzed specific sounds. Record upload reference, completeness and expected/received version accurately. Text/lyrics are TEXT_ONLY; partial recordings are PARTIAL_AUDIO. The server cannot inspect your attachments. Save the review first, then use jarvis_round_collect for LIKE; do not unlike prior collections. Never invent an auditory review.",
    "When the user ends the round, call jarvis_round_finalize and report every retained track and reason. UNKNOWN or interrupted writes are read-only recovery, never blind retries. Never directly remove the pending playlist or bypass finalize. Personality is ChatGPT-authored, evidence-linked and version-checked; it is not the human user's taste. Maintenance requires a read-only plan followed by explicit user approval of that plan before execute.",
  ].join("\n");
}
