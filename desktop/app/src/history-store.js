'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, escapeHtml, isUuid, atomicWrite, safeMarkdown } = require('./common');

const SESSION_DIR = path.join(DATA_DIR, '会话记录');
fs.mkdirSync(SESSION_DIR, { recursive: true, mode: 0o700 });

let writeQueue = Promise.resolve();
const RECORD_OPEN = '<script type="application/json" id="record">';
const RECORD_CLOSE = '</script>';

const CSS = `
article{max-width:850px;margin:2rem auto;padding:0 1rem;font:16px/1.65 system-ui;color:#252923}
.rich{min-width:0;overflow-wrap:anywhere}.rich table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse;margin:12px 0}
.rich th,.rich td{padding:7px 10px;border:1px solid #ccd3cc;text-align:left}.rich th{background:#edf2ee}
.rich a{color:#245e8b;text-decoration:underline}.rich img{display:block;max-width:100%;height:auto;border-radius:6px;margin:10px 0}
.rich pre{overflow:auto}.rich p{margin:.6em 0}
`;

function pageHtml(title, body) {
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + '<title>' + escapeHtml(title) + '</title><style>' + CSS + '</style><article>' + body + '</article></html>';
}

function pathFor(id) {
  if (!isUuid(id)) throw new Error('会话编号无效');
  return path.join(SESSION_DIR, id + '.html');
}

function readFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf(RECORD_OPEN);
  if (start < 0) throw new Error('会话记录格式错误');
  const from = start + RECORD_OPEN.length;
  const end = text.indexOf(RECORD_CLOSE, from);
  if (end < 0) throw new Error('会话记录格式错误');
  return JSON.parse(text.slice(from, end));
}

function read(id) {
  return readFile(pathFor(id));
}

function records() {
  let files = [];
  try {
    files = fs.readdirSync(SESSION_DIR).filter((name) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.html$/i.test(name));
  } catch (_) { return []; }
  files.sort((a, b) => {
    try { return fs.statSync(path.join(SESSION_DIR, b)).mtimeMs - fs.statSync(path.join(SESSION_DIR, a)).mtimeMs; }
    catch (_) { return 0; }
  });
  const result = [];
  for (const name of files) {
    try {
      const item = readFile(path.join(SESSION_DIR, name));
      result.push({ id: item.id, title: item.title });
    } catch (_) { /* 跳过损坏的单条记录，不影响其它会话 */ }
  }
  return result;
}

function buildPage(data) {
  const title = String(data.title || '未命名会话');
  const body = ['<h1>' + escapeHtml(title) + '</h1>'];
  const lanes = Array.isArray(data.lanes) ? data.lanes : [];
  const codes = {};
  lanes.forEach((lane) => { codes[lane.id] = lane.code; });
  const sources = (refs) => (refs || []).map((ref) =>
    '<span>' + escapeHtml(codes[ref.laneId] || '来源') + '</span>').join('、');
  for (const lane of lanes) {
    body.push('<h2>' + escapeHtml(String(lane.code || '') + ' ' + String(lane.title || '')) + '</h2>');
    if (lane.parentRefs && lane.parentRefs.length) body.push('<p>分支来源 ' + sources(lane.parentRefs) + '</p>');
    if (lane.originQuote) body.push('<blockquote>' + escapeHtml(lane.originQuote) + '</blockquote>');
    for (const turn of (lane.turns || [])) {
      if (turn.mergeRefs && turn.mergeRefs.length) body.push('<p>合并自 ' + sources(turn.mergeRefs) + '</p>');
      const quote = String(turn.quote || '');
      if (quote && quote !== String(lane.originQuote || '')) body.push('<blockquote>引用 · “' + escapeHtml(quote) + '”</blockquote>');
      const answer = turn.aiPlain || (turn.draft ? '待发送' : '等待回答');
      body.push('<h3>' + escapeHtml(turn.user || '') + '</h3><div class="rich">' + safeMarkdown(answer) + '</div>');
    }
  }
  const raw = JSON.stringify(data).replace(/</g, '\\u003c');
  return pageHtml(title, body.join('') + RECORD_OPEN + raw + RECORD_CLOSE);
}

function writeIndex() {
  const rows = records().map((item) =>
    '<li><a href="' + encodeURIComponent(item.id) + '.html">' + escapeHtml(item.title) + '</a></li>').join('');
  atomicWrite(path.join(SESSION_DIR, 'index.html'), pageHtml('会话记录', '<h1>会话记录</h1><ul>' + rows + '</ul>'));
}

// 串行化写入并保留 revision 冲突检测，避免多窗口覆盖历史。
function change(data) {
  if (!data || !isUuid(data.id)) throw new Error('会话编号无效');
  const file = pathFor(data.id);
  const task = writeQueue.then(() => {
    let old = 0;
    if (fs.existsSync(file)) old = Number(readFile(file).revision || 0);
    if (Number(data.revision) !== old) {
      const error = new Error('会话已在其他窗口更改，请刷新后重新打开');
      error.conflict = true;
      throw error;
    }
    if (data.delete) {
      try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    } else {
      const next = Object.assign({}, data, { revision: old + 1 });
      atomicWrite(file, buildPage(next));
    }
    writeIndex();
    return { revision: old + 1 };
  });
  writeQueue = task.catch(() => {});
  return task;
}

function exportMarkdown(id) {
  const data = read(id);
  const lines = ['# ' + String(data.title || '未命名会话'), ''];
  const lanes = Array.isArray(data.lanes) ? data.lanes : [];
  const codes = {};
  lanes.forEach((lane) => { codes[lane.id] = lane.code || ''; });
  const refCodes = (refs) => (refs || []).map((ref) => String(codes[ref.laneId] || '来源')).join('、');
  for (const lane of lanes) {
    const heading = (String(lane.code || '') + ' ' + String(lane.title || '')).trim();
    lines.push('## ' + heading, '');
    if (lane.parentRefs && lane.parentRefs.length) lines.push('> 分支来源：' + refCodes(lane.parentRefs), '');
    if (lane.originQuote) lines.push('> 引用片段：「' + String(lane.originQuote) + '」', '');
    for (const turn of (lane.turns || [])) {
      if (turn.mergeRefs && turn.mergeRefs.length) lines.push('> 合并自：' + refCodes(turn.mergeRefs), '');
      if (turn.quote) lines.push('> 引用片段：「' + String(turn.quote) + '」', '');
      lines.push('### Q: ' + String(turn.user || ''), '');
      const answer = turn.aiPlain || turn.answer || '';
      lines.push(String(answer).trim() ? String(answer) : '（待回答）', '');
      const source = turn.engineLabel || turn.aiModel || lane.model;
      if (source) lines.push('> 来源引擎：' + String(source), '');
    }
  }
  return lines.join('\n').replace(/\n+$/, '') + '\n';
}

function readPage(id) {
  return fs.readFileSync(pathFor(id));
}

writeIndex();

module.exports = { records, read, change, exportMarkdown, readPage, pathFor };
