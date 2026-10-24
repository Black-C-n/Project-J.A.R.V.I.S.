const fs = require('fs'), path = require('path');
const anon = path.join(require('os').tmpdir(), 'anonymous_token');
if (!fs.existsSync(anon)) fs.writeFileSync(anon, '', {mode:0o600});
// Standalone service bootstrap: isolate upstream noisy/error logging from credentials.
for (const method of ['log','info','warn','error','debug']) console[method] = () => {};
process.on('uncaughtException', () => process.exit(1));
process.on('unhandledRejection', () => process.exit(1));
require('./util/apicache').options({enabled:false});
const axios = require('axios').default;
axios.defaults.timeout = 12000;
axios.defaults.maxRedirects = 0;
// Keep the independently authenticated Enhanced device stable across restarts.
if(process.env.ENHANCED_COOKIE_FILE){
 const context=fs.readFileSync(process.env.ENHANCED_COOKIE_FILE,'utf8');
 const match=context.match(/(?:^|;)\s*deviceId=([^;]+)/);
 if(!match)throw new Error('Enhanced device context is missing');
 const deviceId=match[1].trim();
 require('./util/index').generateDeviceId=()=>deviceId;
 global.deviceId=deviceId;
}
// Disable upstream's implicit neapi replay even if a future route selects it.
const requestPath = require.resolve('./util/request');
const request = require(requestPath);
function normalizeForwardedIp(ip) {
  return !ip || ip==='::1' || /^(?:127\.|::ffff:127\.)/.test(ip) ? '' : ip;
}
function normalizeShareOptions(uri, options) {
 if(uri!=='/api/share/friends/resource' || options.crypto!=='xeapi' || options.ua)return options;
 const cookie=typeof options.cookie==='object' && options.cookie ? options.cookie : Object.fromEntries(String(options.cookie??'').split(';').filter(v=>v.includes('=')).map(v=>{const i=v.indexOf('=');return [v.slice(0,i).trim(),v.slice(i+1)];}));
 if(cookie.os==='android' && cookie.appver && cookie.osver)return options;
 // Match the UA and key-registration profile already shipped by upstream.
 return {...options,cookie:{...cookie,os:'android',appver:'9.5.61',osver:'12'},ua:'NeteaseMusic/9.5.61.260802021928(9005061);Dalvik/2.1.0 (Linux; U; Android 12; HBN-AL00 Build/cd737a2.0)'};
}
async function prepareShareToken(uri, options, getToken) {
 if(uri!=='/api/share/friends/resource' || options.crypto!=='xeapi')return options;
 const token=await getToken();
 if(typeof token!=='string' || !token.trim() || /^[a-f0-9]{32}$/i.test(token))throw new Error('SHARE_BUSINESS_TOKEN_UNAVAILABLE');
 // /v3/b response field is WM_TID; share needs the SDK business token.
 // Disable request.js token replacement so it preserves the prepared header.
 return {...options,checkToken:false,headers:{...options.headers,'X-antiCheatToken':token}};
}
require.cache[requestPath].exports = async (uri, data, options = {}) => {
 const prepared=await prepareShareToken(uri,normalizeShareOptions(uri,options),()=>require('./module/register_checktoken_v2').getToken());
 return request(uri,data,{...prepared,ip:normalizeForwardedIp(options.ip),timeout:12000,neapiRetried:true});
};
async function start() {
 await require('./generateConfig')();
 const app = await require('./server').serveNcmApi({port:3001,host:'127.0.0.1',checkVersion:false});
 app.server.requestTimeout=20000;
 app.server.headersTimeout=10000;
 app.server.keepAliveTimeout=5000;
}
start();
