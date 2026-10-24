from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/client.ts');s=p.read_text(encoding='utf-8');s="import { mkdirSync, writeFileSync } from 'node:fs';\nimport { randomUUID } from 'node:crypto';\nimport { join } from 'node:path';\n"+s
s=s.replace('public readonly upstreamMessage?: string)', 'public readonly upstreamMessage?: string, public readonly verificationRef?: string)')
s=s.replace("throw new EnhancedError('UPSTREAM_' + (Number(data.code) || response.status),response.status,message||undefined);", """let verificationRef:string|undefined;
        const challenge=data.verifyId?data:data.data?.verifyId?data.data:undefined;
        if(challenge?.verifyId && challenge.verifyType!==undefined && challenge.verifyToken && challenge.params){
          try {const params=typeof challenge.params==='string'?JSON.parse(challenge.params):challenge.params;
            if(params.event_id && params.sign){const folder=process.env.ENHANCED_VERIFICATION_DIR??'/var/lib/cove-enhanced/verifications';mkdirSync(folder,{recursive:true,mode:0o700});verificationRef=randomUUID();writeFileSync(join(folder,verificationRef+'.json'),JSON.stringify({createdAt:new Date().toISOString(),verifyId:challenge.verifyId,verifyType:challenge.verifyType,verifyToken:challenge.verifyToken,params:{event_id:params.event_id,sign:params.sign}}),{mode:0o600,flag:'wx'});}
          }catch{verificationRef=undefined;}
        }
        throw new EnhancedError('UPSTREAM_' + (Number(data.code) || response.status),response.status,message||undefined,verificationRef);""")
p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8').replace('upstreamMessage:e.upstreamMessage}', 'upstreamMessage:e.upstreamMessage,...(e.verificationRef?{verificationRef:e.verificationRef,verificationRequired:true}:{})}');p.write_text(s,encoding='utf-8')
