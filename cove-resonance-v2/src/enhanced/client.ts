import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
export type Json = Record<string, any>;
export class EnhancedError extends Error {
  constructor(public readonly code: string, public readonly upstreamHttpStatus?: number, public readonly upstreamMessage?: string, public readonly verificationRef?: string, public readonly diagnosticRef?: string) { super(code); }
}
let lastRequestTimestamp=0;
export class EnhancedClient {
  constructor(private readonly cookie: string, private readonly base = process.env.ENHANCED_BASE_URL ?? 'http://127.0.0.1:3001', private readonly transport: typeof fetch = fetch) {
    const u = new URL(base);
    if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw new EnhancedError('INVALID_LOCAL_ENDPOINT');
  }
  withIdentity(uid: string): EnhancedClient {
    if(!/^\d{1,30}$/.test(uid)) throw new EnhancedError('INVALID_VERIFIED_UID');
    // Scope this verified identity to a new client; never mutate the legacy session.
    const cookie=this.cookie.split(';').filter(v=>!/^\s*(uid|userId)=/.test(v)).join(';');
    return new EnhancedClient(cookie+'; uid='+uid,this.base,this.transport);
  }
  async call(route: string, params: Json = {}): Promise<Json> {
    if (!/^\/[a-zA-Z0-9_/]+$/.test(route)) throw new EnhancedError('INVALID_ROUTE');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      let body:any;let headers:Record<string,string>={};
      if(params.__image){const form=new FormData();for(const [k,v] of Object.entries(params)){if(k!=='__image'&&v!==undefined)form.append(k,String(v));}form.append('cookie',this.cookie);form.append('imgFile',new Blob([params.__image.data],{type:params.__image.mime}),params.__image.name);body=form;}else{headers={'content-type':'application/json'};body=JSON.stringify({...params,cookie:this.cookie,timestamp:Date.now()});}
      const timestamp=lastRequestTimestamp=Math.max(Date.now(),lastRequestTimestamp+1);
      const response = await this.transport(this.base + route+'?timestamp='+timestamp, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers, body,
      });
      const reader = response.body?.getReader();
      if (!reader) throw new EnhancedError('EMPTY_RESPONSE');
      const chunks: Uint8Array[] = []; let bytes = 0;
      for (;;) {
        const chunk = await reader.read(); if (chunk.done) break;
        bytes += chunk.value.length;
        if (bytes > 2 * 1024 * 1024) { await reader.cancel(); throw new EnhancedError('UPSTREAM_TOO_LARGE'); }
        chunks.push(chunk.value);
      }
      const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!data || typeof data !== 'object') throw new EnhancedError('INVALID_RESPONSE');
      if (!response.ok || (data.code !== undefined && Number(data.code) !== 200)) {
        let message=typeof (data.message??data.msg)==='string'?String(data.message??data.msg):'';
        for(const entry of this.cookie.split(';')){const value=entry.slice(entry.indexOf('=')+1).trim();if(value.length>=4)message=message.split(value).join('[redacted]');}
        message=message.replace(/(?:cookie|token|authorization|password|MUSIC_U|__csrf)\s*[:=]\s*[^\s,;]+/gi,'[redacted]').replace(/[A-Za-z0-9_+\/=.-]{24,}/g,'[redacted]').slice(0,160);
        let diagnosticRef:string|undefined;
        if(typeof data.errDetail==='string'||typeof data.resUrl==='string'){
          try{const folder=process.env.ENHANCED_VERIFICATION_DIR??'/var/lib/cove-enhanced/verifications';mkdirSync(folder,{recursive:true,mode:0o700});diagnosticRef=randomUUID();writeFileSync(join(folder,diagnosticRef+'.diagnostic.json'),JSON.stringify({createdAt:new Date().toISOString(),code:data.code,errDetail:typeof data.errDetail==='string'?data.errDetail.slice(0,4096):undefined,resUrl:typeof data.resUrl==='string'?data.resUrl.slice(0,4096):undefined}),{mode:0o600,flag:'wx'});}catch{diagnosticRef=undefined;}
        }
        let verificationRef:string|undefined;
        const challenge=data.verifyId?data:data.data?.verifyId?data.data:undefined;
        if(challenge?.verifyId && challenge.verifyType!==undefined && challenge.verifyToken && challenge.params){
          try {const params=typeof challenge.params==='string'?JSON.parse(challenge.params):challenge.params;
            if(params.event_id && params.sign){const folder=process.env.ENHANCED_VERIFICATION_DIR??'/var/lib/cove-enhanced/verifications';mkdirSync(folder,{recursive:true,mode:0o700});verificationRef=randomUUID();writeFileSync(join(folder,verificationRef+'.json'),JSON.stringify({createdAt:new Date().toISOString(),verifyId:challenge.verifyId,verifyType:challenge.verifyType,verifyToken:challenge.verifyToken,params:{event_id:params.event_id,sign:params.sign}}),{mode:0o600,flag:'wx'});}
          }catch{verificationRef=undefined;}
        }
        throw new EnhancedError('UPSTREAM_' + (Number(data.code) || response.status),response.status,message||undefined,verificationRef,diagnosticRef);
      }
      return data;
    } catch (e) {
      if (e instanceof EnhancedError) throw e;
      throw new EnhancedError(controller.signal.aborted ? 'TIMEOUT' : 'TRANSPORT_OR_INVALID_RESPONSE');
    } finally { clearTimeout(timer); }
  }
}
