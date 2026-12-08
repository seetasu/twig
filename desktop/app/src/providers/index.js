
'use strict';
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, readJson, atomicWrite } = require('../common');
const keychain = require('../keychain');
const chatgpt = require('./chatgpt');
const cli = require('./cli');
const catalog = require('./catalog');
const { createProvider } = require('./api-key');
const adapters = new Map([chatgpt, cli, ...catalog.map(createProvider)].map(p => [p.id, p]));
const FILE = path.join(DATA_DIR, 'providers.json');
const secrets = new Map();
const BOUNDARIES = [
  'Claude Free/Pro/Max 的订阅 OAuth 禁止用于第三方软件，可能导致封号；Twig 只提供 Claude API Key。',
  'Google 个人 AI Pro/Ultra 已停止向 Gemini CLI 之外的第三方提供额度；复用 Gemini CLI OAuth 属于违规，请使用 Google AI Studio API Key 或 Vertex。Twig 当前提供 AI Studio Key。',
  'OpenAI 会员额度共享目前仅对获批合作方或开源集成开放；历史用量或登录成功均不能证明当前额度可用，也不能证明已取得 direct scope 资格。'
];
function read() { const data = readJson(FILE, {}); return { active: data.active || 'chatgpt', profiles: Array.isArray(data.profiles) ? data.profiles : [] }; }
function write(data) { atomicWrite(FILE, JSON.stringify(data, null, 2) + '\n', 0o600); }
function resolve(id) {
  const state = read();
  const selected = id || state.active;
  const profile = state.profiles.find(p => p.id === selected);
  const adapter = adapters.get(profile ? profile.provider : selected);
  if (!adapter) throw new Error('接入方式已不存在，请重新选择。');
  return { adapter, profile, selected };
}
async function keyFor(profile) {
  if (!profile) return '';
  if (secrets.has(profile.id)) {
    const value = secrets.get(profile.id);
    if (value instanceof Error) throw value;
    return value;
  }
  try { const key = await keychain.apiLoad(profile.provider, profile.id); secrets.set(profile.id, key); return key; }
  catch (error) { secrets.set(profile.id, error); throw error; }
}
async function state(refresh) {
  const data = read();
  const detection = await cli.detect(refresh);
  return { active: data.active, profiles: data.profiles, providers: catalog.map(({ id, label }) => ({ id, label })), boundaries: BOUNDARIES,
    cliAvailable: detection.usable, cliChecks: detection.checks };
}
async function select(id) {
  const selected = resolve(id);
  if (selected.adapter.id === 'codex-cli' && !(await cli.detect(false)).usable) throw new Error('本机 CLI 未就绪，请重新检测。');
  const data = read(); data.active = selected.selected; write(data); return state(false);
}
async function add(body) {
  const provider = catalog.find(p => p.id === body.provider);
  const key = String(body.key || '').trim();
  if (!provider || !key || key.length > 4096 || /[\r\n\x00-\x1f]/.test(key)) throw new Error('请选择服务商并填写有效的 API Key。');
  const label = String(body.label || '默认 Key').trim().slice(0, 48);
  // 禁止把 Key 本身当作名称持久化或回显。
  if (label === key || /(?:sk-|AIza)[A-Za-z0-9_-]{12,}/.test(label)) throw new Error('名称请填写用途，不要填写 API Key。');
  const id = crypto.randomUUID();
  await keychain.apiSave(provider.id, id, key);
  secrets.set(id, key);
  const data = read(); data.profiles.push({ id, provider: provider.id, label }); data.active = id; write(data);
  return state(false);
}
async function remove(id) {
  const data = read(); const profile = data.profiles.find(p => p.id === id);
  if (!profile) throw new Error('找不到这条 Key 配置。');
  await keychain.apiRemove(profile.provider, profile.id); // 只有用户明确删除所选配置才删除它的专属条目。
  secrets.delete(profile.id);
  data.profiles = data.profiles.filter(p => p.id !== id);
  if (data.active === id) data.active = 'chatgpt'; write(data); return state(false);
}
async function listModels(id, refresh) {
  const { adapter, profile } = resolve(id);
  let key = '';
  if (refresh && profile) key = await keyFor(profile);
  return adapter.listModels({ key, refresh, cacheKey: profile ? profile.id : adapter.id });
}
async function streamChat(opts) {
  const { adapter, profile } = resolve(opts.provider);
  if (adapter.id !== 'chatgpt' && adapter.id !== 'codex-cli' && !profile) throw new Error('请先在接入设置中添加这个服务商的 API Key。');
  if (!opts.model || String(opts.model).length > 200) throw new Error('请先选择模型。');
  return adapter.streamChat({ ...opts, key: profile ? await keyFor(profile) : '', onEvent: opts.onEvent || (() => {}) });
}
function describe(id) { const { adapter, profile } = resolve(id); return { engine: 'codex', engineLabel: adapter.label + (profile ? ' · ' + profile.label : '') }; }
function retry(id) { const { profile } = resolve(id); if (profile) secrets.delete(profile.id); return { ok: true }; }
module.exports = { state, select, add, remove, listModels, streamChat, describe, retry };
