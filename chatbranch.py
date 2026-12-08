from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import webbrowser
import history
from history import rich as history_module_render

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get('TWIG_PORT', '47831'))
HOST = f'127.0.0.1:{PORT}'
URL = 'http://' + HOST

CODEX = shutil.which('codex') or str(Path.home() / '.local/bin/codex')
AGY = shutil.which('agy') or str(Path.home() / '.local/bin/agy')
CODEBUDDY = shutil.which('codebuddy') or str(Path.home() / '.local/bin/codebuddy')
ENV = {k: v for k, v in os.environ.items() if k not in ('OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN')}

LABELS = {'codex': 'ChatGPT', 'agy': 'Gemini', 'codebuddy': 'CodeBuddy'}
DEFAULT_ENGINE = 'codex'
ASK_TIMEOUT = 300
PROMPTS = {
    'normal': '你是深度调研与学习助手。请直接、清晰、结构化地回答最后一个用户问题，可参考上下文中的历史对话。不要调用任何本地工具或宣称修改文件。',
    'branch': '你是深度调研与学习助手。用户从前文划选了特定文字片段发起支线追问，请聚焦该引用片段与最后一个问题深入展开，不要大段重复父分支已经讲过的背景。不要调用任何本地工具。',
    'merge': '你是深度调研与学习助手。用户勾选了多条并行分支发起综合对比，请明确对比所选分支的核心结论、差异与分歧点，给出综合判断与下一步建议。不要调用任何本地工具。',
}


class EngineError(Exception):
    pass


class EngineTimeout(Exception):
    pass


class ClientGone(Exception):
    pass


def installed(path):
    return bool(path) and os.path.isfile(path) and os.access(path, os.X_OK)


def error_text(obj):
    if isinstance(obj, dict):
        for key in ('message', 'error', 'detail', 'text'):
            value = obj.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()[:300]
            if isinstance(value, dict) and value.get('message'):
                return str(value['message']).strip()[:300]
    return '未知错误'


_codex_cache = {'time': 0.0, 'connected': False}


def codex_status(refresh=False):
    # 与 agy_status 一致的短时缓存：已连接 30s、未连接 3s。
    # 避免每次提问都同步 spawn `codex login status` 阻塞首包。
    ok = installed(CODEX)
    connected = False
    if ok:
        now = time.monotonic()
        ttl = 30 if _codex_cache['connected'] else 3
        if not refresh and _codex_cache['time'] > 0 and now - _codex_cache['time'] < ttl:
            connected = _codex_cache['connected']
        else:
            try:
                result = subprocess.run([CODEX, 'login', 'status'], capture_output=True, text=True, env=ENV, timeout=8)
                connected = result.returncode == 0 and 'using ChatGPT' in (result.stdout + result.stderr)
            except (OSError, ValueError, subprocess.TimeoutExpired):
                connected = False
            _codex_cache['time'] = now
            _codex_cache['connected'] = connected
    hint = ''
    if not connected:
        hint = '未安装 ChatGPT / Codex CLI，请先安装 Codex CLI 后再连接。' if not ok else 'ChatGPT 尚未登录，请点击「连接 ChatGPT」或在终端运行 codex login。'
    return ok, connected, hint


_agy_cache = {'time': 0.0, 'connected': False}


def agy_status(refresh=False):
    ok = installed(AGY)
    connected = False
    if ok:
        now = time.monotonic()
        ttl = 30 if _agy_cache['connected'] else 3
        if not refresh and _agy_cache['time'] > 0 and now - _agy_cache['time'] < ttl:
            connected = _agy_cache['connected']
        else:
            try:
                result = subprocess.run([AGY, 'models'], capture_output=True, text=True, timeout=15)
                connected = result.returncode == 0 and 'gemini' in result.stdout.lower()
            except (OSError, ValueError, subprocess.TimeoutExpired):
                connected = False
            _agy_cache['time'] = now
            _agy_cache['connected'] = connected
    hint = ''
    if not connected:
        hint = '未安装 Gemini CLI（agy），请先安装 agy 后再连接。' if not ok else 'Gemini 尚未登录，请在 Gemini 应用中完成登录。'
    return ok, connected, hint


def codebuddy_status():
    ok = installed(CODEBUDDY)
    connected = False
    if ok:
        storage = Path.home() / '.codebuddy' / 'local_storage'
        connected = storage.is_dir() and any(storage.glob('entry_*.info'))
    hint = ''
    if not connected:
        hint = '未安装 CodeBuddy CLI，请先安装 CodeBuddy CLI 后再连接。' if not ok else 'CodeBuddy 尚未登录，请打开 WorkBuddy 或运行 codebuddy 完成登录。'
    return ok, connected, hint


def engine_status(engine, refresh=False):
    if engine == 'codex':
        return codex_status(refresh)
    if engine == 'agy':
        return agy_status(refresh)
    if engine == 'codebuddy':
        return codebuddy_status()
    return False, False, '未知的引擎：' + str(engine)


def engines(refresh=False):
    items = []
    for engine_id, label in LABELS.items():
        ok, connected, hint = engine_status(engine_id, refresh)
        items.append({'id': engine_id, 'label': label, 'installed': ok, 'connected': connected, 'hint': hint})
    default = next((item['id'] for item in items if item['connected']), DEFAULT_ENGINE)
    return items, default


def account_status():
    items, _ = engines()
    codex = next(item for item in items if item['id'] == 'codex')
    return {'connected': any(item['connected'] for item in items), 'codex': codex['connected'], 'engines': items}


def format_messages(messages):
    parts = []
    for item in messages or []:
        if isinstance(item, str):
            parts.append(item)
            continue
        if not isinstance(item, dict):
            parts.append(str(item))
            continue
        question = item.get('question') or item.get('content') or item.get('user') or item.get('text') or ''
        answer = item.get('answer') or ''
        prefix = ''
        if item.get('branch'):
            prefix += '[' + str(item['branch']) + '] '
        if item.get('quote'):
            prefix += '引用片段「' + str(item['quote']) + '」\n'
        if answer:
            parts.append(prefix + '问：' + str(question) + '\n答：' + str(answer))
        elif question:
            parts.append(prefix + '问：' + str(question))
        else:
            parts.append(prefix + str(item))
    return '\n\n'.join(parts)


def build_prompt(mode, messages):
    instruction = PROMPTS.get(mode) or PROMPTS['normal']
    context = format_messages(messages)
    if not context.strip():
        return instruction + '\n\n请直接回答用户的问题。'
    return instruction + '\n\n以下是分支对话上下文（最后一个问题为当前需要回答的问题）：\n' + context + '\n\n请根据最后一个问题给出回答。'


def engine_command(engine, prompt, output_path=None):
    if engine == 'codex':
        args = [CODEX, 'exec', '--json', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only']
        for feature in ('shell_tool', 'unified_exec', 'apps', 'plugins'):
            args.extend(['--disable', feature])
        if output_path:
            args.extend(['-o', str(output_path)])
        args.append('-')
        return args, prompt
    if engine == 'agy':
        return [AGY, '--output-format', 'stream-json', '--disable-slash-commands', '--sandbox', '-p', prompt], None
    if engine == 'codebuddy':
        return [CODEBUDDY, '-p', '--output-format', 'stream-json', '--include-partial-messages', '--tools', '', '--no-session-persistence', prompt], None
    raise EngineError('未知的引擎：' + str(engine))


CODEX_TOOL_TYPES = ('web_search', 'mcp_tool_call', 'command_execution')


def run_engine(engine, prompt, on_delta=None, on_event=None):
    """启动引擎并逐行解析流式 JSON。on_delta/on_event 抛异常时立即终止子进程。

    耗时日志只记录元数据（时钟、增量数、事件类型名），绝不记录提示词、引用或回答文本。
    """
    proc = None
    parts = []
    final_text = None
    started_at = time.monotonic()
    first_event_at = None
    first_text_at = None
    delta_count = 0
    event_types = []
    tool_item_ids = set()
    last_status = [None]

    def note_event(name):
        if isinstance(name, str) and name and name not in event_types:
            event_types.append(name)

    def send_status(event):
        # 去重同类工具状态，避免高频更新；仅透传真实工具/等待事件
        if on_event and event != last_status[0]:
            last_status[0] = event
            on_event(event)

    def emit(delta, replace=False):
        nonlocal first_text_at, delta_count
        if not delta and not replace:
            return
        if delta:
            delta_count += 1
            if first_text_at is None:
                first_text_at = time.monotonic()
        if replace:
            parts.clear()
            if delta:
                parts.append(delta)
        else:
            parts.append(delta)
        if on_delta:
            if replace:
                try:
                    on_delta(delta, replace=True)
                except TypeError:
                    on_delta(delta)
            else:
                on_delta(delta)

    try:
        with tempfile.TemporaryDirectory() as folder:
            output_path = os.path.join(folder, 'codex_last_message.txt') if engine == 'codex' else None
            args, stdin_prompt = engine_command(engine, prompt, output_path=output_path)
            with tempfile.TemporaryFile(mode='w+', encoding='utf-8') as errfile:
                proc = subprocess.Popen(args, cwd=folder, env=ENV if engine == 'codex' else os.environ,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=errfile,
                                        text=True, bufsize=1)
                if stdin_prompt is not None:
                    try:
                        proc.stdin.write(stdin_prompt)
                        proc.stdin.flush()
                    except (BrokenPipeError, OSError, ValueError):
                        pass
                try:
                    proc.stdin.close()
                except (BrokenPipeError, OSError, ValueError):
                    pass

                deadline = time.monotonic() + ASK_TIMEOUT
                accumulated = ''
                current_item_id = None
                last_agent_message = ''
                last_final_message = ''
                for line in proc.stdout:
                    if time.monotonic() > deadline:
                        raise EngineTimeout('等待回答超时，请重试')
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        obj = json.loads(line)
                    except (ValueError, TypeError):
                        continue
                    if not isinstance(obj, dict):
                        continue
                    if first_event_at is None:
                        first_event_at = time.monotonic()

                    if engine == 'codex':
                        kind = obj.get('type')
                        item = obj.get('item') or {}
                        item_type = item.get('type')
                        note_event(kind)
                        # first_event_at 已在首个合法 JSON 事件处记录；
                        # thread.started / turn.started 属于真实等待态，不发送任何伪造阶段。
                        # 只透传真实工具事件；reasoning 等类型一律不透传、不暴露
                        if kind in ('item.started', 'item.updated') and item_type in CODEX_TOOL_TYPES:
                            tool_item_ids.add(item.get('id'))
                            send_status({'state': 'tool', 'tool': item_type})
                        elif kind == 'item.completed' and item_type in CODEX_TOOL_TYPES:
                            item_id = item.get('id')
                            if (item_id in tool_item_ids or item_id is None) and first_text_at is None:
                                send_status({'state': 'waiting'})
                            tool_item_ids.discard(item_id)
                        if kind in ('item.started', 'item.updated', 'item.completed') and item_type == 'agent_message':
                            item_id = item.get('id')
                            new_text = item.get('text') or ''
                            phase = item.get('phase')
                            if not new_text:
                                continue
                            last_agent_message = new_text
                            if phase != 'commentary':
                                last_final_message = new_text
                            if current_item_id is None:
                                current_item_id = item_id
                                accumulated = new_text
                                emit(new_text, replace=False)
                            elif item_id is not None and item_id != current_item_id:
                                current_item_id = item_id
                                accumulated = new_text
                                emit(new_text, replace=True)
                            else:
                                if len(new_text) > len(accumulated) and new_text.startswith(accumulated):
                                    emit(new_text[len(accumulated):])
                                    accumulated = new_text
                                elif new_text != accumulated:
                                    emit(new_text, replace=True)
                                    accumulated = new_text
                        elif kind in ('error', 'turn.failed'):
                            raise EngineError(LABELS[engine] + ' 返回错误：' + error_text(obj))
                    elif engine == 'agy':
                        event = obj.get('event')
                        note_event(event)
                        if event == 'step_update':
                            step = obj.get('step_update') or {}
                            if step.get('step_type') == 'agent_response' and step.get('text_delta'):
                                emit(step['text_delta'])
                        elif event == 'result':
                            result = obj.get('result') or {}
                            if isinstance(result, dict):
                                if result.get('status') == 'SUCCESS':
                                    final_text = result.get('response') or ''
                                else:
                                    raise EngineError(LABELS[engine] + ' 返回错误：' + error_text(result))
                            else:
                                final_text = str(result)
                    elif engine == 'codebuddy':
                        kind = obj.get('type')
                        note_event(kind)
                        if kind == 'stream_event':
                            event = obj.get('event') or {}
                            if event.get('type') == 'content_block_delta':
                                delta = event.get('delta') or {}
                                if delta.get('type') == 'text_delta':
                                    emit(delta.get('text') or '')
                        elif kind == 'result':
                            if obj.get('is_error'):
                                raise EngineError(LABELS[engine] + ' 返回错误：' + error_text(obj))
                            final_text = str(obj.get('result') or '')

                proc.wait()
                if engine == 'codex':
                    try:
                        with open(output_path, encoding='utf-8') as fh:
                            file_text = fh.read().strip()
                    except OSError:
                        file_text = ''
                    if file_text:
                        final_text = file_text
                    elif last_final_message.strip():
                        final_text = last_final_message
                    elif last_agent_message.strip():
                        final_text = last_agent_message
                errfile.seek(0)
                stderr = errfile.read().strip()
                answer = final_text.strip() if isinstance(final_text, str) and final_text.strip() else ''.join(parts).strip()
                if not answer:
                    raise EngineError(LABELS[engine] + ' 未返回回答' + ('：' + stderr[-300:] if stderr else '，请检查账号登录状态后重试'))
                return answer
    finally:
        # 成功、取消、失败都只输出一行纯元数据；不含任何对话或回答内容
        def milliseconds(marker):
            return str(int((marker - started_at) * 1000)) if marker is not None else '-1'

        print('[Twig timing] engine=' + engine
              + ' first_event_ms=' + milliseconds(first_event_at)
              + ' first_text_ms=' + milliseconds(first_text_at)
              + ' done_ms=' + milliseconds(time.monotonic())
              + ' deltas=' + str(delta_count)
              + ' events=' + (','.join(event_types) if event_types else '-'),
              file=sys.stderr, flush=True)
        # 客户端取消或任何异常都确保子进程被回收，绝不留僵尸进程
        if proc is not None:
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.wait()
            else:
                proc.wait()
            for stream in (proc.stdin, proc.stdout):
                if stream is not None:
                    try:
                        stream.close()
                    except (OSError, ValueError):
                        pass


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data, kind='application/json', extra=None):
        body = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', kind + '; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    def sse_headers(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Connection', 'keep-alive')
        self.end_headers()
        # send_header('Connection: keep-alive') 会把 close_connection 置为 False；
        # 本服务器未使用 chunked 编码，若保持连接不关，浏览器将永远等不到流结束。
        self.close_connection = True

    def sse_send(self, event, payload):
        raw = ('event: ' + event + '\ndata: ' + json.dumps(payload, ensure_ascii=False) + '\n\n').encode('utf-8')
        try:
            self.wfile.write(raw)
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError) as error:
            raise ClientGone() from error

    def safe_sse(self, event, payload):
        try:
            self.sse_send(event, payload)
        except (ClientGone, BrokenPipeError, ConnectionResetError, OSError, ValueError):
            pass

    def do_GET(self):
        if self.headers.get('Host') != HOST:
            return self.reply(403, {})
        parsed = urlparse(self.path)
        path = parsed.path
        if path == '/sessions':
            with history.lock:
                return self.reply(200, history.records())
        if path.startswith('/session/'):
            try:
                return self.reply(200, history.read(history.path_for(path.split('/')[-1])))
            except (FileNotFoundError, ValueError, KeyError, IndexError):
                return self.reply(404, {'error': '找不到这段会话'})
        if path == '/':
            return self.reply(200, (ROOT / 'branch-chat-live.html').read_bytes(), 'text/html')
        if path == '/vendor/markdown-it.min.js':
            return self.reply(200, (ROOT / 'vendor' / 'markdown-it.min.js').read_bytes(), 'application/javascript')
        if path == '/favicon.ico':
            self.send_response(204)
            self.end_headers()
            return
        if path == '/engines':
            refresh = parse_qs(parsed.query).get('refresh', [''])[0] == '1'
            items, default = engines(refresh)
            return self.reply(200, {'engines': items, 'defaultEngine': default})
        if path == '/account':
            return self.reply(200, account_status())
        if path.startswith('/export/'):
            session_id = unquote(path[len('/export/'):].strip('/'))
            fmt = parse_qs(parsed.query).get('format', ['md'])[0].lower()
            if fmt != 'md':
                return self.reply(400, {'error': '暂不支持该导出格式，请使用 format=md'})
            try:
                data = history.read(history.path_for(session_id))
            except (FileNotFoundError, ValueError, KeyError, IndexError):
                return self.reply(404, {'error': '找不到这段会话'})
            filename = session_id.replace('"', '').replace('/', '').replace('\\', '')
            return self.reply(200, history.export_markdown(data).encode('utf-8'), 'text/markdown',
                              {'Content-Disposition': 'attachment; filename="' + filename + '.md"'})
        if path.startswith('/read/'):
            session_id = unquote(path[len('/read/'):].strip('/'))
            try:
                body = history.path_for(session_id).read_bytes()
            except (FileNotFoundError, ValueError, OSError):
                return self.reply(404, {'error': '找不到这段会话'})
            return self.reply(200, body, 'text/html')
        self.reply(404, {})

    def do_POST(self):
        if self.headers.get('Host') != HOST or self.headers.get('Origin') != URL:
            return self.reply(403, {})
        if 'application/json' not in self.headers.get('Content-Type', ''):
            return self.reply(403, {})
        path = urlparse(self.path).path
        try:
            length = int(self.headers.get('Content-Length', 0) or 0)
        except ValueError:
            return self.reply(400, {'error': '请求长度无效'})

        if path == '/save':
            if not 0 < length <= 25000000:
                return self.reply(413, {'error': '会话过大'})
            try:
                return self.reply(200, history.change(json.loads(self.rfile.read(length))))
            except RuntimeError as error:
                return self.reply(409, {'error': str(error)})
            except (ValueError, OSError):
                return self.reply(400, {'error': '会话数据格式错误'})
        if path == '/login':
            body = {}
            if length:
                try:
                    body = json.loads(self.rfile.read(length) or b'{}')
                except (ValueError, OSError):
                    body = {}
            engine = body.get('engine', DEFAULT_ENGINE) if isinstance(body, dict) else DEFAULT_ENGINE
            if engine not in LABELS:
                engine = DEFAULT_ENGINE
            ok, connected, _ = engine_status(engine)
            if engine == 'codex' and not connected:
                try:
                    subprocess.Popen([CODEX, 'login'], env=ENV)
                except OSError:
                    pass
            return self.reply(200, {})
        if path not in ('/ask', '/ask-stream'):
            return self.reply(404, {})
        if not 0 < length <= 500000:
            return self.reply(413, {'error': '对话内容过长'})
        try:
            payload = json.loads(self.rfile.read(length))
        except (ValueError, OSError):
            if path == '/ask-stream':
                self.sse_headers()
                return self.safe_sse('error', {'error': '请求格式错误，请检查 JSON 内容'})
            return self.reply(400, {'error': '请求格式错误，请检查 JSON 内容'})

        # 客户端显式指定合法引擎时只校验该引擎，避免缓存过期时同步探测全部三个 CLI
        explicit_engine = payload.get('engine') if isinstance(payload, dict) else None
        if not isinstance(explicit_engine, str) or explicit_engine not in LABELS:
            explicit_engine = None
        items = None
        default = explicit_engine
        if default is None:
            items, default = engines()
        if isinstance(payload, dict):
            engine = payload.get('engine') or default
            mode = payload.get('mode') or 'normal'
            messages = payload.get('messages') or []
        elif isinstance(payload, list):
            engine, mode, messages = default, 'normal', payload
        else:
            engine, mode, messages = default, 'normal', []
        if engine not in LABELS:
            engine = default
        if mode not in PROMPTS:
            mode = 'normal'
        if explicit_engine:
            ok, connected, hint = engine_status(explicit_engine)
            status = {'connected': connected, 'hint': hint}
        else:
            by_id = {item['id']: item for item in items}
            status = by_id.get(engine) or {'connected': False, 'hint': '未知引擎，请检查引擎配置'}
        if not status['connected']:
            message = status['hint'] or (LABELS[engine] + ' 尚未就绪，请先连接该引擎')
            if path == '/ask-stream':
                self.sse_headers()
                return self.safe_sse('error', {'error': message})
            return self.reply(401, {'error': message})

        prompt = build_prompt(mode, messages)
        if path == '/ask-stream':
            return self.ask_stream(engine, prompt)
        return self.ask(engine, prompt)

    def ask_stream(self, engine, prompt):
        self.sse_headers()
        # 提交即显示真实等待态，不编造假阶段
        self.safe_sse('status', {'state': 'waiting', 'engine': engine, 'engineLabel': LABELS[engine]})
        pushed = ['']
        last_render_at = [0.0]

        def on_delta(delta, replace=False):
            if replace:
                pushed[0] = delta
            else:
                pushed[0] += delta
            # ~60ms 节流；首次输出、replace 或含换行时立即渲染，避免高频小块重复渲染
            now = time.monotonic()
            force = last_render_at[0] == 0.0 or replace or ('\n' in delta)
            payload = {'delta': delta, 'text': pushed[0], 'replace': replace}
            if force or now - last_render_at[0] >= 0.06:
                last_render_at[0] = now
                payload['html'] = history_module_render(pushed[0])
            self.sse_send('delta', payload)

        def on_event(event):
            self.sse_send('status', event)

        try:
            answer = run_engine(engine, prompt, on_delta, on_event)
        except ClientGone:
            return  # 用户已取消，子进程已由 run_engine 的 finally 清理
        except EngineTimeout as error:
            return self.safe_sse('error', {'error': str(error)})
        except EngineError as error:
            return self.safe_sse('error', {'error': str(error)})
        except (OSError, ValueError) as error:
            return self.safe_sse('error', {'error': LABELS[engine] + ' 连接失败：' + str(error)})
        self.safe_sse('done', {'answer': answer, 'html': history_module_render(answer),
                               'engine': engine, 'engineLabel': LABELS[engine]})

    def ask(self, engine, prompt):
        try:
            answer = run_engine(engine, prompt)
        except EngineTimeout as error:
            return self.reply(504, {'error': str(error)})
        except EngineError as error:
            return self.reply(502, {'error': str(error)})
        except (OSError, ValueError) as error:
            return self.reply(502, {'error': LABELS[engine] + ' 连接失败：' + str(error)})
        return self.reply(200, {'answer': answer, 'html': history_module_render(answer),
                                'engine': engine, 'engineLabel': LABELS[engine]})


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    if os.environ.get('TWIG_NO_BROWSER') != '1':
        webbrowser.open(URL)
    server.serve_forever()
