'use strict';

const https = require('https');
const http = require('http');

function pick(url) {
  return String(url).startsWith('https://') ? https : http;
}

function abortError() {
  return Object.assign(new Error('请求已取消'), { canceled: true });
}

function request(url, options, timeoutMs) {
  options = options || {};
  timeoutMs = timeoutMs || 30000;
  const signal = options.signal || null;
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch (error) {
      return reject(new Error('无效的网址'));
    }
    if (signal && signal.aborted) return reject(abortError());
    const headers = Object.assign({}, options.headers || {});
    let body = options.body;
    if (body && !Buffer.isBuffer(body) && typeof body !== 'string') {
      body = JSON.stringify(body);
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    }
    if (Buffer.isBuffer(body) || typeof body === 'string') {
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    let req = null;
    let settled = false;
    const cleanup = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onAbort = () => {
      if (req) req.destroy();
      fail(abortError());
    };
    req = pick(url).request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      method: options.method || 'GET',
      headers
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => {
        chunks.push(chunk);
        if (chunks.length > 4096 || chunks.reduce((n, c) => n + c.length, 0) > 8 * 1024 * 1024) {
          req.destroy(new Error('响应过大'));
        }
      });
      res.on('end', () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ status: res.statusCode || 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', fail);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
    req.on('error', (error) => fail(signal && signal.aborted ? abortError() : error));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    if (body) req.write(body);
    req.end();
  });
}

// POST application/x-www-form-urlencoded; 用于 OAuth 端点。
function postForm(url, fields, timeoutMs, signal) {
  const params = new URLSearchParams();
  Object.keys(fields || {}).forEach((key) => {
    if (fields[key] != null && fields[key] !== '') params.set(key, String(fields[key]));
  });
  return request(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json'
    },
    body: params.toString(),
    signal
  }, timeoutMs || 20000);
}

function postJson(url, payload, headers, timeoutMs, signal) {
  return request(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: JSON.stringify(payload),
    signal
  }, timeoutMs || 20000);
}

function getJson(url, headers, timeoutMs, signal) {
  return request(url, {
    method: 'GET',
    headers: Object.assign({ 'Accept': 'application/json' }, headers || {}),
    signal
  }, timeoutMs || 20000);
}

function parseMaybeJson(text) {
  try { return JSON.parse(text); } catch (_) { return { detail: String(text || '').slice(0, 300) }; }
}

module.exports = { request, postForm, postJson, getJson, parseMaybeJson };
