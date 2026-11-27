"""ChatGPT 창에서 생성한 이미지를 받는 로컬 수신 서버 (127.0.0.1 전용, 개발용).
브라우저가 이미지를 base64 조각으로 나눠 GET /chunk 요청으로 보내면 모아서 tools/incoming/ 에 저장한다."""
import base64
import re
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

OUT = Path(__file__).resolve().parent / "incoming"
OUT.mkdir(exist_ok=True)
PARTS: dict[str, dict[int, str]] = {}
GIF = base64.b64decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7")


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if u.path.startswith("/asset/"):
            # ChatGPT 창에 참조 이미지로 첨부하기 위해 프로젝트 이미지를 CORS 허용으로 내보낸다 (prototype 폴더 안 png 만)
            root = OUT.parents[1]
            rel = u.path[len("/asset/"):]
            f = (root / rel).resolve()
            if root in f.parents and f.suffix.lower() in (".png", ".jpg") and f.exists():
                data = f.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Access-Control-Allow-Origin", "https://chatgpt.com")
                self.end_headers()
                self.wfile.write(data)
            else:
                self.send_response(404)
                self.end_headers()
            return
        if u.path == "/chunk":
            name = re.sub(r"[^A-Za-z0-9_.-]", "_", q["name"][0])
            i, n = int(q["i"][0]), int(q["n"][0])
            PARTS.setdefault(name, {})[i] = q["d"][0]
            if len(PARTS[name]) == n:
                data = base64.b64decode("".join(PARTS[name][k] for k in range(n)))
                (OUT / name).write_bytes(data)
                print(f"saved {name} {len(data)}", flush=True)
                del PARTS[name]
        self.send_response(200)
        self.send_header("Content-Type", "image/gif")
        self.end_headers()
        self.wfile.write(GIF)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5530
    HTTPServer(("127.0.0.1", port), H).serve_forever()
