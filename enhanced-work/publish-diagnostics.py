from pathlib import Path
p=Path('cove-resonance-v2/src/enhanced/client.ts');s=p.read_text(encoding='utf-8');s=s.replace('constructor(public readonly code: string) { super(code); }','constructor(public readonly code: string, public readonly upstreamHttpStatus?: number, public readonly upstreamMessage?: string) { super(code); }')
s=s.replace("throw new EnhancedError('UPSTREAM_' + (Number(data.code) || response.status));", """{
        let message=typeof (data.message??data.msg)==='string'?String(data.message??data.msg):'';
        for(const entry of this.cookie.split(';')){const value=entry.slice(entry.indexOf('=')+1).trim();if(value.length>=4)message=message.split(value).join('[redacted]');}
        message=message.replace(/(?:cookie|token|authorization|password|MUSIC_U|__csrf)\\s*[:=]\\s*[^\\s,;]+/gi,'[redacted]').replace(/[A-Za-z0-9_+\\/=.-]{24,}/g,'[redacted]').slice(0,160);
        throw new EnhancedError('UPSTREAM_' + (Number(data.code) || response.status),response.status,message||undefined);
      }""")
p.write_text(s,encoding='utf-8')
p=Path('cove-resonance-v2/src/enhanced/writer.ts');s=p.read_text(encoding='utf-8').replace("reason:code,retryAllowed:false};}","reason:code,retryAllowed:false,...(e instanceof EnhancedError?{upstreamHttpStatus:e.upstreamHttpStatus,upstreamMessage:e.upstreamMessage}:{})};}");p.write_text(s,encoding='utf-8')
p=Path('enhanced-work/bootstrap.cjs');s=p.read_text(encoding='utf-8').replace("const axios = require('axios').default;","require('./util/apicache').options({enabled:false});\nconst axios = require('axios').default;");p.write_text(s,encoding='utf-8')
