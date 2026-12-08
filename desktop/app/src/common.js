'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const MarkdownIt = require('markdown-it');
const { app } = require('electron');

// 桌面数据完全独立于网页版；沿用原 ChatBranch 数据目录以兼容已有桌面会话与账户配置，不迁移、不读取仓库里的「会话记录」。
const DATA_DIR = path.join(app.getPath('appData'), 'ChatBranch');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

const HOME_PAGE = 'Twig';

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function atomicWrite(file, body, mode) {
  const tmp = path.join(path.dirname(file), '.' + path.basename(file) + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp');
  fs.writeFileSync(tmp, body, { mode: mode || 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch (_) { /* noop */ }
    throw error;
  }
  try { fs.chmodSync(file, mode || 0o600); } catch (_) { /* noop */ }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

// 固定使用成熟 markdown-it 的安全配置：禁用原始 HTML，保留表格、链接、代码等，
// 链接统一在新窗口打开并加 noopener；不自行解析 Markdown，避免表格/链接回归。
const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  typographer: false
});
markdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx].attrSet('target', '_blank');
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  return self.renderToken(tokens, idx, options);
};

function safeMarkdown(source) {
  return markdown.render(String(source || ''));
}

// 额度/权限类错误统一映射为中文恢复提示；不编造额度、不无限重试。
const ERROR_TEXT = {
  subscription_sharing_user_not_eligible: '当前 ChatGPT 账户或工作区未获准在此应用中使用套餐额度。请检查账户资格，不要重复提交。',
  subscription_sharing_usage_limit_exceeded: 'ChatGPT 套餐用量已达上限（可能是账户或本应用限额）。请到「管理用量」查看并调整。',
  subscription_sharing_usage_unavailable: '暂时无法确认套餐用量，请稍后再试。',
  subscription_sharing_unsupported_capability: '请求包含当前路线不支持的能力，请更换模型或简化问题后重试。',
  subscription_sharing_route_not_supported: '请求路径不受支持，请更新 Twig 后重试。',
  subscription_sharing_invalid_user: '登录身份已失效，请在 ChatGPT 账户面板重新连接。',
  chatpass_v2_scope_not_authorized: '当前授权未包含套餐使用权限，请重新连接并允许使用 ChatGPT 套餐。',
  chatpass_v2_invalid_authorization_context: '当前授权的账户上下文不匹配，请重新连接 ChatGPT。',
  subscription_sharing_user_unavailable: '账户信息暂时不可用，请稍后再试。'
};

function friendlyError(entry) {
  const rawCode = entry && (entry.code ||
    (entry.error && entry.error.code) ||
    (typeof entry.error === 'string' ? entry.error : '') ||
    '');
  if (rawCode && ERROR_TEXT[rawCode]) {
    const usage = (rawCode === 'subscription_sharing_usage_limit_exceeded');
    return { message: ERROR_TEXT[rawCode], code: usage ? 'usage_limit' : rawCode, providerCode: rawCode };
  }
  const text = entry && (entry.message || (entry.error && entry.error.message) ||
    (typeof entry.error === 'string' ? entry.error : '') || entry.detail);
  return {
    message: text ? String(text).slice(0, 300) : '请求失败，请稍后重试',
    code: rawCode || '',
    providerCode: rawCode || ''
  };
}

module.exports = {
  DATA_DIR, HOME_PAGE, escapeHtml, isUuid, atomicWrite, readJson,
  safeMarkdown, ERROR_TEXT, friendlyError
};
