'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const WAIT_MS = 90000;
const LIMIT = 1024 * 1024;
const MESSAGES = {
  timeout: '等待系统钥匙串超过 90 秒，已停止本次读取。请查看是否有被遮挡的系统授权窗口，处理后再点击「重试连接」；若没有窗口，请提供本地诊断日志。',
  denied: '钥匙串未授权本次访问。若要连接，请点击「重试连接」，并在 macOS 授权窗口中选择「允许」；若系统未显示窗口，请提供本地诊断日志。',
  canceled: '本次钥匙串授权已取消。若要连接，请点击「重试连接」并完成系统授权。',
  interaction: 'macOS 不允许当前读取显示授权窗口。请解锁 Mac，回到桌面打开 Twig 后再点击「重试连接」；仍失败时请提供本地诊断日志。',
  launch: '本机凭证助手无法启动。请从新安装包重新复制 Twig 后打开；仍失败时请提供本地诊断日志。',
  protocol: '本机凭证助手返回异常或提前退出。请使用新安装包重新打开 Twig，并提供本地诊断日志。',
  keychain: '系统钥匙串返回了其他错误。请提供本地诊断日志中的错误码，以便定位；已有会话保留。',
  overflow: '本机凭证助手输出超过安全上限，已停止本次读取。请提供本地诊断日志。'
};

// No account, service, payload, stdout/stderr text or OS error messages enter logs.
function runHelper(helper, command, options = {}) {
  const timeoutMs = options.timeoutMs || WAIT_MS;
  const start = Date.now();
  return new Promise((resolve, reject) => {
    let child, timer, settled = false, stdout = '', stdoutBytes = 0, stderrBytes = 0;
    let stage = 'spawn', stageBuffer = '', exitCode = null, signal = null, secStatus = null;
    let timedOut = false, failure = null, reapTimer;
    const finish = (kind, value, systemCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(reapTimer);
      const metadata = {
        at: new Date().toISOString(), helper, op: ['load', 'save', 'delete'].includes(command.op) ? command.op : 'unknown',
        exitCode, signal, secStatus, elapsedMs: Date.now() - start, stage,
        outcome: kind || 'success', stdoutBytes, stderrBytes,
        systemCode: ['ENOENT', 'EACCES', 'ENOEXEC', 'EPIPE'].includes(systemCode) ? systemCode : null
      };
      let logWritten = false;
      if (options.logDir) {
        try {
          fs.mkdirSync(options.logDir, { recursive: true, mode: 0o700 });
          const log = path.join(options.logDir, 'keychain-diagnostics.jsonl');
          // Bound diagnostic growth without ever copying raw process output.
          if (fs.existsSync(log) && fs.statSync(log).size > LIMIT) fs.renameSync(log, log + '.previous');
          fs.appendFileSync(log, JSON.stringify(metadata) + '\n', { mode: 0o600 });
          fs.chmodSync(log, 0o600);
          logWritten = true;
        } catch (_) { /* Display logging failure explicitly below. */ }
      }
      stdout = '';
      if (!kind) { resolve(value); return; }
      let message = MESSAGES[kind] || MESSAGES.keychain;
      if (Number.isInteger(secStatus)) message += '（系统码 ' + secStatus + '）';
      message += logWritten ? ' 诊断位置：应用数据目录 ChatBranch/logs/keychain-diagnostics.jsonl。' : ' 本地诊断日志未能写入。';
      reject(Object.assign(new Error(message), { code: 'keychain_' + kind, secStatus }));
    };
    const stop = kind => {
      if (settled || failure) return;
      failure = kind;
      // Kill only our direct helper; never signal any other process or group.
      if (child && child.pid) child.kill('SIGKILL');
      // Normally close records the actual exit/signal. Bound even broken pipes.
      reapTimer = setTimeout(() => finish(kind), 1000);
    };
    try {
      child = spawn(helper, [], {
        cwd: path.dirname(helper), env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true
      });
    } catch (error) { finish('launch', null, error.code); return; }
    timer = setTimeout(() => { timedOut = true; stop('timeout'); }, timeoutMs);
    child.once('spawn', () => { stage = 'started'; });
    child.once('error', error => finish('launch', null, error.code));
    child.stdin.on('error', () => { if (!settled && !failure) stop('protocol'); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (settled) return;
      stdoutBytes += Buffer.byteLength(chunk);
      if (stdoutBytes > LIMIT) { stop('overflow'); return; }
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => {
      if (settled) return;
      stderrBytes += Buffer.byteLength(chunk);
      if (stderrBytes > LIMIT) { stop('overflow'); return; }
      stageBuffer += chunk;
      const lines = stageBuffer.split('\n');
      stageBuffer = lines.pop().slice(-128);
      for (const line of lines) {
        if (['request_received', 'security_call', 'security_return'].includes(line)) stage = line;
        const match = /^sec_status=(-?\d{1,10})$/.exec(line);
        if (match) secStatus = Number(match[1]);
      }
    });
    child.once('exit', (code, sig) => { exitCode = code; signal = sig; });
    child.once('close', (code, sig) => {
      exitCode = code; signal = sig;
      if (settled) return;
      if (failure || timedOut) { finish(failure || 'timeout'); return; }
      let parsed;
      try { parsed = JSON.parse(stdout.trim()); } catch (_) { finish('protocol'); return; }
      if (Number.isInteger(parsed.status)) secStatus = parsed.status;
      if (parsed.ok === true && code === 0) { finish(null, parsed); return; }
      if (secStatus === -25293) finish('denied');
      else if (secStatus === -128) finish('canceled');
      else if (secStatus === -25308 || secStatus === -25315) finish('interaction');
      else finish(secStatus == null ? 'protocol' : 'keychain');
    });
    child.stdin.end(JSON.stringify(command) + '\n');
  });
}

module.exports = { runHelper, WAIT_MS, MESSAGES };
