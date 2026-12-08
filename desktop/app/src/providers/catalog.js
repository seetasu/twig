
'use strict';
// 固定官方 HTTPS 地址；不接受任意代理 URL，防止凭证被送往其它主机。
module.exports = [
  { id: 'openai', label: 'OpenAI', base: 'https://api.openai.com/v1', models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-5'] },
  { id: 'anthropic', label: 'Anthropic Claude', base: 'https://api.anthropic.com/v1', protocol: 'anthropic', models: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-5'] },
  { id: 'gemini', label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-2.5-flash', 'gemini-2.5-pro'] },
  { id: 'deepseek', label: 'DeepSeek', base: 'https://api.deepseek.com', models: ['deepseek-v4-pro', 'deepseek-v4-flash'] },
  { id: 'moonshot', label: 'Kimi（Moonshot）', base: 'https://api.moonshot.cn/v1', models: ['kimi-k2-0905-preview', 'moonshot-v1-32k'] },
  { id: 'dashscope', label: '通义千问（DashScope · 中国站）', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-turbo', 'qwen-max'] }
];
