import { createHash, randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';

const knownTools=new Set(['jarvis_memory_record_audio_review','jarvis_memory_get_audio_review',
 'jarvis_round_get_status','jarvis_memory_health']);
const knownMethods=new Set(['initialize','tools/list','tools/call','notifications/initialized','ping']);
const protocolErrors=new Map([
 ['Parse error: Invalid JSON','INVALID_JSON'],
 ['Parse error: Invalid JSON-RPC message','INVALID_JSONRPC'],
 ['Not Acceptable: Client must accept both application/json and text/event-stream','INVALID_ACCEPT'],
 ['Unsupported Media Type: Content-Type must be application/json','INVALID_CONTENT_TYPE'],
 ['Bad Request: Mcp-Session-Id header is required','SESSION_ID_REQUIRED'],
 ['Bad Request: Server not initialized','NOT_INITIALIZED'],
 ['Session not found','SESSION_NOT_FOUND'],
]);

/** Metadata only. Never log bodies, headers, RPC IDs, error messages or tool output. */
export function mcpRequestDiagnostic(res:ServerResponse,profile:string,method:string) {
 const trace_id=randomUUID();
 const log=(phase:string,data:Record<string,unknown>={})=>console.info(JSON.stringify({event:'cove_mcp_request',trace_id,profile,phase,...data}));
 log('http_received',{method});
 res.once('finish',()=>log('http_finished',{status:res.statusCode}));
 return {log,attach(transport:Transport){
  const receive=transport.onmessage,fail=transport.onerror,send=transport.send.bind(transport);
  transport.onmessage=(message,extra)=>{
   if('method' in message){
    const name=message.method==='tools/call'?message.params?.name:undefined;
    log('rpc_received',{method:knownMethods.has(message.method)?message.method:'OTHER',
     ...(typeof name==='string'?{tool:knownTools.has(name)?name:'OTHER',tool_hash:createHash('sha256').update(name).digest('hex').slice(0,16)}:{})});
   }
   receive?.(message,extra);
  };
  transport.onerror=error=>{
   log('transport_error',{code:protocolErrors.get(error.message)??
    (error.message.startsWith('Bad Request: Unsupported protocol version:')?'UNSUPPORTED_PROTOCOL_VERSION':'TRANSPORT_ERROR')});
   fail?.(error);
  };
  transport.send=async(message,options)=>{
   if('result' in message)log('rpc_result',{isError:message.result.isError===true});
   else if('error' in message)log('rpc_error',{code:message.error.code});
   return send(message,options);
  };
 }};
}
