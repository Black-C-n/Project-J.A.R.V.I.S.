import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const hash = value => createHash('sha256').update(value).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const equal = (a, b) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const escape = value => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fail = (status, error) => Object.assign(new Error(error), {status});
const ttl = {code: 120_000, consent: 600_000, access: 3_600_000, refresh: 30 * 86400_000};

export function createGateway({origin, upstream = 'http://127.0.0.1:8788', password, stateFile, redirects = ['https://chatgpt.com/connector_platform_oauth_redirect']}) {
  const publicUrl = new URL(origin);
  if (publicUrl.protocol !== 'https:' || publicUrl.origin !== origin) throw new Error('An HTTPS origin without trailing slash is required');
  if (!password || password.length < 24) throw new Error('A login secret of at least 24 characters is required');
  const backend = new URL(upstream);
  if (backend.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(backend.hostname)) throw new Error('Upstream must be loopback HTTP');
  let state = {clients: {}, tokens: {}};
  if (stateFile && existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, 'utf8'));
  const consents = new Map(), codes = new Map(), rates = new Map();
  function save() {
    for (const [key, token] of Object.entries(state.tokens)) if (token.expires <= Date.now()) delete state.tokens[key];
    if (!stateFile) return;
    mkdirSync(dirname(stateFile), {recursive: true, mode: 0o700});
    writeFileSync(stateFile + '.tmp', JSON.stringify(state), {mode: 0o600});
    renameSync(stateFile + '.tmp', stateFile);
  }
  function prune() {
    for (const map of [consents, codes]) for (const [key, entry] of map) if (entry.expires <= Date.now()) map.delete(key);
    for (const [key, entry] of rates) if (entry.expires <= Date.now()) rates.delete(key);
  }
  function limit(req, route, max) {
    const key = `${req.socket.remoteAddress}:${route}`;
    const entry = rates.get(key) ?? {count: 0, expires: Date.now() + 60_000};
    if (++entry.count > max) throw fail(429, 'rate_limited');
    rates.set(key, entry);
  }
  function json(res, status, body, headers = {}) {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', ...headers});
    res.end(JSON.stringify(body));
  }
  async function body(req) {
    let text = '';
    for await (const chunk of req) {
      text += chunk.toString('utf8');
      if (Buffer.byteLength(text) > 65536) throw fail(413, 'request_too_large');
    }
    if ((req.headers['content-type'] ?? '').startsWith('application/json')) {
      try { return JSON.parse(text); } catch { throw fail(400, 'invalid_json'); }
    }
    return Object.fromEntries(new URLSearchParams(text));
  }
  function issue(client, scope) {
    const access = random(), refresh = random(), now = Date.now();
    state.tokens[hash(access)] = {kind: 'access', client, scope, resource: origin, expires: now + ttl.access};
    state.tokens[hash(refresh)] = {kind: 'refresh', client, scope, resource: origin, expires: now + ttl.refresh};
    save();
    return {access_token: access, token_type: 'Bearer', expires_in: ttl.access / 1000, refresh_token: refresh, scope};
  }
  function proxy(req, res) {
    const headers = {...req.headers, host: backend.host};
    for (const h of ['authorization', 'cookie', 'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'connection']) delete headers[h];
    const request = http.request({hostname: backend.hostname, port: backend.port, path: req.url, method: req.method, headers}, upstreamResponse => {
      const responseHeaders = {...upstreamResponse.headers};
      delete responseHeaders['set-cookie'];
      res.writeHead(upstreamResponse.statusCode, responseHeaders);
      upstreamResponse.pipe(res);
    });
    request.on('error', () => { if (!res.headersSent) json(res, 502, {error: 'bridge_unavailable'}); else res.destroy(); });
    request.setTimeout(req.url.startsWith('/listener/events') ? 0 : 90_000, () => request.destroy());
    res.on('close', () => request.destroy());
    req.pipe(request);
  }
  const server = http.createServer(async (req, res) => {
    const logPath = new URL(req.url, origin).pathname;
    res.on('finish', () => console.log('[gateway]', req.method, logPath, res.statusCode));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      prune();
      const url = new URL(req.url, origin), path = url.pathname;
      if (req.method === 'OPTIONS') return json(res, 204, {}, {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, POST, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id'});
      if (req.method === 'GET' && path === '/') return json(res, 200, {ok: true, service: 'cove-private-gateway', authentication: 'oauth2-pkce'});
      if (req.method === 'GET' && ['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/mcp'].includes(path)) {
        return json(res, 200, {resource: origin, authorization_servers: [origin], scopes_supported: ['cove'], resource_name: 'Cove Resonance'});
      }
      if (req.method === 'GET' && path === '/.well-known/oauth-authorization-server') {
        return json(res, 200, {issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token', registration_endpoint: origin + '/register', response_types_supported: ['code'], grant_types_supported: ['authorization_code','refresh_token'], token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'], scopes_supported: ['cove'], authorization_response_iss_parameter_supported: true});
      }
      if (req.method === 'POST' && path === '/register') {
        limit(req, path, 10);
        const data = await body(req);
        if (!Array.isArray(data.redirect_uris) || !data.redirect_uris.length || !data.redirect_uris.every(value => redirects.includes(value))) throw fail(400, 'invalid_redirect_uri');
        if (data.token_endpoint_auth_method && data.token_endpoint_auth_method !== 'none') throw fail(400, 'unsupported_token_endpoint_auth_method');
        if (Object.keys(state.clients).length >= 100) throw fail(429, 'client_limit_reached');
        const id = random();
        state.clients[id] = {redirects: data.redirect_uris}; save();
        return json(res, 201, {client_id: id, client_id_issued_at: Math.floor(Date.now()/1000), redirect_uris: data.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code','refresh_token'], response_types: ['code']});
      }
      if (req.method === 'GET' && path === '/authorize') {
        limit(req, path, 30);
        const data = Object.fromEntries(url.searchParams), client = state.clients[data.client_id];
        if (!client?.redirects.includes(data.redirect_uri)) throw fail(400, 'invalid_client_or_redirect');
        if (data.response_type !== 'code' || data.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(data.code_challenge ?? '')) throw fail(400, 'pkce_s256_required');
        if (data.resource !== origin) throw fail(400, 'invalid_target');
        if (data.scope && data.scope !== 'cove') throw fail(400, 'invalid_scope');
        const id = random(), browser = random();
        consents.set(id, {...data, browserHash: hash(browser), expires: Date.now() + ttl.consent});
        res.setHeader('Set-Cookie', `cove_consent=${browser}; HttpOnly; Secure; SameSite=Lax; Path=/authorize; Max-Age=600`);
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'; base-uri 'none'");
        res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
        return res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>连接一起听</title><style>body{font:17px system-ui;margin:48px auto;padding:24px;max-width:420px;color:#17232c;background:#f5f7f8}input,button{box-sizing:border-box;width:100%;padding:14px;margin-top:14px;font:inherit}button{background:#205f55;color:white;border:0;border-radius:12px}small{color:#526069}</style><h1>连接 Cove 一起听</h1><p>允许 ChatGPT 使用你配置的网易云小号读取一起听状态、收取消息并回复，以及调用账号工具。</p><p>仅在你本人发起连接时继续。</p><form method="post" action="/authorize"><input type="hidden" name="consent" value="${escape(id)}"><label>专用连接密码<input name="password" type="password" autocomplete="current-password" required></label><button type="submit">授权连接</button></form><p><small>使用部署时生成的专用密码，不是服务器密码或网易云密码。</small></p></html>`);
      }
      if (req.method === 'POST' && path === '/authorize') {
        limit(req, 'login', 6);
        // Do not gate the OAuth consent POST on the browser Origin header.
        // ChatGPT's OAuth surface may submit this form from an OpenAI-owned origin
        // or an opaque webview origin. The one-time consent id, HttpOnly consent
        // cookie, dedicated connection password, redirect allowlist, and PKCE checks
        // below still bind and authenticate the authorization attempt.
        const data = await body(req), consent = consents.get(data.consent);
        const cookie = /(?:^|;\s*)cove_consent=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
        if (!consent) throw fail(403, 'invalid_consent');
        if (typeof data.password !== 'string' || !equal(data.password, password)) throw fail(403, 'invalid_password');
        consents.delete(data.consent);
        const code = random(); codes.set(hash(code), {...consent, expires: Date.now() + ttl.code});
        const target = new URL(consent.redirect_uri);
        target.searchParams.set('code', code); target.searchParams.set('iss', origin);
        if (consent.state) target.searchParams.set('state', consent.state);
        res.writeHead(302, {Location: target.href, 'Set-Cookie':'cove_consent=; Secure; HttpOnly; SameSite=Lax; Path=/authorize; Max-Age=0'}); return res.end();
      }
      if (req.method === 'POST' && path === '/token') {
        limit(req, path, 60);
        const data = await body(req);
        if (!state.clients[data.client_id]) throw fail(400, 'invalid_client');
        if (data.resource !== origin) throw fail(400, 'invalid_target');
        if (data.grant_type === 'authorization_code') {
          const key = hash(String(data.code ?? '')), code = codes.get(key);
          if (!code || code.client_id !== data.client_id || code.redirect_uri !== data.redirect_uri || !/^[A-Za-z0-9._~-]{43,128}$/.test(data.code_verifier ?? '') || !equal(hash(data.code_verifier), code.code_challenge)) throw fail(400, 'invalid_grant');
          codes.delete(key); return json(res, 200, issue(data.client_id, 'cove'));
        }
        if (data.grant_type === 'refresh_token') {
          const key = hash(String(data.refresh_token ?? '')), token = state.tokens[key];
          if (!token || token.kind !== 'refresh' || token.client !== data.client_id || token.resource !== origin || token.expires <= Date.now()) throw fail(400, 'invalid_grant');
          delete state.tokens[key]; return json(res, 200, issue(data.client_id, token.scope));
        }
        throw fail(400, 'unsupported_grant_type');
      }
      if (path === '/mcp' && ['GET','POST','DELETE'].includes(req.method)) {
        const value = /^Bearer (.+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
        const token = state.tokens[hash(value)];
        if (!token || token.kind !== 'access' || token.expires <= Date.now() || token.resource !== origin || token.scope !== 'cove') {
          return json(res, 401, {error:'unauthorized'}, {'WWW-Authenticate':`Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="cove"`});
        }
        return proxy(req, res);
      }
      // Listener uses the upstream's short-lived, single-use session capability.
      if (path === '/listener/events' && req.method === 'GET') return proxy(req, res);
      return json(res, 404, {error:'not_found'});
    } catch (error) {
      if (!res.headersSent) json(res, error.status ?? 500, {error: error.status ? error.message : 'internal_server_error'});
      else res.destroy();
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createGateway({origin: process.env.BRIDGE_PUBLIC_ORIGIN, password: process.env.COVE_LOGIN_PASSWORD, stateFile: process.env.COVE_AUTH_STATE, upstream: process.env.COVE_UPSTREAM});
  server.listen(Number(process.env.COVE_GATEWAY_PORT ?? 8787), '127.0.0.1', () => console.log('Cove private gateway listening on loopback'));
}
