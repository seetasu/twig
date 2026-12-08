'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, ipcMain, shell, Menu, dialog } = require('electron');

const HTML_FILE = path.join(__dirname, '..', 'html', 'branch-chat-live.html');
const APP_URL = pathToFileURL(HTML_FILE);
const streams = new Map();

if (!app.requestSingleInstanceLock()) {
  // singleinstance 锁之前不读取历史、不初始化账户目录或钥匙串资源。
  app.quit();
} else {
  const api = require('./api');
  const account = require('./account');
  const providers = require('./providers');
  const history = require('./history-store');
  const { safeMarkdown } = require('./common');

  let win = null;

  function isAppUrl(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== 'file:') return false;
      // 只允许当前 HTML 文件；仅 hash 可变，不接受 query 或其它路径。
      if (url.search) return false;
      return decodeURIComponent(url.pathname) === decodeURIComponent(APP_URL.pathname);
    } catch (_) {
      return false;
    }
  }

  function isTrustedEvent(event) {
    if (!win || win.isDestroyed()) return false;
    if (!event || !event.sender || event.sender !== win.webContents) return false;
    const frame = event.senderFrame;
    if (!frame || frame !== event.sender.mainFrame) return false;
    return isAppUrl(frame.url);
  }

  function requireTrusted(event) {
    if (!isTrustedEvent(event)) throw new Error('拒绝来自非受信页面的请求');
  }

  function assertObject(value, maxBytes, label) {
    if (value == null) return {};
    if (typeof value !== 'object' || Array.isArray(value)) throw new Error((label || '参数') + '格式错误');
    let size = 0;
    try { size = Buffer.byteLength(JSON.stringify(value)); } catch (_) { throw new Error((label || '参数') + '无法序列化'); }
    if (size > maxBytes) throw new Error((label || '参数') + '过大');
    return value;
  }

  function assertString(value, maxLength, label) {
    if (typeof value !== 'string' || value.length > maxLength) throw new Error((label || '参数') + '格式错误');
    return value;
  }

  function assertPath(raw) {
    const value = assertString(raw, 2048, '接口路径');
    if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') ||
        value.includes('\r') || value.includes('\n')) {
      throw new Error('接口路径不合法');
    }
    return value;
  }

  function abortAllStreams() {
    for (const entry of streams.values()) {
      try { entry.controller.abort(); } catch (_) { /* noop */ }
    }
    streams.clear();
  }

  function createWindow() {
    win = new BrowserWindow({
      width: 1480,
      height: 920,
      minWidth: 980,
      minHeight: 640,
      title: 'Twig',
      backgroundColor: '#f7f8f6',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: false,
        spellcheck: false
      }
    });
    Menu.setApplicationMenu(null);
    win.loadFile(HTML_FILE);
    // 页面加载完成只代表文档就绪，不宣称应用初始化成功；标题保持产品名。
    win.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed()) win.setTitle('Twig');
    });
    // 页面本身加载失败时给出可重试的友好提示，不显示本机路径或内部错误细节。
    win.webContents.on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3 || !win || win.isDestroyed()) return;
      dialog.showMessageBox(win, {
        type: 'error',
        title: 'Twig 启动失败',
        message: '应用页面未能加载',
        detail: '请重试；若仍失败，请退出后重新打开 Twig。',
        buttons: ['重试', '退出'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      }).then((result) => {
        if (!win || win.isDestroyed()) return;
        if (result.response === 0) win.loadFile(HTML_FILE);
        else app.quit();
      }).catch(() => { /* noop */ });
    });
    // 任意新窗口都拒绝；HTTP(S)/mailto 外链只交给系统浏览器。
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^(https?:\/\/|mailto:)/i.test(url)) {
        shell.openExternal(url).catch(() => { /* noop */ });
      }
      return { action: 'deny' };
    });
    const guardNavigation = (event, url) => {
      if (isAppUrl(url)) return;
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => { /* noop */ });
    };
    win.webContents.on('will-navigate', guardNavigation);
    win.webContents.on('will-redirect', guardNavigation);
    win.webContents.on('will-attach-webview', (event) => event.preventDefault());
    win.on('closed', () => {
      win = null;
      abortAllStreams();
      // 只中止登录/刷新，不清除正常登录凭证。
      account.shutdown();
    });
  }

  function openExportWindow(id) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''))) {
      throw new Error('会话编号无效');
    }
    const dir = path.join(app.getPath('temp'), 'Twig-exports');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, id + '.html');
    fs.writeFileSync(file, history.readPage(id), { mode: 0o600 });
    // 显式导出文件后交给系统默认应用打开；不创建拥有账户 IPC 的 Electron 窗口。
    return shell.openPath(file).then((error) => {
      if (error) throw new Error('无法打开离线阅读页：' + error);
      return file;
    });
  }

  app.on('ready', createWindow);
  app.on('activate', () => { if (!win) createWindow(); });
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.on('before-quit', () => {
    abortAllStreams();
    account.shutdown();
  });
  // 关闭最后一个窗口即结束应用，确保不遗留后台请求或回调服务。
  app.on('window-all-closed', () => {
    app.quit();
  });

  ipcMain.handle('api:call', async (event, request) => {
    requireTrusted(event);
    const payload = assertObject(request, 6 * 1024 * 1024, '请求');
    const pathName = assertPath(payload.path);
    const method = String(payload.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') throw new Error('不支持的请求方法');
    const body = assertObject(payload.body, 5 * 1024 * 1024, '请求体');
    if (pathName.split('?')[0] === '/signout') {
      abortAllStreams();
      account.abortPending();
    }
    return api.call(pathName, method, body);
  });

  ipcMain.handle('api:html', async (event) => {
    requireTrusted(event);
    return fs.readFileSync(HTML_FILE, 'utf8');
  });

  ipcMain.handle('desktop:login', async (event, options) => {
    requireTrusted(event);
    const opts = assertObject(options, 16 * 1024, '登录参数');
    return account.startLogin({ forceConsent: !!opts.forceConsent });
  });

  ipcMain.handle('desktop:loginCancel', async (event) => {
    requireTrusted(event);
    return account.cancelLogin();
  });

  ipcMain.handle('desktop:loginStatus', async (event) => {
    requireTrusted(event);
    return account.loginState();
  });

  ipcMain.handle('desktop:signout', async (event) => {
    requireTrusted(event);
    abortAllStreams();
    return account.signout();
  });

  ipcMain.handle('desktop:models', async (event, force) => {
    requireTrusted(event);
    return account.listModels(!!force);
  });

  ipcMain.handle('desktop:exportRead', async (event, request) => {
    requireTrusted(event);
    const payload = assertObject(request, 16 * 1024, '导出参数');
    return { ok: true, path: await openExportWindow(payload.id) };
  });

  ipcMain.handle('api:streamAsk', async (event, request) => {
    requireTrusted(event);
    const payload = assertObject(request, 6 * 1024 * 1024, '推理请求');
    const id = assertString(payload.id, 64, '请求编号');
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('请求编号格式错误');
    const model = assertString(payload.model, 200, '模型');
    if (!model) throw new Error('未选择模型');
    const mode = payload.mode == null ? 'normal' : assertString(payload.mode, 16, '模式');
    if (!['normal', 'branch', 'merge'].includes(mode)) throw new Error('不支持的提问模式');
    if (!Array.isArray(payload.messages)) throw new Error('消息列表格式错误');
    if (payload.messages.length > 300) throw new Error('消息过多');
    if (streams.has(id)) throw new Error('重复的请求编号');

    const controller = new AbortController();
    streams.set(id, { controller, senderId: event.sender.id });
    const send = (name, payloadValue) => {
      if (!event.sender.isDestroyed()) event.sender.send('stream:' + id + ':event', name, payloadValue);
    };
    try {
      const provider = payload.provider == null ? undefined : assertString(payload.provider, 80, '接入方式');
      const identity = providers.describe(provider);
      send('status', { state: 'waiting', ...identity });
      const answer = await providers.streamChat({
        provider,
        model,
        mode,
        messages: payload.messages,
        signal: controller.signal,
        onEvent: (name, value) => send(name, value)
      });
      send('done', {
        answer,
        html: safeMarkdown(answer),
        ...identity
      });
      return { ok: true };
    } catch (error) {
      if (!controller.signal.aborted) {
        send('error', {
          error: String(error && error.message || '生成失败，请稍后重试'),
          code: error && error.code || '',
          partial: error && error.partial || ''
        });
      }
      return { ok: false };
    } finally {
      const entry = streams.get(id);
      if (entry && entry.controller === controller) streams.delete(id);
      if (!event.sender.isDestroyed()) event.sender.send('stream:' + id + ':end');
    }
  });

  ipcMain.handle('api:streamCancel', async (event, request) => {
    requireTrusted(event);
    const payload = assertObject(request, 16 * 1024, '取消参数');
    const id = assertString(payload.id, 64, '请求编号');
    const entry = streams.get(id);
    if (entry && entry.senderId === event.sender.id) {
      try { entry.controller.abort(); } catch (_) { /* noop */ }
    }
    return { ok: true };
  });
}
