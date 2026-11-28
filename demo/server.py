"""Serve the demo and OpenAlex discovery on this computer only."""

import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from urllib.parse import urlsplit

from discovery import DiscoveryError, discover


class DemoHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(Path(__file__).resolve().parent), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path == "/api/status":
            self.send_json(200, {"discovery": True})
        else:
            super().do_GET()

    def do_POST(self):
        if self.path != "/api/discover":
            self.send_json(404, {"error": "找不到接口。"})
            return
        port = self.server.server_port
        origins = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}
        if self.headers.get("Origin") not in (None, *origins):
            self.send_json(403, {"error": "请从本地 Demo 页面调用此接口。"})
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(415, {"error": "请求格式应为 JSON。"})
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 12 * 1024 * 1024:
                raise DiscoveryError("请求为空或文件过大。")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict) or any(not isinstance(payload.get(key, ""), str) for key in ("mode", "query", "pdf")):
                raise DiscoveryError("请提交有效的论文或研究方向。")
            result = discover(payload.get("mode"), payload.get("query", ""), payload.get("pdf", ""))
        except (ValueError, UnicodeError):
            self.send_json(400, {"error": "无法解析请求。"})
        except DiscoveryError as error:
            self.send_json(422, {"error": str(error)})
        else:
            self.send_json(200, result)

    def send_json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), DemoHandler) as server:
        print(f"PaperMaper: http://127.0.0.1:{args.port}/", flush=True)
        server.serve_forever()
