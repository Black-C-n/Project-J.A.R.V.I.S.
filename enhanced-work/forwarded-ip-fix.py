from pathlib import Path
p=Path('enhanced-work/bootstrap.cjs');s=p.read_text(encoding='utf-8');old="require.cache[requestPath].exports = (uri, data, options = {}) => request(uri, data, {...options, timeout:12000, neapiRetried:true});"
new="""function normalizeForwardedIp(ip) {
  return !ip || ip==='::1' || /^(?:127\\.|::ffff:127\\.)/.test(ip) ? '' : ip;
}
require.cache[requestPath].exports = (uri, data, options = {}) => request(uri, data, {...options, ip:normalizeForwardedIp(options.ip), timeout:12000, neapiRetried:true});"""
assert old in s;s=s.replace(old,new);p.write_text(s,encoding='utf-8');Path('cove-resonance-v2/ops/enhanced-bootstrap.cjs').write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/client.ts');s=p.read_text(encoding='utf-8').replace('public readonly verificationRef?: string)', 'public readonly verificationRef?: string, public readonly diagnosticRef?: string)')
s=s.replace("let verificationRef:string|undefined;", """let diagnosticRef:string|undefined;
        if(typeof data.errDetail==='string'||typeof data.resUrl==='string'){
          try{const folder=process.env.ENHANCED_VERIFICATION_DIR??'/var/lib/cove-enhanced/verifications';mkdirSync(folder,{recursive:true,mode:0o700});diagnosticRef=randomUUID();writeFileSync(join(folder,diagnosticRef+'.diagnostic.json'),JSON.stringify({createdAt:new Date().toISOString(),code:data.code,errDetail:typeof data.errDetail==='string'?data.errDetail.slice(0,4096):undefined,resUrl:typeof data.resUrl==='string'?data.resUrl.slice(0,4096):undefined}),{mode:0o600,flag:'wx'});}catch{diagnosticRef=undefined;}
        }
        let verificationRef:string|undefined;""")
s=s.replace('message||undefined,verificationRef);','message||undefined,verificationRef,diagnosticRef);');p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8').replace('upstreamMessage:e.upstreamMessage,','upstreamMessage:e.upstreamMessage,...(e.diagnosticRef?{diagnosticRef:e.diagnosticRef}:{}),');p.write_text(s,encoding='utf-8')
