import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { EnhancedClient, EnhancedError, type Json } from './client.js';
import { configInt, toolResult, responseBytes } from './compact.js';
import { operations } from './operations.js';
import { Explorer, readSchema } from './reader.js';
import { Writer, writeSchemas, mutationSchema } from './writer.js';
let runtime:{explorer:Explorer;writer:Writer}|undefined;
export function enhancedCookie():string {const file=process.env.ENHANCED_COOKIE_FILE;if(!file)return process.env.NETEASE_COOKIE??'';const value=readFileSync(file,'utf8').trim();if(!/(?:^|;)\s*MUSIC_U=[^;\s]+/.test(value))throw new EnhancedError('INVALID_ENHANCED_SESSION_FILE');return value;}
function defaults(){if(!runtime){const client=new EnhancedClient(enhancedCookie());runtime={explorer:new Explorer(client),writer:new Writer(client)};}return runtime;}
async function safe(f:()=>Promise<Json>){try{const data=await f();if(responseBytes(data)>configInt('ENHANCED_MAX_BYTES',6000,1024,16384))return toolResult({status:'LIMIT',reason:'RESPONSE_BUDGET_REACHED_REQUEST_SMALLER_PAGE_OR_DETAIL'});return toolResult(data);}catch(e){return toolResult({status:'FAILED',reason:e instanceof EnhancedError?e.code:e instanceof z.ZodError?'INVALID_PARAMETERS_USE_CATALOG':'VALIDATION_OR_OPERATION_FAILED'});}}
export function registerEnhancedTools(server:McpServer, injected?:{explorer:Explorer;writer:Writer}){
 if(!injected&&process.env.ENHANCED_ENABLED!=='true')return;
 const {explorer,writer}=injected??defaults();
 server.registerTool('netease_enhanced_catalog',{
  description:'Discover compact Enhanced actions and exact parameter schemas on demand. Existing Cove song search, playlist creation/tracks, listening history and daily recommendations remain unchanged. Read results are evidence from metadata, never proof of listening. No automatic memory writes. Groups: explore, comments, events, social, account, write.',
  inputSchema:{group:z.enum(['explore','comments','events','social','account','write']).optional(),action:z.string().max(60).optional(),offset:z.number().int().min(0).default(0),limit:z.number().int().min(1).max(10).default(5)},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
 },async({group,action,offset,limit})=>safe(async()=>{
  if(!group)return {groups:['explore','comments','events','social','account','write'],writesEnabled:process.env.ENHANCED_WRITES_ENABLED==='true',defaults:{limit:5,maxBytes:configInt('ENHANCED_MAX_BYTES',6000,1024,16384)},limits:{items:configInt('ENHANCED_MAX_ITEMS',10,1,20)},usage:'Select group and action to retrieve its params schema. Pass params to the matching group tool. Repeat identical action/params/limit/detail with page. Long texts use textOffset/textLimit. Mutations require requestId; status uses same requestId and action=status. UNKNOWN must never be retried.',unsupported:['direct event lookup: bounded user page fallback','historical annual reports only 2017–2023']};
  const entries=group==='write'?Object.entries(writeSchemas):Object.entries(operations).filter(([k])=>k.startsWith(group+'.')).map(([k,v])=>[k.slice(group.length+1),v.schema] as const);
  if(action){const item=entries.find(([name])=>name===action);if(!item)return {status:'NOT_FOUND'};return {group,action,paramsSchema:z.toJSONSchema(item[1]),note:operations[group+'.'+action]?.note??null};}
  const size=Math.min(limit,10);return {group,actions:entries.slice(offset,offset+size).map(([name])=>name),nextOffset:offset+size<entries.length?offset+size:null,total:entries.length};
 }));
 for(const group of ['explore','comments','events','social','account'])server.registerTool('netease_enhanced_'+group,{
  description:group==='comments'?'Read music discussions: list, thread, mine, replies. Prefer thread with exact commentId and resource target for ongoing discussion. Default excerpts; detail=true and textOffset/textLimit for complete comment chunks. Get exact params from netease_enhanced_catalog.':`Read ${group} using allowlisted actions. Discover action/params with netease_enhanced_catalog. Bounded pages default 5; optional detail and text chunks. Never writes SQLite.`,
  inputSchema:readSchema.shape,annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:true},
 },async args=>safe(()=>explorer.read(group,args)));
 server.registerTool('netease_enhanced_write',{
  description:'Explicit music account actions; discover exact params in catalog group=write. Distinct comment, reply, comment_like, publish actions. Initially disabled. Durable requestId/content dedupe; conservative rate limits. SUCCESS means verified; UNKNOWN forbids retries: use action=status then read-only queries. Delete/overwrite require matching confirmId and ownership. No private messages, payments or background automation.',
  inputSchema:mutationSchema.shape,annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:true,idempotentHint:true},
 },async args=>safe(()=>writer.run(args)));
}
