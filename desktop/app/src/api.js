'use strict';

const account = require('./account');
const history = require('./history-store');
const providers = require('./providers');
const { isUuid, safeMarkdown } = require('./common');

function json(status, body, headers) {
  return { status, body, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}) };
}

function text(status, body, headers) {
  return { status, body, headers: Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, headers || {}) };
}

function engineState() {
  const state = account.status();
  return {
    engines: [{
      id: 'codex',
      label: 'ChatGPT',
      installed: true,
      connected: state.connected,
      planEnabled: state.planEnabled,
      loggedIn: state.loggedIn,
      email: state.email,
      hint: state.hint
    }],
    defaultEngine: 'codex',
    account: state
  };
}

async function call(rawPath, method, body) {
  const url = new URL(rawPath, 'http://chatbranch.local');
  const pathname = url.pathname;

  if (pathname === '/providers') return json(200, await providers.state(url.searchParams.get('refresh') === '1'));
  if (pathname.startsWith('/providers/')) {
    if (method !== 'POST') return json(405, { error: '此操作需要明确提交。' });
    try {
      if (pathname === '/providers/select') return json(200, await providers.select(body.id));
      if (pathname === '/providers/add') return json(200, await providers.add(body));
      if (pathname === '/providers/remove') return json(200, await providers.remove(body.id));
      if (pathname === '/providers/retry') return json(200, providers.retry(body.id));
    } catch (error) { return json(400, { error: error.message }); }
  }
  if (pathname === '/account/unlock') {
    if (method !== 'POST') return json(405, { error: '请主动点击重试连接。' });
    return json(200, await account.unlockCredential());
  }
  if (pathname === '/engines') return json(200, engineState());
  if (pathname === '/account') {
    const state = account.loginState();
    return json(200, {
      connected: state.connected,
      codex: state.connected,
      planEnabled: state.planEnabled,
      loggedIn: state.loggedIn,
      pending: state.pending,
      credentialReadFailed: state.credentialReadFailed,
      credentialErrorCode: state.credentialErrorCode,
      credentialReading: state.credentialReading,
      credentialUnchecked: state.credentialUnchecked,
      expired: state.expired,
      email: state.email,
      hint: state.hint,
      engines: engineState().engines
    });
  }
  if (pathname === '/models') {
    try { return json(200, await providers.listModels(url.searchParams.get('provider'), url.searchParams.get('refresh') === '1')); }
    catch (error) { return json(502, { error: String(error.message || error) }); }
  }
  if (pathname === '/login') {
    try {
      const started = account.startLogin({ forceConsent: !!(body && body.forceConsent) });
      if (started.error) return json(502, { error: started.error });
      return json(200, started);
    } catch (error) { return json(502, { error: String(error.message || error) }); }
  }
  if (pathname === '/login/status') return json(200, account.loginState());
  if (pathname === '/login/cancel') {
    try { return json(200, account.cancelLogin()); }
    catch (error) { return json(502, { error: String(error.message || error) }); }
  }
  if (pathname === '/signout') {
    try { return json(200, await account.signout()); }
    catch (error) { return json(502, { error: String(error.message || error) }); }
  }
  if (pathname === '/sessions') return json(200, history.records());
  if (pathname.startsWith('/session/')) {
    const id = pathname.slice('/session/'.length);
    try { return json(200, history.read(id)); }
    catch (_) { return json(404, { error: '找不到这段会话' }); }
  }
  if (pathname === '/save') {
    try { return json(200, await history.change(body)); }
    catch (error) {
      if (error.conflict) return json(409, { error: error.message });
      return json(400, { error: String(error.message || '会话数据格式错误') });
    }
  }
  if (pathname.startsWith('/export/')) {
    const id = decodeURIComponent(pathname.slice('/export/'.length).replace(/\/$/, ''));
    if (url.searchParams.get('format') !== 'md') return json(400, { error: '暂不支持该导出格式，请使用 format=md' });
    try {
      const safe = isUuid(id) ? id : 'chatbranch';
      return text(200, history.exportMarkdown(id), {
        'Content-Disposition': 'attachment; filename="' + safe + '.md"'
      });
    } catch (_) { return json(404, { error: '找不到这段会话' }); }
  }
  if (pathname.startsWith('/read/')) {
    const id = decodeURIComponent(pathname.slice('/read/'.length).replace(/\/$/, ''));
    try {
      return { status: 200, body: history.readPage(id), headers: { 'Content-Type': 'text/html; charset=utf-8' } };
    } catch (_) { return json(404, { error: '找不到这段会话' }); }
  }
  if (pathname === '/ask') {
    try {
      const answer = await providers.streamChat({
        provider: body && body.provider,
        model: body && body.model,
        mode: body && body.mode,
        messages: body && body.messages
      });
      return json(200, { answer, html: safeMarkdown(answer), ...providers.describe(body && body.provider) });
    } catch (error) { return json(502, { error: String(error.message || error) }); }
  }
  return json(404, { error: '未知接口' });
}

module.exports = { call };
