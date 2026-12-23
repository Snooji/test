import datetime
import json
import mimetypes
import os
import re
import tempfile
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

base=Path(__file__).resolve().parent
static=base.parents[1]/'client/public/map'  # the copy the game ships
nodes=json.loads((static/'map.json').read_text())
file=base/'menu-feedback.json'
allowed={f.name for f in static.iterdir() if f.suffix in ('.woff2','.svg','.txt')}|{'map.json','index.html','style.css','app.js'}
allowed.update('shots/'+k+'.jpg' for k in nodes)
lock=threading.Lock()
def encode(o):
    return (json.dumps(o,ensure_ascii=False,indent=2)+'\n').encode()
def read():
    return json.loads(file.read_bytes()) if file.exists() else {'version':1,'notes':[]}
def write(data):
    with tempfile.NamedTemporaryFile(dir=file.parent,delete=False) as tmp:
        tmp.write(encode(data));tmp.flush();os.fsync(tmp.fileno())
    os.replace(tmp.name,file)
def reply(h,b,mime='application/json; charset=utf-8',code=200,body=True):
    h.send_response(code)
    h.send_header('Content-Type',mime)
    h.send_header('X-Content-Type-Options','nosniff')
    h.send_header('Cache-Control','no-store' if 'json' in mime or 'html' in mime or 'css' in mime or 'javascript' in mime else 'private,max-age=3600')
    h.send_header('Content-Length',str(len(b)))
    h.end_headers()
    if body:h.wfile.write(b)
def get(h,path,body):
    if path=='map/notes':
        with lock:payload=encode(read())
        return reply(h,payload,body=body)
    f='index.html' if path in ['map','map/'] else path[4:]
    if f not in allowed or not (static/f).is_file():return h.send_error(404)
    return reply(h,(static/f).read_bytes(),mimetypes.guess_type(f)[0] or 'application/octet-stream',body=body)
def post(h):
    if urlsplit(h.path).path!='/map/notes':return h.send_error(404)
    if h.headers.get('X-Menu-Review')!='1' or h.headers.get('Sec-Fetch-Site','same-origin') not in ('same-origin','none') or h.headers.get_content_type()!='application/json':
        return h.send_error(403)
    try:
        size=int(h.headers.get('Content-Length',0))
        if not 0<size<=64000:raise ValueError
        req=json.loads(h.rfile.read(size))
        k=req['node'];i=req['id'];a=req['action']
        if k not in nodes or not re.fullmatch(r'[0-9a-f-]{20,48}',i) or a not in ('add','edit','resolve','reopen'):raise ValueError
        if a in ('add','edit'):
            txt=req['text'].strip()
            if not 0<len(txt)<=6000: raise ValueError
            txt.encode()
        with lock:
            data=read()
            note=next((m for m in data['notes'] if m['id']==i),None)
            now=datetime.datetime.now(datetime.UTC).isoformat(timespec='seconds')
            if a=='add':
                if not note:
                    note={'id':i,'node':k,'screen':nodes[k]['title'],'group':nodes[k]['group'],'text':txt,'resolved':False,'created':now,'updated':now,'revision':1}
                    data['notes'].append(note)
                elif note['node']!=k or note['text']!=txt:return reply(h,encode(data),code=409)
            else:
                if not note or note['node']!=k or note['revision']!=req['revision']:return reply(h,encode(data),code=409)
                if a=='edit':note['text']=txt
                else:note['resolved']=a=='resolve'
                note['updated']=now;note['revision']+=1
            write(data)
        reply(h,encode(data))
    except (ValueError,TypeError,AttributeError,KeyError):h.send_error(400)
def demo(h,content):
    query=parse_qs(urlsplit(h.path).query)
    key=query.get('screen',[''])[0]
    n=nodes.get(key)
    extra="""<script>
    document.addEventListener('click',e=>{if(e.target.closest('[data-view]'))window.currentNode=e.target.closest('[data-view]').dataset.view},true);
    const mapButton=document.createElement('button');
    mapButton.textContent="Menu map & notes ↗";mapButton.style.width='100%';mapButton.style.marginBottom='8px';
    mapButton.onclick=()=>window.open('/map/#'+(window.currentNode||'home'),'_blank','noopener');
    document.querySelector('#screenList').append(mapButton);
    </script>"""
    if n:
        extra+='<script>'+ (static/'launch.js').read_text()+'\nwindow.currentNode='+json.dumps(key)+'; const initScreen=()=>{if(!window.jump)return setTimeout(initScreen,40);visit('+json.dumps(n)+')};initScreen()</script>'
    return content.replace(b'</body></html>',extra.encode()+b'</body></html>')
