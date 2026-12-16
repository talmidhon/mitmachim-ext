from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import os
os.chdir(Path(__file__).resolve().parent.parent)
class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()
    def do_GET(self):
        if self.path.split('?')[0] in ['/', '/unread', '/recent']:
            self.path = '/tests/fixture.html'
        super().do_GET()
ThreadingHTTPServer(('127.0.0.1', 8766), Handler).serve_forever()
