import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createGateway} from './gateway.mjs';

const origin = 'https://cove.example.com', password = 'test-only-secret-abcdefghijklmnopqrstuvwxyz';
const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
const verifier = 'v'.repeat(64);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const listen = server => new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const close = server => new Promise(resolve => {server.closeAllConnections();server.close(resolve);});

test('OAuth protects account tools, enforces consent/PKCE/audience, rotates tokens and persists hashed credentials', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cove-gateway-test-')), stateFile = join(dir,'state.json');
  const upstream = http.createServer((req,res) => {res.setHeader('content-type','application/json');res.end(JSON.stringify({ok:true,path:req.url,leakedAuth:!!req.headers.authorization,leakedCookie:!!req.headers.cookie}));});
  await listen(upstream);
  const options = {origin, password, stateFile, upstream:'http://127.0.0.1:'+upstream.address().port};
  let gateway = createGateway(options); await listen(gateway);
  let base = 'http://127.0.0.1:'+gateway.address().port;
  const request = (path, data, headers={}) => fetch(base+path, {method:data?'POST':'GET',headers:data?{'content-type':'application/x-www-form-urlencoded',...headers}:headers,body:data?new URLSearchParams(data):undefined,redirect:'manual'});
  try {
    let response = await request('/mcp'); assert.equal(response.status,401); assert.match(response.headers.get('www-authenticate'),/oauth-protected-resource/);
    assert.equal((await request('/events',{text:'not allowed'})).status,404);
    let metadata = await (await request('/.well-known/oauth-authorization-server')).json(); assert.deepEqual(metadata.code_challenge_methods_supported,['S256']); assert.equal(metadata.issuer,origin);
    const register = data => fetch(base+'/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
    assert.equal((await register({redirect_uris:['https://evil.example/steal']})).status,400);
    response = await register({redirect_uris:[redirect],token_endpoint_auth_method:'none'}); assert.equal(response.status,201);
    const client = (await response.json()).client_id;
    const auth = {client_id:client,redirect_uri:redirect,response_type:'code',code_challenge:challenge,code_challenge_method:'S256',resource:origin,scope:'cove',state:'state-test'};
    assert.equal((await request('/authorize?'+new URLSearchParams({...auth,code_challenge_method:'plain'}))).status,400);
    assert.equal((await request('/authorize?'+new URLSearchParams({...auth,resource:'https://evil.example'}))).status,400);
    response = await request('/authorize?'+new URLSearchParams(auth)); assert.equal(response.status,200);
    const cookie = response.headers.get('set-cookie').split(';')[0]; const html = await response.text(); const consent = /name="consent" value="([^"]+)"/.exec(html)[1];
    assert.equal((await request('/authorize',{consent,password},{origin})).status,403);
    assert.equal((await request('/authorize',{consent,password:'wrong'},{origin,cookie})).status,403);
    response = await request('/authorize',{consent,password},{origin,cookie}); assert.equal(response.status,302);
    const location = new URL(response.headers.get('location')); assert.equal(location.origin,'https://chatgpt.com'); assert.equal(location.searchParams.get('state'),'state-test'); assert.equal(location.searchParams.get('iss'),origin);
    const exchange = {grant_type:'authorization_code',client_id:client,redirect_uri:redirect,code:location.searchParams.get('code'),code_verifier:verifier,resource:origin};
    assert.equal((await request('/token',{...exchange,code_verifier:'x'.repeat(64)})).status,400);
    assert.equal((await request('/token',{...exchange,resource:'https://evil.example'})).status,400);
    response = await request('/token',exchange); assert.equal(response.status,200); const tokens = await response.json();
    assert.equal((await request('/token',exchange)).status,400);
    const authorized = await (await request('/mcp',{jsonrpc:'2.0'},{authorization:'Bearer '+tokens.access_token,cookie:'irrelevant=secret'})).json();
    assert.equal(authorized.ok,true); assert.equal(authorized.leakedAuth,false); assert.equal(authorized.leakedCookie,false);
    assert.equal((await request('/mcp',null,{authorization:'Bearer '+tokens.refresh_token})).status,401);
    const persisted = readFileSync(stateFile,'utf8'); assert.ok(!persisted.includes(tokens.access_token)); assert.ok(!persisted.includes(tokens.refresh_token)); assert.ok(!persisted.includes(password));
    await close(gateway); gateway=createGateway(options); await listen(gateway); base='http://127.0.0.1:'+gateway.address().port;
    assert.equal((await request('/mcp',null,{authorization:'Bearer '+tokens.access_token})).status,200);
    const refresh = {grant_type:'refresh_token',client_id:client,refresh_token:tokens.refresh_token,resource:origin};
    response = await request('/token',refresh); assert.equal(response.status,200); assert.notEqual((await response.json()).refresh_token,tokens.refresh_token);
    assert.equal((await request('/token',refresh)).status,400);
    assert.equal((await request('/mcp',null,{authorization:'Bearer invalid'})).status,401);
  } finally {await close(gateway);await close(upstream);rmSync(dir,{recursive:true,force:true});}
});

test('reject unsafe startup configurations', () => {
  assert.throws(()=>createGateway({origin:'http://example.com',password}),/HTTPS/);
  assert.throws(()=>createGateway({origin,password:'short'}),/secret/);
  assert.throws(()=>createGateway({origin,password,upstream:'http://example.com'}),/loopback/);
});
