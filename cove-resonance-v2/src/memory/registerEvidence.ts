import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { configuredEvidence } from "./playbackEvidence.js";

export function registerEvidenceTool(server:McpServer):void {
  server.registerTool("jarvis_memory_summary_inputs",{
    description:"Read up to five incrementally archived initial EVALUATE reasons with source IDs and hashes. These are unclassified source inputs, not verified preferences or generated personality. Use next_cursor for bounded pagination.",
    inputSchema:{after:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0)},
    annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:true},
  },async({after})=>{
    try{const data=configuredEvidence().summaryInputs(after);return{structuredContent:data,content:[{type:"text" as const,text:JSON.stringify(data)}]};}
    catch{return{isError:true,content:[{type:"text" as const,text:"SUMMARY_INPUTS_UNAVAILABLE"}]};}
  });
  server.registerTool("jarvis_memory_playback_evidence",{
    description:"Read up to five playback sessions and collection operations. Song switches count as completed playback by policy. Collection requires no playback proof or manual grant; previous writes remain non-replayable.",
    inputSchema:{songId:z.string().regex(/^\d{1,40}$/)},
    annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:true},
  },async({songId})=>{
    try {const data=configuredEvidence().inspect(songId);return{structuredContent:data,content:[{type:"text" as const,text:JSON.stringify(data)}]};}
    catch{return{isError:true,content:[{type:"text" as const,text:"PLAYBACK_RECORDS_UNAVAILABLE"}]};}
  });
}
