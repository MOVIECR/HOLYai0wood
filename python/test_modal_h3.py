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
        env = {"MODAL_TOKEN_ID": "ak-test", "MODAL_TOKEN_SECRET": "as-test"}
        self.assertTrue(mh.token_presente(env=env, home=Path("/nonexistent-home-xyz")))
        self.assertFalse(mh.token_presente(env={}, home=Path("/nonexistent-home-xyz")) if
                         not (Path.home() / ".modal.toml").exists() else
                         mh.token_presente(env={"MODAL_TOKEN_ID": "ak-test"}, home=Path("/nonexistent-home-xyz")) is False)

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
