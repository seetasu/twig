'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { shell, app } = require('electron');
const { DATA_DIR, atomicWrite, readJson } = require('./common');
const network = require('./network');
const keychain = require('./keychain');

// 官方端点，来自 https://auth.openai.com/.well-known/openid-configuration 与 SIWC 文档（2026-12-08 核验）。
const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = ISSUER + '/api/accounts/authorize';
const TOKEN_URL = ISSUER + '/api/accounts/oauth/token';
const REVOKE_URL = ISSUER + '/api/accounts/oauth/revoke';
const JWKS_URL = ISSUER + '/.well-known/jwks.json';
const RESOURCE = 'https://api.openai.com/v1';
const MODEL_URL = RESOURCE + '/models';
const RESPONSES_URL = RESOURCE + '/responses';
const SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const AGENT_NAME = 'Twig';
const CALLBACK_PATH = '/auth/callback';
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

const INDEX_FILE = path.join(DATA_DIR, 'accounts.json');
const HOST_FILE = path.join(DATA_DIR, 'host-id');

let pendingLogin = null;
let refreshQueue = Promise.resolve();
let authEpoch = 0;
const refreshControllers = new Set();
let jwksCache = null;
let modelsCache = null;
let lastLoginError = '';
let signoutTask = null;
// 状态轮询只查内存，不访问 Keychain；失败结果同样缓存。
const credentialCache = new Map();
let credentialReadFailed = false;
const invalidCredentials = new Set();

function getHostId() {
  let value = '';
  try { value = fs.readFileSync(HOST_FILE, 'utf8').trim(); } catch (_) { /* 首次运行 */ }
  if (!/^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    // 稳定、不可识别的主机标识；首次登录前生成并持久化，重启/再次登录均复用。
    value = 'urn:uuid:' + crypto.randomUUID();
    atomicWrite(HOST_FILE, value + '\n', 0o600);
  }
  return value;
}

function loadIndex() {
  const data = readJson(INDEX_FILE, null);
  if (!data || !Array.isArray(data.accounts)) return { activeKey: '', accounts: [] };
  return data;
}

function saveIndex(index) {
  atomicWrite(INDEX_FILE, JSON.stringify(index, null, 2) + '\n', 0o600);
}

function activeAccount() {
  const index = loadIndex();
  return index.accounts.find((item) => item.key === index.activeKey) || null;
}

function credential(account) {
  return account ? credentialCache.get(account.key) || null : null;
}
let credentialError = '';
let credentialErrorCode = '';
let unlockTask = null;
function unlockCredential() {
  if (unlockTask) return unlockTask;
  const account = activeAccount();
  if (!account) return Promise.resolve(status());
  const epoch = authEpoch;
  const task = (async () => {
    credentialError = ''; credentialErrorCode = '';
    try {
      const record = await keychain.load(account.key);
      if (epoch !== authEpoch || activeAccount()?.key !== account.key) return status();
      credentialCache.set(account.key, record);
      credentialReadFailed = false;
    } catch (error) {
      if (epoch !== authEpoch || activeAccount()?.key !== account.key) return status();
      credentialCache.set(account.key, null);
      credentialReadFailed = true;
      credentialError = error.message;
      credentialErrorCode = error.code || 'keychain_format';
    }
    return status();
  })();
  unlockTask = task;
  task.finally(() => { if (unlockTask === task) unlockTask = null; });
  return task;
}

async function saveCredential(subject, clientId, record) {
  const key = await keychain.save(subject, clientId, record);
  credentialReadFailed = false;
  invalidCredentials.delete(key);
  credentialCache.set(key, record);
  return key;
}

function scopesOf(record) {
  return Array.isArray(record && record.scopes) ? record.scopes.filter(Boolean) : [];
}

function hasDirectScope(record) {
  return scopesOf(record).includes('chatgpt.tokens.use.direct');
}

function isUsable(record) {
  if (!record || !record.access_token) return false;
  const expiresAt = Number(record.saved_at || 0) + Number(record.expires_in || 0) * 1000;
  return Date.now() < expiresAt - 60 * 1000;
}

function updatePlanFlag(account, planEnabled) {
  if (!account) return;
  const index = loadIndex();
  const entry = index.accounts.find((item) => item.key === account.key);
  if (!entry) return;
  entry.planEnabled = !!planEnabled;
  saveIndex(index);
}

async function clearCredential(account) {
  if (!account) return;
  // 删除失败必须向上抛出：钥匙串里仍有凭证时不能假装已退出。
  await keychain.remove(account.key);
  credentialCache.delete(account.key);
  const index = loadIndex();
  const entry = index.accounts.find((item) => item.key === account.key);
  if (entry) {
    entry.planEnabled = false;
    entry.clearedAt = Date.now();
  }
  // 保留 activeKey 与 clientId/email/subject 映射，重新登录可复用同一 client 与主机标识。
  saveIndex(index);
  modelsCache = null;
}

function status() {
  const account = activeAccount();
  const record = account && credentialCache.get(account.key);
  const loggedIn = !!(account && record);
  const expired = !!(account && (invalidCredentials.has(account.key) || record && !isUsable(record)));
  const planEnabled = !!(loggedIn && !expired && account.planEnabled && hasDirectScope(record));
  const connected = planEnabled;
  let hint = '';
  if (!connected) {
    if (!account) hint = '点击「Continue with ChatGPT」，在系统浏览器中完成授权。';
    else if (!record) hint = credentialReadFailed ? credentialError  : (credentialCache.has(account.key) ? '凭证已失效或不存在，需要重新登录；已有会话不会受影响。' : '已有账户尚未读取；点击「读取已有凭证」恢复连接。');
    else if (expired) hint = '凭证已过期，需要重新登录；已有会话不会受影响。';
    else if (!hasDirectScope(record)) hint = '已登录 ChatGPT，但授权未包含套餐使用权限，请重新授权并允许使用套餐。';
    else hint = '已登录 ChatGPT，但尚未授权套餐用量。请重新授权并允许使用 ChatGPT 套餐。';
  }
  return {
    connected,
    credentialReadFailed,
    credentialErrorCode,
    credentialReading: !!unlockTask,
    credentialUnchecked: !!(account && !credentialCache.has(account.key)),
    expired,
    planEnabled,
    loggedIn,
    pending: !!pendingLogin,
    lastLoginError,
    email: account ? String(account.email || '') : '',
    label: account ? String(account.label || '') : '',
    hint
  };
}

function loginState() {
  return Object.assign({ pending: !!pendingLogin }, status());
}

async function jwks(signal) {
  if (jwksCache && Date.now() - jwksCache.at < 10 * 60 * 1000) return jwksCache.data;
  const res = await network.getJson(JWKS_URL, { 'Accept': 'application/json' }, 15000, signal);
  if (res.status !== 200) throw new Error('无法获取 OpenAI 签名公钥（HTTP ' + res.status + '）');
  const data = JSON.parse(res.text);
  if (!data || !Array.isArray(data.keys) || !data.keys.length) throw new Error('OpenAI 签名公钥为空');
  jwksCache = { at: Date.now(), data };
  return data;
}

function b64urlDecode(text) {
  return Buffer.from(String(text).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function verifyIdToken(idToken, audience, nonce, expectedIssuer, signal) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('身份令牌格式错误');
  let header, claims;
  try {
    header = JSON.parse(b64urlDecode(parts[0]).toString('utf8'));
    claims = JSON.parse(b64urlDecode(parts[1]).toString('utf8'));
  } catch (_) { throw new Error('身份令牌无法解析'); }
  const algorithms = { RS256: 'RSA-SHA256', RS384: 'RSA-SHA384', RS512: 'RSA-SHA512' };
  const algorithm = algorithms[header.alg];
  if (!algorithm) throw new Error('身份令牌签名算法不受支持');
  return jwks(signal).then((set) => {
    const key = set.keys.find((item) => item.kid === header.kid && item.kty === 'RSA' && item.use !== 'enc');
    if (!key) throw new Error('找不到匹配的身份令牌签名密钥');
    let publicKey;
    try { publicKey = crypto.createPublicKey({ key, format: 'jwk' }); }
    catch (_) { throw new Error('身份令牌签名密钥无效'); }
    let valid = false;
    try {
      valid = crypto.verify(algorithm, Buffer.from(parts[0] + '.' + parts[1]), publicKey, b64urlDecode(parts[2]));
    } catch (_) { valid = false; }
    if (!valid) throw new Error('身份令牌签名校验失败');
    if (claims.iss !== expectedIssuer) throw new Error('身份令牌签发者不匹配');
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(audience)) throw new Error('身份令牌受众与授权客户端不匹配');
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp <= now) throw new Error('身份令牌已过期');
    if (claims.nonce !== nonce) throw new Error('身份令牌 nonce 校验失败');
    if (!claims.sub) throw new Error('身份令牌缺少账户标识');
    return claims;
  });
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function canceledError(message) {
  return Object.assign(new Error(message || '已取消登录'), { canceled: true });
}

function callbackPage(ok, message) {
  const title = ok ? '授权完成' : '授权未完成';
  return '<!doctype html><meta charset="utf-8"><title>' + title + '</title>'
    + '<div style="font:16px/1.7 system-ui;max-width:560px;margin:15vh auto;color:#252923">'
    + '<h1>' + title + '</h1><p>' + String(message).replace(/[<>&]/g, '') + '</p>'
    + '<p>可以关闭此窗口，返回 Twig。</p></div>';
}

async function exchangeCode(code, clientId, verifier, redirectUri, signal) {
  const res = await network.postForm(TOKEN_URL, {
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    resource: RESOURCE
  }, 25000, signal);
  const body = network.parseMaybeJson(res.text);
  if (res.status !== 200 || !body.access_token) {
    const codeName = body.error || ('HTTP_' + res.status);
    throw new Error(codeName === 'invalid_grant' ? '授权码已失效，请重新连接 ChatGPT' : ('换取令牌失败：' + codeName));
  }
  return body;
}

async function finishAuthorization(query, pending) {
  // 错误/取消也必须先通过 state 校验，避免伪造请求终止合法等待。
  if (!safeEqual(query.get('state') || '', pending.state)) throw new Error('授权状态校验失败，请重新连接');
  if (pending.canceled || pendingLogin !== pending) throw canceledError();

  if (query.get('error')) {
    throw new Error(query.get('error') === 'access_denied' ? '你已取消授权' : ('授权被拒绝：' + query.get('error')));
  }
  const code = query.get('code');
  if (!code) throw new Error('授权回调缺少授权码');

  const callbackClientId = query.get('client_id');
  let clientId = pending.clientId;
  if (pending.isNew) {
    // 首次动态注册：回调返回 issued client_id；绝不能把 dynamic_agent_client 保存下来。
    if (!callbackClientId || callbackClientId === 'dynamic_agent_client') {
      throw new Error('注册未完成：回调未返回有效的客户端编号');
    }
    clientId = callbackClientId;
  } else if (callbackClientId && callbackClientId !== pending.clientId) {
    throw new Error('回调客户端与所选账户不匹配，已拒绝覆盖');
  }

  const tokens = await exchangeCode(code, clientId, pending.verifier, pending.redirectUri, pending.controller.signal);
  if (pending.canceled || pendingLogin !== pending) throw canceledError();
  const claims = await verifyIdToken(tokens.id_token, clientId, pending.nonce, pending.issuer, pending.controller.signal);
  if (pending.canceled || pendingLogin !== pending) throw canceledError();

  // returning OAuth：新身份必须与 pending 中选定的账户、issuer 与 client 完全一致。
  if (pending.subject && claims.sub !== pending.subject) {
    throw new Error('授权账户与所选账户不一致，已拒绝保存');
  }
  if (claims.iss !== pending.issuer) throw new Error('身份令牌签发者不匹配');
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(clientId)) throw new Error('身份令牌受众与授权客户端不匹配');

  // 身份登录不等于模型权限：必须在授予的 scope 中明确包含 chatgpt.tokens.use.direct。
  const scopes = String(tokens.scope || '').split(/\s+/).filter(Boolean);
  const planEnabled = scopes.includes('chatgpt.tokens.use.direct');

  const record = {
    email: String(claims.email || pending.email || ''),
    issuer: pending.issuer,
    subject: claims.sub,
    client_id: clientId,
    ext_agent_host_id: pending.hostId,
    id_token: tokens.id_token,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || '',
    token_type: tokens.token_type || 'Bearer',
    expires_in: Number(tokens.expires_in || 3600),
    scopes,
    saved_at: Date.now(),
    plan_enabled: planEnabled
  };
  if (!record.refresh_token) throw new Error('令牌响应缺少刷新令牌，无法安全保存登录');
  if (pending.canceled || pendingLogin !== pending) throw canceledError();

  // 新登录立即作废旧的刷新写入窗口。
  authEpoch += 1;
  const key = await saveCredential(claims.sub, clientId, record);
  if (pending.canceled || pendingLogin !== pending) {
    try { await keychain.remove(key); } catch (_) { /* noop */ }
    throw canceledError();
  }
  const index = loadIndex();
  const entry = {
    key,
    label: record.email || 'ChatGPT 账户',
    email: record.email,
    subject: claims.sub,
    clientId,
    planEnabled
  };
  const existing = index.accounts.findIndex((item) => item.key === key);
  if (existing >= 0) index.accounts[existing] = entry;
  else index.accounts.push(entry);
  index.activeKey = key;
  saveIndex(index);
  modelsCache = null;
  lastLoginError = '';
  return { connected: planEnabled, planEnabled, email: record.email };
}

function beginLogin(options) {
  if (pendingLogin) return pendingLogin.promise;
  const opts = options || {};
  const active = activeAccount();
  const existingRecord = credential(active);
  const isNew = !(active && active.clientId);
  const subject = isNew ? '' : String(active.subject || (existingRecord && existingRecord.subject) || '');
  const hostId = getHostId();

  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(32).toString('base64url');
  const nonce = crypto.randomBytes(32).toString('base64url');

  let resolveLogin;
  let rejectLogin;
  const promise = new Promise((resolve, reject) => { resolveLogin = resolve; rejectLogin = reject; });
  const pending = {
    promise,
    verifier,
    state,
    nonce,
    hostId,
    issuer: ISSUER,
    subject,
    isNew,
    clientId: isNew ? '' : active.clientId,
    email: isNew ? '' : (active.email || (existingRecord && existingRecord.email) || ''),
    canceled: false,
    controller: new AbortController(),
    cancel: null
  };
  pendingLogin = pending;

  let server = null;
  let timer = null;
  let finished = false;
  let callbackHandled = false;

  const cleanup = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (server) { try { server.close(); } catch (_) { /* noop */ } server = null; }
    if (pendingLogin === pending) pendingLogin = null;
  };
  const settle = (ok, value) => {
    if (finished) return;
    finished = true;
    if (ok) resolveLogin(value);
    else rejectLogin(value instanceof Error ? value : new Error(String(value)));
    cleanup();
  };
  pending.cancel = (reason) => {
    if (finished) return;
    pending.canceled = true;
    try { pending.controller.abort(); } catch (_) { /* noop */ }
    settle(false, reason || canceledError());
  };

  server = http.createServer((req, res) => {
    let target;
    try { target = new URL(req.url, 'http://127.0.0.1'); } catch (_) { res.writeHead(400); return res.end(); }
    const port = server && server.address() ? server.address().port : '';
    const expectedHost = '127.0.0.1:' + port;
    if (req.method !== 'GET' || target.pathname !== CALLBACK_PATH || req.headers.host !== expectedHost) {
      res.writeHead(404); return res.end();
    }
    const query = target.searchParams;
    // 非法 state 只拒绝该请求，绝不能消费回调或终止正在进行的合法等待。
    if (!safeEqual(query.get('state') || '', pending.state)) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('授权状态校验失败');
    }
    if (callbackHandled) { res.writeHead(409); return res.end(); }
    callbackHandled = true;
    if (finished || pending.canceled) {
      res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('授权已取消');
    }
    const respond = (ok, message) => {
      try {
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(callbackPage(ok, message));
      } catch (_) { /* 连接已被取消或关闭 */ }
    };
    if (query.get('error')) {
      finishAuthorization(query, pending).catch((error) => {
        respond(false, String(error && error.message || '授权失败'));
        settle(false, error);
      });
      return;
    }
    finishAuthorization(query, pending).then((result) => {
      respond(true, 'Twig 已获得授权');
      settle(true, result);
    }).catch((error) => {
      respond(false, String(error && error.message || '授权失败'));
      settle(false, error);
    });
  });
  server.on('error', (error) => settle(false, new Error('无法启动本地回调服务：' + error.message)));

  const failBeforeCallback = (error) => {
    if (finished) return;
    settle(false, error);
  };

  timer = setTimeout(() => failBeforeCallback(new Error('授权等待超时，请重新连接 ChatGPT')), LOGIN_TIMEOUT_MS);

  server.listen(0, '127.0.0.1', () => {
    if (finished || pending.canceled) return;
    const port = server.address().port;
    pending.redirectUri = 'http://127.0.0.1:' + port + CALLBACK_PATH;
    const params = new URLSearchParams({
      client_id: isNew ? 'dynamic_agent_client' : pending.clientId,
      response_type: 'code',
      redirect_uri: pending.redirectUri,
      scope: SCOPES,
      resource: RESOURCE,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      ext_agent_host_id: hostId
    });
    if (isNew) params.set('agent_name_hint', AGENT_NAME);
    else {
      if (existingRecord && existingRecord.id_token) params.set('id_token_hint', existingRecord.id_token);
      if (pending.email) params.set('login_hint', pending.email);
      if (opts.forceConsent) params.set('prompt', 'consent');
    }
    // 授权 URL 含 id_token_hint，绝不记录到日志或诊断信息。
    shell.openExternal(AUTHORIZE_URL + '?' + params.toString()).then(() => {
      // 浏览器已打开，等待回调。
    }).catch((error) => failBeforeCallback(new Error('无法打开系统浏览器：' + error.message)));
  });

  return promise;
}

function startLogin(options) {
  // 退出流程持锁期间不接受新登录，避免旧凭证撤销与新登录写回交叉。
  if (signoutTask) return { pending: false, error: '正在退出 ChatGPT，请稍候再登录' };
  if (pendingLogin) return { pending: true, already: true };
  lastLoginError = '';
  try {
    const promise = beginLogin(options);
    // 后台登录结果通过 /login/status 或 /engines 的 pending/status 反映；错误留给 UI 显示。
    promise.catch((error) => {
      if (error && error.canceled) return;
      lastLoginError = String(error && error.message || error || '登录失败');
    });
    return { pending: true, already: false };
  } catch (error) {
    lastLoginError = String(error && error.message || error || '登录失败');
    return { pending: false, error: lastLoginError };
  }
}

function cancelLogin() {
  if (!pendingLogin) return { pending: false, canceled: false };
  const target = pendingLogin;
  if (typeof target.cancel === 'function') {
    target.cancel(canceledError());
  }
  return { pending: false, canceled: true };
}

function abortPending() {
  cancelLogin();
  for (const controller of refreshControllers) {
    try { controller.abort(); } catch (_) { /* noop */ }
  }
  refreshControllers.clear();
}

// 关闭窗口或退出应用：中止登录与刷新请求，但绝不清除正常登录凭证。
function shutdown() {
  abortPending();
}

async function refresh(record, account, controller, epoch) {
  const res = await network.postForm(TOKEN_URL, {
    grant_type: 'refresh_token',
    client_id: record.client_id,
    refresh_token: record.refresh_token,
    resource: RESOURCE
  }, 25000, controller.signal);
  if (epoch !== authEpoch) throw canceledError('登录状态已变更');
  const body = network.parseMaybeJson(res.text);
  if (res.status !== 200 || !body.access_token) {
    const fatal = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused', 'invalid_client'];
    if (fatal.includes(body.error)) {
      const current = activeAccount();
      if (epoch === authEpoch && current && current.key === account.key) {
        // 无效凭证也保留在 Keychain；只标记不可用，不自动删除用户数据。
        invalidCredentials.add(account.key);
        updatePlanFlag(account, false);
        modelsCache = null;
      }
      throw new Error('凭证已失效，需要重新登录 ChatGPT；已有会话不会受影响。');
    }
    throw new Error('刷新登录状态失败：' + (body.error || ('HTTP ' + res.status)));
  }
  if (epoch !== authEpoch) throw canceledError('登录状态已变更');
  const nextScopes = body.scope ? String(body.scope).split(/\s+/).filter(Boolean) : scopesOf(record);
  const planEnabled = nextScopes.includes('chatgpt.tokens.use.direct');
  const next = Object.assign({}, record, {
    access_token: body.access_token,
    refresh_token: body.refresh_token || record.refresh_token,
    id_token: body.id_token || record.id_token,
    expires_in: Number(body.expires_in || record.expires_in),
    saved_at: Date.now(),
    scopes: nextScopes,
    plan_enabled: planEnabled
  });
  if (!next.refresh_token) throw new Error('刷新响应缺少刷新令牌，已停止写回凭证');
  if (epoch !== authEpoch) throw canceledError('登录状态已变更');
  const beforeWrite = activeAccount();
  if (!beforeWrite || beforeWrite.key !== account.key) throw canceledError('登录状态已变更');
  await saveCredential(next.subject, next.client_id, next);
  if (epoch !== authEpoch || activeAccount()?.key !== account.key) throw canceledError('登录状态已变更');
  const index = loadIndex();
  const entry = index.accounts.find((item) => item.key === account.key);
  if (entry) {
    entry.planEnabled = planEnabled;
    if (next.email) entry.email = next.email;
  }
  saveIndex(index);
  if (!planEnabled) modelsCache = null;
  return next;
}

async function accessToken() {
  const account = activeAccount();
  if (!account) throw new Error('尚未连接 ChatGPT');
  if (!account.planEnabled) throw new Error('当前账户未授权使用 ChatGPT 套餐，请重新连接并允许套餐用量');
  let record = credential(account);
  if (!record) throw new Error('本机凭证已清除，请重新连接 ChatGPT');
  if (!hasDirectScope(record)) {
    updatePlanFlag(account, false);
    throw new Error('当前授权未包含套餐使用权限，请重新授权并允许套餐用量');
  }
  if (isUsable(record)) return record.access_token;

  const key = account.key;
  const epoch = authEpoch;
  // 入队前读取的 record 可能已被其它请求刷新，执行时必须在队列内重读并合并刷新。
  const task = refreshQueue.then(async () => {
    if (epoch !== authEpoch) throw canceledError('登录状态已变更');
    const latestAccount = activeAccount();
    if (!latestAccount || latestAccount.key !== key) throw canceledError('登录状态已变更');
    const current = credential(latestAccount);
    if (!current) throw new Error('本机凭证已清除，请重新连接 ChatGPT');
    if (!hasDirectScope(current)) {
      updatePlanFlag(latestAccount, false);
      throw new Error('当前授权未包含套餐使用权限，请重新授权并允许套餐用量');
    }
    if (isUsable(current)) return current;
    const controller = new AbortController();
    refreshControllers.add(controller);
    try {
      return await refresh(current, latestAccount, controller, epoch);
    } finally {
      refreshControllers.delete(controller);
    }
  });
  refreshQueue = task.catch(() => {});
  record = await task;
  if (!hasDirectScope(record)) {
    updatePlanFlag(activeAccount() || account, false);
    throw new Error('当前授权未包含套餐使用权限，请重新授权并允许套餐用量');
  }
  return record.access_token;
}

async function listModels(force) {
  const account = activeAccount();
  if (!account) throw new Error('尚未连接 ChatGPT');
  if (!account.planEnabled) throw new Error('当前账户未授权使用 ChatGPT 套餐，请重新授权');
  if (!force && modelsCache && modelsCache.key === account.key && Date.now() - modelsCache.at < 5 * 60 * 1000) {
    return modelsCache.models;
  }
  const token = await accessToken();
  const res = await network.getJson(MODEL_URL, { 'Authorization': 'Bearer ' + token }, 25000);
  if (res.status !== 200) {
    if (res.status === 401) throw new Error('凭证已失效，需要重新登录 ChatGPT；已有会话不会受影响。');
    if (res.status === 403) throw new Error('当前账户无权获取模型目录，请检查账户权限');
    throw new Error('模型目录获取失败（HTTP ' + res.status + '），未显示任何模型');
  }
  let body;
  try { body = JSON.parse(res.text); } catch (_) { throw new Error('模型目录返回格式异常，未显示任何模型'); }
  if (!body || !Array.isArray(body.models)) throw new Error('模型目录返回格式异常，未显示任何模型');
  // 只保留 visibility=list 的账户可见模型；显示 display_name，传参使用 slug；失败不编造。
  const models = body.models
    .filter((item) => item && item.visibility === 'list' && item.slug)
    .map((item) => ({ slug: String(item.slug), display_name: String(item.display_name || item.slug) }));
  modelsCache = { key: account.key, at: Date.now(), models };
  return models;
}

async function assertModel(slug) {
  const model = String(slug || '').trim();
  if (!model) throw new Error('未选择模型，请先刷新模型列表');
  const models = await listModels(false);
  if (!models.some((item) => item.slug === model)) {
    throw new Error('所选模型不在当前账户的可用目录中，请刷新模型列表后重试');
  }
}

function revokeRemote(record) {
  return network.postForm(REVOKE_URL, {
    token: record.refresh_token,
    token_type_hint: 'refresh_token',
    client_id: record.client_id
  }, 6000).then((res) => res.status === 200).catch(() => false);
}

function signout() {
  if (signoutTask) return signoutTask;
  // 先作废旧刷新纪元并中止在途请求，再清本地，最后才做有限远端撤销。
  abortPending();
  authEpoch += 1;
  lastLoginError = '';
  const account = activeAccount();
  let record = null;
  if (account) {
    try { record = credential(account); } catch (_) { record = null; }
    // 钥匙串删除失败会在此抛出；调用方必须显示退出失败，不能显示已退出。
  }
  const task = (async () => {
    if (account) await clearCredential(account);
    const remoteRevoked = record && record.refresh_token ? await revokeRemote(record) : false;
    return { remoteRevoked };
  })();
  signoutTask = task;
  const settled = () => { if (signoutTask === task) signoutTask = null; };
  task.then(settled, settled);
  return task;
}

module.exports = {
  ISSUER, RESOURCE, RESPONSES_URL, AGENT_NAME, getHostId,
  status, unlockCredential, loginState, beginLogin, startLogin, cancelLogin, abortPending, shutdown,
  accessToken, listModels, assertModel, signout
};
