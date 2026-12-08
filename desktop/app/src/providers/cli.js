
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { buildInput, PROMPTS } = require('../responses');
const { safeMarkdown } = require('../common');
const { mapError } = require('./errors');
function executable(name) {
  const folders = [...String(process.env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.npm-global', 'bin'), '/usr/local/bin', '/opt/' + 'homebrew/bin'];
  for (const folder of folders) {
    const file = path.join(folder, name);
    try { fs.accessSync(file, fs.constants.X_OK); if (fs.statSync(file).isFile()) return file; } catch (_) { /* not installed */ }
  }
  return '';
}
function local(file, args) {
  return new Promise(resolve => execFile(file, args, { timeout: 5000, maxBuffer: 128 * 1024, windowsHide: true }, (error, stdout, stderr) => resolve({ ok: !error, output: String(stdout || '') + String(stderr || '') })));
}
let detected = null;
async function detect(refresh) {
  if (detected && !refresh) return detected;
  const codex = executable('codex');
  const gemini = executable('gemini');
  const claude = executable('claude');
  let usable = false;
  if (codex) {
    const [auth, help] = await Promise.all([local(codex, ['login', 'status']), local(codex, ['exec', '--help'])]);
    // 只支持能够忽略用户工具配置、使用临时会话的 CLI；不读取/复制 OAuth token。
    usable = auth.ok && help.ok && help.output.includes('--ignore-user-config') && help.output.includes('--ephemeral');
  }
  detected = { codex, usable, checks: [
    { name: 'codex', installed: !!codex, status: usable ? '已登录，可用；不代表当前额度可用' : '未安装、未登录或版本不支持隔离运行' },
    { name: 'gemini', installed: !!gemini, status: '不提供第三方订阅接入；请用 Google AI Studio API Key 或 Vertex' },
    { name: 'claude', installed: !!claude, status: '不提供第三方订阅接入；请用 Claude API Key' }
  ] };
  return detected;
}
module.exports = {
  id: 'codex-cli', label: '本机 Codex CLI', detect, mapError,
  async listModels() { return { models: [{ slug: 'cli-default', display_name: 'CLI 默认模型' }], source: '本机 CLI 默认设置（额度未验证）' }; },
  async streamChat(opts) {
    const state = await detect(false);
    if (!state.usable) throw new Error('本机 Codex CLI 尚未就绪，请先在 CLI 中完成登录，再重新检测。');
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'twig-cli-'));
    try {
      return await new Promise((resolve, reject) => {
        let text = '', buffer = '', completed = false, settled = false, usage;
        // 禁用用户配置、Shell、浏览器、Apps、hooks、持久历史；不向 CLI 提供任何本地项目。
        const args = ['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--json', '--color', 'never'];
        for (const feature of ['shell_tool', 'unified_exec', 'apps', 'hooks', 'browser_use', 'computer_use', 'code_mode_host']) args.push('--disable', feature);
        args.push('-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0', '-');
        const child = spawn(state.codex, args, { cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
        const stop = () => { try { process.kill(-child.pid, 'SIGTERM'); } catch (_) { try { child.kill(); } catch (_) {} } };
        const finish = error => {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (opts.signal) opts.signal.removeEventListener('abort', abort);
          if (error) { stop(); error.partial = text; reject(error); }
          else if (!completed || !text.trim()) reject(Object.assign(new Error('CLI 未完成回答，请检查本机登录或模型额度后重试。'), { code: 'interrupted', partial: text }));
          else { if (usage) opts.onEvent('usage', usage); resolve(text.trim()); }
        };
        const abort = () => finish(Object.assign(new Error('请求已取消'), { canceled: true, code: 'aborted' }));
        const timer = setTimeout(() => finish(mapError(0)), 300000);
        const consume = line => {
          let event; try { event = JSON.parse(line); } catch (_) { return; }
          if (event.type === 'turn.completed') { completed = true; usage = event.usage; }
          if (event.type === 'turn.failed' || event.type === 'error') finish(mapError(400, event));
          const item = event.item;
          if (event.type === 'item.completed' && item && item.type === 'agent_message' && item.text) {
            const delta = (text ? '\n\n' : '') + item.text; text += delta;
            opts.onEvent('delta', { delta, text, html: safeMarkdown(text) });
          }
        };
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', chunk => {
          if (settled) return;
          buffer += chunk;
          if (buffer.length > 1024 * 1024 || text.length > 16 * 1024 * 1024) return finish(new Error('CLI 回答过长，请缩短问题重试。'));
          let index; while ((index = buffer.indexOf('\n')) >= 0) { consume(buffer.slice(0, index)); buffer = buffer.slice(index + 1); }
        });
        child.stderr.resume(); // 不输出、不记录 CLI 原始报文。
        child.on('error', () => finish(mapError(0)));
        child.stdin.on('error', () => finish(mapError(0)));
        child.on('close', code => { if (buffer) consume(buffer); finish(code ? mapError(400) : null); });
        if (opts.signal) { if (opts.signal.aborted) return abort(); opts.signal.addEventListener('abort', abort, { once: true }); }
        child.stdin.end((PROMPTS[opts.mode] || PROMPTS.normal) + '\n只输出对话回答，不读取文件、不执行命令、不使用任何工具。\n' + JSON.stringify(buildInput(opts.messages)));
      });
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  }
};
