import html
import os
import json
import re
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import RLock
from uuid import UUID


ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / 'vendor'))
from markdown_it import MarkdownIt

URL = 'http://127.0.0.1:' + os.environ.get('TWIG_PORT', '47831')
DIR = ROOT / '会话记录'
DIR.mkdir(exist_ok=True)
lock = RLock()
esc = html.escape
md = MarkdownIt('commonmark', {'html': False, 'linkify': True}).enable(['table', 'linkify', 'strikethrough'])
md.validateLink = lambda url: url.lower().startswith(('https://', 'http://', 'mailto:'))
CSS = """
article{max-width:850px;margin:2rem auto;padding:0 1rem;font:16px/1.65 system-ui;color:#252923}
.rich{min-width:0;overflow-wrap:anywhere}.rich table{display:block;max-width:100%;overflow-x:auto;border-collapse:collapse;margin:12px 0}
.rich th,.rich td{padding:7px 10px;border:1px solid #ccd3cc;text-align:left}.rich th{background:#edf2ee}
.rich a{color:#245e8b;text-decoration:underline}.rich img{display:block;max-width:100%;height:auto;border-radius:6px;margin:10px 0}
.rich pre{overflow:auto}.rich p{margin:.6em 0}
"""
def rich(text):
    return md.render(text).replace('<a href=', '<a target="_blank" rel="noopener noreferrer" href=')

def write(path, body):
    with NamedTemporaryFile(mode='w', dir=DIR, encoding='utf8', delete=False) as f:
        f.write(body)
    Path(f.name).replace(path)

def page(title, body):
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(title)+'</title><style>'+CSS+'</style><article>'+body+'</article></html>'

def path_for(key):
    return DIR / (str(UUID(key))+'.html')

def read(path):
    return json.loads(path.read_text().split('<script type="application/json" id="record">',1)[1].split('</script>',1)[0])

def records():
    return [dict(id=x['id'],title=x['title']) for p in sorted(DIR.glob('????????-*.html'),key=lambda p:p.stat().st_mtime,reverse=True) for x in [read(p)]]

def index():
    rows = ''.join('<li><a href="'+r['id']+'.html">'+esc(r['title'])+'</a></li>' for r in records())
    write(DIR/'index.html', page('会话记录','<h1>会话记录</h1><a href="'+URL+'/">管理会话</a><ul>'+rows+'</ul>'))

def change(data):
    with lock:
        path = path_for(data['id'])
        old = read(path)['revision'] if path.exists() else 0
        if data['revision'] != old:
            raise RuntimeError('会话已在其他窗口更改，请刷新后重新打开')
        if data.get('delete'):
            path.unlink()
        else:
            data['revision'] = old+1
            title = data['title']
            body = ['<a href="index.html">全部会话</a> · <a href="'+URL+'/#'+path.stem+'">继续对话</a><h1>'+esc(title)+'</h1>']
            codes = {l['id']: l['code'] for l in data['lanes']}
            def sources(refs):
                return '、'.join('<a href="#'+esc(r['turnId'])+'">'+esc(codes.get(r['laneId'],'来源'))+'</a>' for r in refs)
            for lane in data['lanes']:
                body.append('<h2>'+esc(lane['code']+' '+lane['title'])+'</h2>')
                if lane['parentRefs']:
                    body.append('<p>分支来源 '+sources(lane['parentRefs'])+'</p>')
                if lane.get('originQuote'):
                    body.append('<blockquote>'+esc(lane['originQuote'])+'</blockquote>')
                for t in lane['turns']:
                    if t.get('mergeRefs'):
                        body.append('<p>合并自 '+sources(t['mergeRefs'])+'</p>')
                    quote = str(t.get('quote') or '')
                    if quote and quote != str(lane.get('originQuote') or ''):
                        body.append('<blockquote>引用 · “'+esc(quote)+'”</blockquote>')
                    body.append('<h3 id="'+esc(t['id'])+'">'+esc(t['user'])+'</h3><div class="rich">'+rich(t.get('aiPlain') or ('待发送' if t.get('draft') else '等待回答'))+'</div>')
            raw = json.dumps(data,ensure_ascii=False).replace('<',r'\u003c')
            write(path,page(title,''.join(body)+'<script type="application/json" id="record">'+raw+'</script>'))
        index()
        return {'revision':old+1}

def export_markdown(data):
    """把整棵分支树导出为结构化 Markdown。"""
    lines = ['# ' + str(data.get('title') or '未命名会话'), '']
    lanes = data.get('lanes') or []
    codes = {lane.get('id'): lane.get('code', '') for lane in lanes}
    def ref_codes(refs):
        return '、'.join(str(codes.get(r.get('laneId'), '来源')) for r in (refs or []))
    for lane in lanes:
        heading = (str(lane.get('code') or '') + ' ' + str(lane.get('title') or '')).strip()
        lines.append('## ' + heading)
        lines.append('')
        if lane.get('parentRefs'):
            lines.append('> 分支来源：' + ref_codes(lane['parentRefs']))
            lines.append('')
        if lane.get('originQuote'):
            lines.append('> 引用片段：「' + str(lane['originQuote']) + '」')
            lines.append('')
        lane_model = lane.get('model') or ''
        for turn in lane.get('turns') or []:
            if turn.get('mergeRefs'):
                lines.append('> 合并自：' + ref_codes(turn['mergeRefs']))
                lines.append('')
            if turn.get('quote'):
                lines.append('> 引用片段：「' + str(turn['quote']) + '」')
                lines.append('')
            lines.append('### Q: ' + str(turn.get('user') or ''))
            lines.append('')
            answer = turn.get('aiPlain') or turn.get('answer') or ''
            lines.append(str(answer) if str(answer).strip() else '（待回答）')
            lines.append('')
            source = turn.get('engineLabel') or turn.get('aiModel') or lane_model
            if source:
                lines.append('> 来源引擎：' + str(source))
                lines.append('')
    return '\n'.join(lines).rstrip() + '\n'

with lock:
    index()
