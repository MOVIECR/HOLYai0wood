#!/usr/bin/env python3
"""Ruta Modal: plan/coste verificable sin token ni paquete modal ($0)."""
import importlib.util
import io
import json
import os
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("modal_h3", ROOT / "scripts" / "modal_h3.py")
mh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mh)


class TestModalH3(unittest.TestCase):
    def test_plan_guion_real(self):
        guion = mh.cargar_guion(ROOT / "guion_produccion.json")
        p = mh.plan(guion, "L4")
        self.assertEqual(p["escenas"], 6)
        self.assertGreater(p["frames_totales"], 1000)
        self.assertEqual(p["precio_usd_hora"], round(0.000206 * 3600, 2))
        self.assertGreater(p["estimacion_sin_calibrar"]["costo_total_con_cpu_ram_usd_aprox"], 0)
        self.assertLess(p["estimacion_sin_calibrar"]["costo_total_con_cpu_ram_usd_aprox"], 30.0)

    def test_componentes_y_binario(self):
        self.assertEqual(len(mh.COMPONENTES), 4)
        self.assertTrue(mh.COMPONENTES[0].endswith(".gguf"))
        self.assertTrue(mh.COMPONENTES[2].endswith(".safetensors"))
        self.assertIn("master-1339-75c49f8", mh.URL_BINARIO)
        self.assertIn("cuda12", mh.URL_BINARIO)

    def test_token_por_entorno(self):
        fantasma = Path("/nonexistent-home-xyz")
        env = {"MODAL_TOKEN_ID": "ak-test", "MODAL_TOKEN_SECRET": "as-test"}
        self.assertTrue(mh.token_presente(env=env, home=fantasma))
        self.assertFalse(mh.token_presente(env={}, home=fantasma))
        self.assertFalse(mh.token_presente(env={"MODAL_TOKEN_ID": "ak-test"}, home=fantasma))

    def test_extraer_zip_preserva_symlinks(self):
        import stat
        import tempfile
        import zipfile
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "libcudart.so.12.8").write_bytes(b"\x7fELF-real")
            zpath = base / "t.zip"
            with zipfile.ZipFile(zpath, "w") as zf:
                zf.write(base / "libcudart.so.12.8", "libcudart.so.12.8")
                info = zipfile.ZipInfo("libcudart.so.12")
                info.external_attr = (stat.S_IFLNK | 0o777) << 16
                zf.writestr(info, "libcudart.so.12.8")
            out = base / "out"
            mh._extraer_zip(zpath, out)
            enlace = out / "libcudart.so.12"
            self.assertTrue(enlace.is_symlink())
            self.assertEqual(enlace.read_bytes(), b"\x7fELF-real")

    def test_plan_max_planos_experimento(self):
        raiz = Path(__file__).parents[1]
        guion = mh.cargar_guion(raiz / "guion_produccion.json")
        p1 = mh.plan(guion, "L4", max_planos=1)
        self.assertEqual(p1["escenas"], 1)
        self.assertEqual(p1["frames_totales"], 226)

    def test_costo_render_tope(self):
        # 1200 s en L4: GPU $0,2472 + RAM 16 GiB $0,0426 + margen $0,02
        self.assertAlmostEqual(mh.costo_render_usd(1200, "L4"), 0.3098, places=3)
        self.assertLess(mh.costo_render_usd(900, "L4"), 3.0)
        self.assertGreater(mh.costo_render_usd(20000, "L4"), 3.0)

    def test_dry_run_sin_token(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = mh.main(["--dry-run", "--gpu", "T4"])
        self.assertEqual(rc, 0)
        salida = json.loads(buf.getvalue())
        self.assertEqual(salida["backend"], "modal")
        self.assertEqual(salida["gpu"], "T4")


if __name__ == "__main__":
    unittest.main()
