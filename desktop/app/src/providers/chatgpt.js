
'use strict';
const account = require('../account');
const { streamResponses } = require('../responses');
module.exports = {
  id: 'chatgpt', label: 'ChatGPT 会员',
  mapError: error => error,
  async listModels({ refresh }) {
    try { return { models: await account.listModels(!!refresh), source: 'ChatGPT 账户目录' }; }
    catch (error) {
      // 回退仅供展示；发送仍由原 assertModel 核验账户目录，不能凭内置名称推断资格。
      return { models: ['gpt-4.1', 'gpt-5'].map(slug => ({ slug, display_name: slug })), source: '内置清单（未验证套餐资格）', warning: error.message };
    }
  },
  streamChat: streamResponses
};
