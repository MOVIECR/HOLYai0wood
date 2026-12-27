#!/usr/bin/env python3
"""Pruebas del render pagado MiniMax-H3 en fal.ai (sin red ni gasto)."""
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("render_fal_h3", ROOT / "scripts" / "render_fal_h3.py")
mod = importlib.util.module_from_spec(spec)
sys.modules["render_fal_h3"] = mod
spec.loader.exec_module(mod)


class TestFalH3(unittest.TestCase):
    def test_precio_y_telemetria_sin_fabricar_vram(self):
        self.assertEqual(mod.PRECIO_POR_SEGUNDO["768P"], 0.06)
        calls = []

        def fake_fal(method, url, key, payload=None, timeout=60):
            calls.append((method, url.split("/minimax/h3/")[-1], payload))
            if method == "POST":
                return {"request_id": "req_test_1"}
            if url.endswith("/status"):
                return {"status": "COMPLETED", "request_id": "req_test_1"}
            return {"video": {"url": "https://fal.media/fake.mp4"}}

        class FakeRes:
            def read(self):
                return b"MP4FAKE"
            def __enter__(self):
                return self
            def __exit__(self, *a):
                return False

        orig_fal, orig_urlopen = mod.fal_request, mod.urllib.request.urlopen
        mod.fal_request = fake_fal
        mod.urllib.request.urlopen = lambda url, timeout=120: FakeRes()
        try:
            result, elapsed_ms, media = mod.render_shot("ultra gore a todo color", 10, "768P", "CLAVE")
        finally:
            mod.fal_request, mod.urllib.request.urlopen = orig_fal, orig_urlopen
        self.assertEqual(media, b"MP4FAKE")
        self.assertGreaterEqual(elapsed_ms, 0)
        self.assertEqual(calls[0][0], "POST")
        self.assertEqual(calls[0][2]["duration"], 10)
        self.assertEqual(calls[0][2]["resolution"], "768P")
        self.assertFalse(calls[0][2]["enable_safety_checker"])

    def test_dry_run_valida_contrato_sin_gastar(self):
        with tempfile.TemporaryDirectory() as d:
            contract = {"proyecto_id": "romero_en_ruinas", "escenas": [{"plano_id": 1, "prompt_visual": "x"}] * 6}
            src = Path(d) / "guion_produccion.json"
            src.write_text(json.dumps(contract), encoding="utf-8")
            sys.argv = ["render_fal_h3.py", "--contract", str(src), "--out", d, "--dry-run"]
            self.assertEqual(mod.main(), 0)


if __name__ == "__main__":
    unittest.main()
