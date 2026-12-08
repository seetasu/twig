'use strict';

const https = require('https');
const account = require('./account');
const { friendlyError, safeMarkdown } = require('./common');

const PROMPTS = {
  normal: '你是深度调研与学习助手。请直接、清晰、结构化地回答最后一个用户问题，可参考上下文中的历史对话。不要调用任何本地工具或宣称修改文件。',
  branch: '你是深度调研与学习助手。用户从前文划选了特定文字片段发起支线追问，请聚焦该引用片段与最后一个问题深入展开，不要大段重复父分支已经讲过的背景。不要调用任何本地工具。',
  merge: '你是深度调研与学习助手。用户勾选了多条并行分支发起综合对比，请明确对比所选分支的核心结论、差异与分歧点，给出综合判断与下一步建议。不要调用任何本地工具。'
};

function buildInput(messages) {
  const input = [];
  for (const item of (Array.isArray(messages) ? messages : [])) {
    if (typeof item === 'string') {
      if (item.trim()) input.push({ role: 'user', content: item });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const question = String(item.question || item.content || item.user || item.text || '');
    const answer = String(item.answer || '');
    let prefix = '';
    if (item.branch) prefix += '[' + String(item.branch) + '] ';
    if (item.quote) prefix += '引用片段「' + String(item.quote) + '」\n';
    if (question) input.push({ role: 'user', content: prefix + '问：' + question });
    if (answer) input.push({ role: 'assistant', content: answer });
  }
  if (!input.length) input.push({ role: 'user', content: '请直接回答用户的问题。' });
  return input;
}

function requestIdOf(body, headers) {
  const raw = (body && (body.request_id || body.requestId ||
    (body.error && body.error.request_id))) ||
    (headers && (headers['x-request-id'] || headers['openai-request-id'])) || '';
  return String(raw || '').replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 128);
}

function statusError(status, body, headers) {
  const info = friendlyError(body);
  const requestId = requestIdOf(body, headers);
  let message = info.message;
  if (!info.providerCode) {
    // 仅在服务端没有给出具体 code 时使用粗略兜底；有官方 code 时保留其恢复语义。
    if (status === 401) message = '登录状态未被接受，请重新连接 ChatGPT。';
    else if (status === 403) message = '当前账户或工作区未获准使用该模型或路线，请检查账户权限。';
    else if (status === 429) message = 'ChatGPT 套餐用量已达上限，请到「管理用量」查看并调整。';
    else if (status === 503) message = '直接推理服务暂时不可用，请稍后再试。';
  }
  if (requestId) message += '（请求编号：' + requestId + '）';
  return { message, code: info.code, providerCode: info.providerCode, status, requestId };
}

function abortError() {
  const error = Object.assign(new Error('请求已取消'), { canceled: true, code: 'aborted' });
  error.name = 'AbortError';
  return error;
}

function sseEvents(res, onEvent, signal) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    let dataLines = [];
    let completed = false;
    let text = '';
    let settled = false;
    let onAbort = null;

    const cleanup = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const finishResolve = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (completed && text.trim()) resolve(text.trim());
      else if (completed) reject(Object.assign(new Error('响应已完成但没有正文，请重试。'), { code: 'empty', partial: text }));
      else reject(Object.assign(new Error('回答未正常结束（未收到 response.completed），已保留流出的文字。'), { code: 'interrupted', partial: text }));
    };
    const finishReject = (error, destroy) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (destroy) { try { res.destroy(); } catch (_) { /* noop */ } }
      reject(error);
    };
    const fail = (info, code, destroy) => {
      // 保留服务端 code/providerCode/status/requestId 等元数据，供 UI 决定是否重试；不写日志。
      const error = Object.assign(new Error(info.message), info, { code: code || info.code, partial: text });
      finishReject(error, destroy);
    };
    const abort = () => {
      if (settled) return;
      finishReject(abortError(), true);
    };
    if (signal) {
      if (signal.aborted) return abort();
      onAbort = abort;
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const handlePayload = (data) => {
      if (!data || data === '[DONE]') return;
      let event;
      try { event = JSON.parse(data); } catch (_) { return; }
      if (!event || typeof event !== 'object') return;
      const type = event.type;
      if (type === 'response.output_text.delta') {
        const delta = String(event.delta || '');
        if (delta) {
          text += delta;
          try {
            onEvent('delta', { delta, text, html: safeMarkdown(text) });
          } catch (_) { /* 事件消费方异常不应中断上游流 */ }
        }
      } else if (type === 'response.completed') {
        completed = true;
      } else if (type === 'response.failed') {
        const response = event.response || event;
        const info = friendlyError(response.error || response);
        const requestId = requestIdOf(response, res.headers);
        fail(Object.assign({}, info, requestId ? { requestId } : null), info.code, true);
      } else if (type === 'response.incomplete') {
        fail({ message: '回答未完整生成（响应不完整），已保留流出的文字。请重试。', code: 'incomplete' }, 'incomplete', true);
      } else if (type === 'error' || type === 'response.error') {
        const response = event.response || event;
        const info = friendlyError(response.error || response);
        const requestId = requestIdOf(response, res.headers);
        fail(Object.assign({}, info, requestId ? { requestId } : null), info.code, true);
      }
    };

    const dispatch = () => {
      if (!dataLines.length) return;
      const data = dataLines.join('\n');
      dataLines = [];
      handlePayload(data);
    };
    const handleLine = (raw) => {
      const line = raw.replace(/\r$/, '');
      if (line === '') { dispatch(); return; }
      if (line.startsWith(':')) return;
      if (line.startsWith('data:')) {
        let value = line.slice(5);
        if (value.startsWith(' ')) value = value.slice(1);
        dataLines.push(value);
      }
    };

    // 必须按 UTF-8 字符串流解码；逐 chunk.toString() 会切坏中文字符边界。
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      if (settled) return;
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        handleLine(line);
        if (settled) return;
      }
    });
    res.on('end', () => {
      if (settled) return;
      if (buffer) { handleLine(buffer); buffer = ''; }
      dispatch();
      finishResolve();
    });
    res.on('aborted', () => {
      if (settled) return;
      finishReject(Object.assign(new Error('连接被中断，已保留流出的文字。'), { code: 'interrupted', partial: text }), false);
    });
    res.on('close', () => {
      if (settled) return;
      if (completed) finishResolve();
      else finishReject(Object.assign(new Error('连接已关闭（未收到 response.completed），已保留流出的文字。'), { code: 'interrupted', partial: text }), false);
    });
    res.on('error', (error) => {
      if (settled) return;
      finishReject(Object.assign(new Error('连接中断：' + error.message), { partial: text }), false);
    });
  });
}

function once(token, model, mode, messages, onEvent, signal) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      model,
      instructions: PROMPTS[mode] || PROMPTS.normal,
      input: buildInput(messages),
      store: false,
      stream: true
    });
    const target = new URL(account.RESPONSES_URL);
    let settled = false;
    let onAbort = null;
    const cleanup = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const req = https.request({
      protocol: target.protocol,
      hostname: target.hostname,
      path: target.pathname,
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      if (res.statusCode !== 200) {
        res.setEncoding('utf8');
        // 错误正文只保留有限长度，避免异常响应无限占用内存，也避免把大量内容带回界面。
        const MAX_ERROR_BYTES = 64 * 1024;
        let raw = '';
        let httpSettled = false;
        const finishHttp = (aborted) => {
          if (httpSettled || settled) return;
          httpSettled = true;
          let info;
          if (aborted) {
            info = statusError(res.statusCode, { error: 'http_aborted' }, res.headers);
            info.message = '读取错误响应时连接中断，请重试。';
          } else {
            let parsed;
            try { parsed = JSON.parse(raw); }
            catch (_) { parsed = { detail: raw.slice(0, 300) }; }
            info = statusError(res.statusCode, parsed, res.headers);
          }
          fail(Object.assign(new Error(info.message), info));
        };
        res.on('data', (chunk) => {
          if (raw.length < MAX_ERROR_BYTES) raw += chunk.slice(0, MAX_ERROR_BYTES - raw.length);
        });
        res.on('end', () => finishHttp(false));
        res.on('aborted', () => finishHttp(true));
        res.on('close', () => { if (!res.complete) finishHttp(true); });
        res.on('error', (error) => {
          if (httpSettled || settled) return;
          httpSettled = true;
          fail(Object.assign(new Error('读取错误响应失败：' + error.message), { partial: '', code: 'http_error' }));
        });
        return;
      }
      sseEvents(res, onEvent, signal).then((answer) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(answer);
      }, (error) => fail(error));
    });
    req.setTimeout(300000, () => req.destroy(new Error('等待回答超时，请重试')));
    req.on('error', (error) => fail(Object.assign(new Error('连接失败：' + error.message), { code: '' })));
    const abort = () => {
      if (settled) return;
      fail(abortError());
      try { req.destroy(); } catch (_) { /* noop */ }
    };
    if (signal) {
      if (signal.aborted) { abort(); return; }
      onAbort = abort;
      signal.addEventListener('abort', onAbort, { once: true });
    }
    req.write(body);
    req.end();
  });
}

// 只对短暂的服务不可用做一次有界重试；额度/权限错误绝不重试。
async function streamResponses(options) {
  const opts = options || {};
  if (!opts.model) throw new Error('模型目录尚未就绪，请刷新模型列表后重试');
  // 模型必须来自当前账户目录，不能使用任意字符串。
  await account.assertModel(opts.model);
  const onEvent = typeof opts.onEvent === 'function' ? opts.onEvent : () => {};
  const token = await account.accessToken();
  const args = [token, opts.model, opts.mode, opts.messages, onEvent, opts.signal];
  try {
    return await once.apply(null, args);
  } catch (error) {
    // 仅对短暂的 503 做一次有界重试；额度/权限/格式错误绝不重试。
    if (error.status === 503 && opts.signal && !opts.signal.aborted) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (opts.signal && opts.signal.aborted) throw new Error('请求已取消');
      return await once.apply(null, args);
    }
    throw error;
  }
}

module.exports = { streamResponses, buildInput, PROMPTS };
