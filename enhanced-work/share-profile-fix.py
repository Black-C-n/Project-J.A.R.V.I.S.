from pathlib import Path
p=Path('enhanced-work/bootstrap.cjs');s=p.read_text(encoding='utf-8');marker="require.cache[requestPath].exports = (uri, data, options = {}) => request(uri, data, {...options, ip:normalizeForwardedIp(options.ip), timeout:12000, neapiRetried:true});"
replacement="""function normalizeShareOptions(uri, options) {
 if(uri!=='/api/share/friends/resource' || options.crypto!=='xeapi' || options.ua)return options;
 const cookie=typeof options.cookie==='object' && options.cookie ? options.cookie : Object.fromEntries(String(options.cookie??'').split(';').filter(v=>v.includes('=')).map(v=>{const i=v.indexOf('=');return [v.slice(0,i).trim(),v.slice(i+1)];}));
 if(cookie.os==='android' && cookie.appver && cookie.osver)return options;
 // Match the UA and key-registration profile already shipped by upstream.
 return {...options,cookie:{...cookie,os:'android',appver:'9.5.61',osver:'12'},ua:'NeteaseMusic/9.5.61.260802021928(9005061);Dalvik/2.1.0 (Linux; U; Android 12; HBN-AL00 Build/cd737a2.0)'};
}
require.cache[requestPath].exports = (uri, data, options = {}) => request(uri, data, {...normalizeShareOptions(uri,options), ip:normalizeForwardedIp(options.ip), timeout:12000, neapiRetried:true});"""
assert marker in s;s=s.replace(marker,replacement);p.write_text(s,encoding='utf-8');Path('cove-resonance-v2/ops/enhanced-bootstrap.cjs').write_text(s,encoding='utf-8')
