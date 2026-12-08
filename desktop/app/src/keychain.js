'use strict';

const path = require('path');
const crypto = require('crypto');
const { runHelper } = require('./keychain-transport');
const { app } = require('electron');

const SERVICE = 'ChatBranch SIWC';
// 打包时经 --extra-resource 放到 Contents/Resources，避免放进 asar 后无法执行。
const HELPER = app.isPackaged
  ? path.join(process.resourcesPath, 'keychain-helper')
  : path.join(__dirname, '..', '..', 'helper', 'keychain-helper');

function accountFor(subject, clientId) {
  return crypto.createHash('sha256').update(String(subject) + '|' + String(clientId)).digest('hex').slice(0, 32);
}

// Serialize explicit operations so a delete cannot overtake an in-flight save.
let operationQueue = Promise.resolve();
function run(op, account, data, service = SERVICE) {
  const command = { op, service, account };
  if (data != null) command.data = Buffer.from(data, 'utf8').toString('base64');
  const task = operationQueue.then(() => runHelper(HELPER, command, {
    logDir: path.join(app.getPath('appData'), 'ChatBranch', 'logs')
  }));
  operationQueue = task.catch(() => {});
  return task;
}

async function save(subject, clientId, record) {
  const account = accountFor(subject, clientId);
  // 由 keychain 层统一序列化一次；调用方传入对象，避免二次 JSON 编码。
  const payload = typeof record === 'string' ? record : JSON.stringify(record);
  await run('save', account, payload);
  return account;
}

async function load(account) {
  const result = await run('load', account);
  if (!result.data) return null;
  let parsed;
  try { parsed = JSON.parse(Buffer.from(result.data, 'base64').toString('utf8')); }
  catch (_) { throw new Error('钥匙串中的凭证格式错误'); }
  // 兼容旧版本把 JSON 字符串再 JSON.stringify 一次留下的双重编码。
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); }
    catch (_) { throw new Error('钥匙串中的凭证格式错误'); }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('钥匙串中的凭证格式错误');
  }
  return parsed;
}

function remove(account) {
  return run('delete', account);
}

// API Key 独立命名空间；仍经 stdin 调用同一系统助手，不经过命令行或日志。
function apiSave(provider, id, key) { return run('save', id, key, 'Twig API Key · ' + provider); }
async function apiLoad(provider, id) {
  const result = await run('load', id, null, 'Twig API Key · ' + provider);
  return result.data ? Buffer.from(result.data, 'base64').toString('utf8') : '';
}
function apiRemove(provider, id) { return run('delete', id, null, 'Twig API Key · ' + provider); }
module.exports = { accountFor, save, load, remove, SERVICE, apiSave, apiLoad, apiRemove };
