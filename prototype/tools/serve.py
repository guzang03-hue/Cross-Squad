"""개발 서버: 캐시를 끈 정적 서버. 이미지를 다시 구워도 새로고침만 하면 바로 보인다.

  python tools/serve.py 5541
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class NoCache(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5541
    root = Path(__file__).resolve().parents[1]
    ThreadingHTTPServer(("", port), partial(NoCache, directory=str(root))).serve_forever()
