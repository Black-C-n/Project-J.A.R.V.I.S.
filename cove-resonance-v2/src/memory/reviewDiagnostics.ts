import { randomUUID } from 'node:crypto';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { reviewInput } from './rounds.js';
import { memoryFailure } from './registerTools.js';

/** Never log arguments, raw error messages, credentials or attachment references. */
export function memoryDiagnostic(error:unknown, tool:string) {
 const error_id=randomUUID(),code=memoryFailure(error);
 // Keep internal call locations, excluding the message and arbitrary function names.
 const stack=error instanceof Error ? (error.stack??'').split('\n').slice(1)
  .map(line=>line.match(/(?:[/\\])([A-Za-z0-9_.-]+\.[cm]?[jt]s:\d+:\d+)\)?$/)?.[1])
  .filter(Boolean).slice(0,16):[];
 console.error(JSON.stringify({event:'jarvis_memory_error',tool,error_id,code,stack}));
 return {code,error_id};
}

/** SDK input validation runs before the tool handler: preserve a safe envelope here. */
export function attachReviewValidation(transport:Transport):void {
 const receive=transport.onmessage;
 transport.onmessage=(message,extra)=>{
  if('method' in message && message.method==='tools/call' && 'id' in message &&
    message.params?.name==='jarvis_memory_record_audio_review') {
   const parsed=reviewInput.safeParse(message.params.arguments);
   if(!parsed.success) {
    const error_id=randomUUID();
    const fields=parsed.error.issues.map(issue=>({
     field:typeof issue.path[0]==='string' && issue.path[0] in reviewInput.shape ? issue.path[0] : '$',
     code:issue.code,
    }));
    const error={code:'INVALID_INPUT',error_id,fields};
    console.error(JSON.stringify({event:'jarvis_review_validation',...error}));
    const result={ok:false,data:null,error};
    void transport.send({jsonrpc:'2.0',id:message.id,result:{isError:true,structuredContent:result,
     content:[{type:'text',text:JSON.stringify(result)}]}},{relatedRequestId:message.id})
     .catch(e=>memoryDiagnostic(e,'review_validation_response'));
    return;
   }
   console.info(JSON.stringify({event:'jarvis_review_input_validated'}));
  }
  receive?.(message,extra);
 };
}
