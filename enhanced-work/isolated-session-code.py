from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/register.ts');s=p.read_text(encoding='utf-8');s="import { readFileSync } from 'node:fs';\n"+s;s=s.replace('function defaults(){if(!runtime){const client=new EnhancedClient(process.env.NETEASE_COOKIE??\'\');',"export function enhancedCookie():string {const file=process.env.ENHANCED_COOKIE_FILE;if(!file)return process.env.NETEASE_COOKIE??'';const value=readFileSync(file,'utf8').trim();if(!/(?:^|;)\\s*MUSIC_U=[^;\\s]+/.test(value))throw new EnhancedError('INVALID_ENHANCED_SESSION_FILE');return value;}\nfunction defaults(){if(!runtime){const client=new EnhancedClient(enhancedCookie());")
p.write_text(s,encoding='utf-8')
p=Path('enhanced-work/bootstrap.cjs');s=p.read_text(encoding='utf-8');s=s.replace("// Disable upstream's implicit neapi replay", """// Keep the independently authenticated Enhanced device stable across restarts.
if(process.env.ENHANCED_COOKIE_FILE){
 const context=fs.readFileSync(process.env.ENHANCED_COOKIE_FILE,'utf8');
 const match=context.match(/(?:^|;)\\s*deviceId=([^;]+)/);
 if(!match)throw new Error('Enhanced device context is missing');
 const deviceId=match[1].trim();
 require('./util/index').generateDeviceId=()=>deviceId;
 global.deviceId=deviceId;
}
// Disable upstream's implicit neapi replay""");p.write_text(s,encoding='utf-8');Path('cove-resonance-v2/ops/enhanced-bootstrap.cjs').write_text(s,encoding='utf-8')
