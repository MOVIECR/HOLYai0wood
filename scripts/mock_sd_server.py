#!/usr/bin/env python3
"""Mock local sd-server (puerto 8368) para probar de extremo a extremo el adaptador
`/sdcpp/v1/{capabilities,vid_gen,jobs,view}` y la telemetría sin GPU.

No genera video real: devuelve un fotograma PNG válido y progreso simulado.
Uso: python3 scripts/mock_sd_server.py
"""

from __future__ import annotations

import json
import math
import struct
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

JOBS: dict[str, dict] = {}


def tiny_png(r: int = 90, g: int = 12, b: int = 20) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    w = h = 64
    rows = b"".join(b"\x00" + bytes([r, g, b]) * w for _ in range(h))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) \
        + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _json(self, code: int, obj: dict):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/sdcpp/v1/capabilities":
            self._json(200, {"native": True, "model": "mock-h3-q4_k_m", "supported_modes": ["image", "video"]})
            return
        if u.path.startswith("/sdcpp/v1/jobs/"):
            jid = u.path.rsplit("/", 1)[-1]
            job = JOBS.get(jid)
            if not job:
                self._json(404, {"error": "not found"})
                return
            elapsed = time.time() - job["created"]
            pct = min(1.0, elapsed / job["duration"])
            if pct >= 1.0:
                job["status"] = "completed"
                job["result"] = {"filename": f"{jid}.png", "kind": job["kind"]}
            else:
                job["status"] = "running"
            job["progress"] = {"stage": "sample", "completed": int(pct * job["frames"]),
                               "total": job["frames"], "unit": "frame"}
            self._json(200, job)
            return
        if u.path == "/sdcpp/v1/view":
            name = parse_qs(u.query).get("filename", ["mock.png"])[0]
            data = tiny_png()
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        self._json(404, {"error": "not found"})

    def do_POST(self):
        u = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")
        if u.path in ("/sdcpp/v1/vid_gen", "/sdcpp/v1/img_gen"):
            jid = f"job_{len(JOBS) + 1:03d}"
            frames = int(body.get("n_frames") or 1)
            JOBS[jid] = {"id": jid, "kind": "video" if u.path.endswith("vid_gen") else "image",
                         "status": "queued", "created": time.time(), "duration": 0.15,
                         "frames": frames, "prompt": body.get("prompt", "")}
            self._json(202, JOBS[jid])
            return
        self._json(404, {"error": "not found"})


if __name__ == "__main__":
    print("mock sd-server en 0.0.0.0:8368", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8368), Handler).serve_forever()
