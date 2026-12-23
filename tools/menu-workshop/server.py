import webbrowser
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import copyfileobj
from urllib.parse import unquote, urlsplit

import flow_server
import map_server

root = Path(__file__).resolve().parent/'downloads'
items = {
    'Starside-Everything.zip': ('Download everything · UI, both demos and maps', 'application/zip'),
    'Starside-UI-v3.zip': ('Download redesigned UI kit only', 'application/zip'),
    'Menu-flow.md': ('Read layout and migration guide','text/plain; charset=utf-8'),
    'Added-assets.csv': ('New asset list','text/csv'),
    'Menu-redesign.html': ('Save redesigned demo','text/html; charset=utf-8'),
    'starside-ui-hd.zip': ('Download the redesigned HD kit', 'application/zip'),
    'starside-ui-hd-preview.png': ('See the new transparent sheet', 'image/png'),
    'just-move-it-transparent-png-kit.zip': ('Previous PNG kit (22 MB)', 'application/zip'),
    'jmi-transparent-kit-preview.png': ('Previous design preview', 'image/png'),
    'jmi-ui-and-asset-inventory.xlsx': ('Download inventory workbook', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    'jmi-asset-inventory.csv': ('Download inventory CSV', 'text/csv'),
    'jmi-redesign-labels.txt': ('Download short labels', 'text/plain; charset=utf-8'),
}
items={k:v for k,v in items.items() if (root/k).is_file()}
links = ''.join(f'<li><a href="/{escape(k)}">{escape(v[0])}</a></li>' for k,v in items.items())
index = ('''<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Just Move It! Downloads</title>
<style>
body{background:#101b28;color:#fff8f1;font:18px/1.55 system-ui;margin:0}
main{max-width:680px;margin:9vh auto;padding:0 24px}h1{line-height:1.12}
p{color:#ffeed7}ul{padding:0;list-style:none}li{margin:10px 0}
a{display:block;border:1px solid #547189;border-radius:9px;color:#72e9d5;
padding:12px 16px;background:#23364c}li:first-child a{border-color:#ff8a30;background:#ff8a30;color:#101b28;font-weight:700}img{width:100%;border-radius:12px;background:#f7f7f7}
</style><main><h1>Just Move It! downloads</h1><ul><li><a href="/flow/">New four-button demo</a></li><li><a href="/flowmap/">New flow map &amp; notes</a></li><li><a href="/map/">Original menu map &amp; feedback</a></li><li><a href="/demo/">Original demo</a></li><li><a href="/download-demo.html">Save the original demo</a></li></ul>
<p>4× PNGs, scalable artwork, fonts and sprite sheets for Beautiful Second Edition.</p><img src="/starside-ui-hd-preview.png" alt="Starside UI controls and artwork"><ul>'''
+links+'</ul></main></html>').encode()

class Downloads(BaseHTTPRequestHandler):
    def do_POST(self): (flow_server if self.path.startswith('/flowmap/') else map_server).post(self)
    def do_HEAD(self): self.serve(False)
    def do_GET(self): self.serve(True)

    def serve(self, body):
        path = unquote(urlsplit(self.path).path).lstrip('/')
        if path in ('flow','flow/'): return map_server.reply(self,(root/'Menu-redesign.html').read_bytes(),'text/html; charset=utf-8',body=body)
        if path=='flowmap' or path.startswith('flowmap/'):return flow_server.get(self,path,body)
        if path=='map' or path.startswith('map/'): return map_server.get(self,path,body)
        if path in ('demo','demo/','menus.html','download-demo.html'):
            content=(root/'menus.html').read_bytes()
            if path in ('demo','demo/'): content=map_server.demo(self,content)
            self.send_response(200)
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Content-Length',str(len(content)))
            self.send_header('Content-Disposition',('attachment' if path=='download-demo.html' else 'inline')+'; filename="menus.html"')
            self.end_headers()
            if body: self.wfile.write(content)
            return
        if not path:
            self.send_response(200)
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Content-Length',str(len(index)))
            self.end_headers()
            if body: self.wfile.write(index)
            return
        if path not in items:
            self.send_error(404)
            return
        file=root/path
        self.send_response(200)
        self.send_header('Content-Type',items[path][1])
        self.send_header('Content-Length',str(file.stat().st_size))
        self.send_header('Content-Disposition',('inline' if path.endswith('.png') else 'attachment')+f'; filename="{path}"')
        self.end_headers()
        if body:
            with file.open('rb') as f:
                copyfileobj(f,self.wfile)

if __name__=='__main__':
    http=ThreadingHTTPServer(('127.0.0.1',0),Downloads)
    url='http://127.0.0.1:'+str(http.server_port)+'/'
    print('Starside review at '+url+' (Ctrl+C to stop)',flush=True)
    webbrowser.open(url)
    http.serve_forever()
