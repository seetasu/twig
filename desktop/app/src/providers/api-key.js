
'use strict';
const https = require('https');
const network = require('../network');
const { buildInput, PROMPTS } = require('../responses');
const { safeMarkdown } = require('../common');
const { mapError } = require('./errors');
const canceled = () => Object.assign(new Error('请求已取消'), { canceled: true, code: 'aborted' });

function createProvider(spec) {
  const anthropic = spec.protocol === 'anthropic';
  function headers(key) {
    return anthropic ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { Authorization: 'Bearer ' + key };
  }
  const builtin = () => spec.models.map(slug => ({ slug, display_name: slug }));
  const caches = new Map();
  return {
    ...spec, mapError,
    async listModels({ key, refresh, cacheKey }) {
      const cache = caches.get(cacheKey);
      if (!refresh) return { models: cache || builtin(), source: cache ? '服务商目录（本次运行缓存）' : '内置清单（未验证可用性）' };
      try {
        if (!key) throw mapError(401);
        const result = await network.getJson(spec.base + '/models', headers(key), 15000);
        if (result.status !== 200) throw mapError(result.status, network.parseMaybeJson(result.text));
        const data = JSON.parse(result.text);
        const list = (data.data || data.models || []).map(m => ({ slug: String(m.id || m.name || '').replace(/^models\//, ''), display_name: String(m.display_name || m.id || m.name || '') })).filter(m => m.slug && m.slug.length <= 200);
        if (!list.length) throw mapError(404);
        caches.set(cacheKey, list);
        return { models: list, source: '服务商实时目录' };
      } catch (error) {
        return { models: builtin(), source: '内置清单（目录刷新失败，未验证可用性）', warning: error.code ? error.message : mapError(0).message };
      }
    },
    async streamChat(opts) {
      if (!opts.key) throw mapError(401);
      const input = buildInput(opts.messages);
      const payload = anthropic
        ? { model: opts.model, system: PROMPTS[opts.mode] || PROMPTS.normal, messages: input, max_tokens: 8192, stream: true }
        : { model: opts.model, messages: [{ role: 'system', content: PROMPTS[opts.mode] || PROMPTS.normal }, ...input], stream: true, ...(spec.id === 'openai' ? { stream_options: { include_usage: true } } : {}) };
      const attempt = () => new Promise((resolve, reject) => {
        let text = '', done = false, settled = false, buffer = '', frame = [], bytes = 0;
        let usage = null, request;
        const signal = opts.signal;
        const cleanup = () => { if (signal) signal.removeEventListener('abort', abort); };
        const finish = (error) => {
          if (settled) return;
          settled = true; cleanup();
          if (error) { error.partial = text; reject(error); if (request) request.destroy(); }
          else if (!done || !text.trim()) reject(Object.assign(new Error(done ? '回答没有正文，请换一个模型重试。' : '回答连接中断，已保留收到的文字，请重试。'), { partial: text, code: 'interrupted' }));
          else { if (usage) opts.onEvent('usage', usage); resolve(text.trim()); }
        };
        const abort = () => finish(canceled());
        if (signal && signal.aborted) return abort();
        function consume() {
          if (!frame.length || settled) return;
          const raw = frame.join('\n'); frame = [];
          if (raw === '[DONE]') { done = true; return; }
          let event;
          try { event = JSON.parse(raw); } catch (_) { finish(Object.assign(new Error('模型返回了无法读取的回答，请重试。'), { code: 'interrupted' })); return; }
          if (event.error || event.type === 'error') return finish(mapError(event.error && event.error.type === 'overloaded_error' ? 503 : 400, event));
          let delta = '';
          if (anthropic) {
            if (event.type === 'content_block_delta' && event.delta && event.delta.type === 'text_delta') delta = event.delta.text || '';
            if (event.type === 'message_delta' && event.delta && event.delta.stop_reason && event.delta.stop_reason !== 'end_turn' && event.delta.stop_reason !== 'stop_sequence') return finish(Object.assign(new Error('回答未完整生成，已保留收到的文字，请重试。'), { code: 'incomplete' }));
            if (event.type === 'message_stop') done = true;
            if (event.usage) usage = { ...usage, ...event.usage };
            if (event.message && event.message.usage) usage = event.message.usage;
          } else {
            const choice = event.choices && event.choices[0];
            delta = choice && choice.delta && choice.delta.content || '';
            if (choice && choice.finish_reason && choice.finish_reason !== 'stop') return finish(Object.assign(new Error('回答未完整生成，已保留收到的文字，请重试。'), { code: 'incomplete' }));
            if (event.usage) usage = event.usage;
          }
          if (delta) { text += delta; opts.onEvent('delta', { delta, text, html: safeMarkdown(text) }); }
        }
        const target = new URL(spec.base + (anthropic ? '/messages' : '/chat/completions'));
        request = https.request(target, { method: 'POST', headers: { ...headers(opts.key), 'Content-Type': 'application/json', Accept: 'text/event-stream' } }, res => {
          res.setEncoding('utf8');
          if (res.statusCode !== 200) {
            let raw = '';
            res.on('data', chunk => { raw += chunk; if (raw.length > 65536) finish(mapError(res.statusCode)); });
            res.on('end', () => finish(mapError(res.statusCode, network.parseMaybeJson(raw))));
          } else {
            res.on('data', chunk => {
              if (settled) return;
              buffer += chunk; bytes += Buffer.byteLength(chunk);
              if (bytes > 16 * 1024 * 1024 || buffer.length > 1024 * 1024) return finish(Object.assign(new Error('回答过长，已保留收到的文字。'), { code: 'incomplete' }));
              let index;
              while (!settled && (index = buffer.indexOf('\n')) >= 0) {
                const line = buffer.slice(0, index).replace(/\r$/, ''); buffer = buffer.slice(index + 1);
                if (!line) consume(); else if (line.startsWith('data:')) frame.push(line.slice(5).trimStart());
              }
            });
            res.on('end', () => { if (buffer.startsWith('data:')) frame.push(buffer.slice(5).trimStart()); consume(); finish(); });
          }
          res.on('error', () => finish(mapError(0)));
          res.on('aborted', () => finish(mapError(0)));
          res.on('close', () => { if (!res.complete) finish(mapError(0)); });
        });
        request.on('error', () => finish(signal && signal.aborted ? canceled() : mapError(0)));
        request.setTimeout(300000, () => finish(mapError(0)));
        if (signal) signal.addEventListener('abort', abort, { once: true });
        request.end(JSON.stringify(payload));
      });
      try { return await attempt(); }
      catch (error) {
        if (error.status !== 503 || error.partial || opts.signal && opts.signal.aborted) throw error;
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (opts.signal && opts.signal.aborted) throw canceled();
        return attempt();
      }
    }
  };
}
module.exports = { createProvider };
