#!/usr/bin/env python3
"""Pruebas de P1 (telemetría estimado vs medido) y P2 (adapters + purga)."""
import asyncio
import base64
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline as pl  # noqa: E402


class TestContractAndAudit(unittest.TestCase):
    def test_footprint_and_grid_alignment(self):
        self.assertEqual(pl.align_h3_frames(10), 226)
        hw = pl.ConfiguracionHardware(perfil="local_low_vram",
                                      modelo_seleccionado="IHaBiS/MiniMax-H3-FITQ:FITQ-compact")
        m = pl.estimate_footprint(hw)
        self.assertEqual(m["estado"], "optimo")
        self.assertEqual(m["te_offload_mb"], 5376)
        self.assertLessEqual(m["vram_peak_mb"], m["vram_budget_mb"])
        chosen = pl.auto_select_model("local_low_vram")
        self.assertIsNotNone(chosen)
        self.assertEqual(chosen[1]["estado"], "optimo")

    def test_validate_contract_rejects_nonzero_budget(self):
        data = pl.local_screenplay({"title": "Romero", "synopsis": "Iglesia.", "num_scenes": 2})
        guion, audit = pl.validate_guion(data)
        self.assertIsNotNone(guion)
        self.assertTrue(audit["valid"])
        data["telemetria_cerebro"]["presupuesto_usado_usd"] = 0.05
        _, bad = pl.validate_guion(data)
        self.assertFalse(bad["valid"])


class TestTelemetryAndPurge(unittest.TestCase):
    def test_substitute_and_purge(self):
        self.assertEqual(pl.substitute({"p": "{PROMPT}", "n": ["{FRAMES}"]},
                                       {"PROMPT": "zombis", "FRAMES": "226"}),
                         {"p": "zombis", "n": ["226"]})
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "tmp_shot.txt"
            f.write_text("x")
            self.assertEqual(pl.purge_after_shot([f]), 1)
            self.assertFalse(f.exists())

    def test_render_shot_emits_estimated_vs_measured_jsonl(self):
        with tempfile.TemporaryDirectory() as d:
            work, telemetry = Path(d), Path(d) / "telemetria.jsonl"
            data = pl.local_screenplay({"title": "Romero", "synopsis": "Iglesia.", "num_scenes": 1})
            guion, audit = pl.validate_guion(data)
            cmd = [sys.executable, "-c", "import time; time.sleep(0.02)"]
            rec = asyncio.run(pl.render_shot(guion, guion.escenas[0], audit["metrics"],
                                             cmd, work, telemetry, measure=True))
            self.assertEqual(rec["status"], "ok")
            self.assertIn("estimado", rec)
            self.assertIn("medido", rec)
            self.assertIn("delta", rec)
            self.assertGreater(rec["elapsed_ms"], 0)
            self.assertIsInstance(rec["medido"]["ms_per_frame"], int)
            self.assertTrue(rec["cache_purged"])
            lines = telemetry.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(json.loads(lines[0])["plano_id"], 1)


class TestCalibration(unittest.TestCase):
    def test_calibrate_extracts_scales_from_real_telemetry(self):
        import calibrate
        with tempfile.TemporaryDirectory() as d:
            inp, out = Path(d) / "t.jsonl", Path(d) / "calibracion.json"
            inp.write_text("\n".join([
                json.dumps({"estimado": {"vram_peak_mb": 1000, "ms_per_frame": 200},
                            "medido": {"vram_peak_mb": 1100, "ms_per_frame": 250}}),
                json.dumps({"estimado": {"vram_peak_mb": 1000, "ms_per_frame": 200},
                            "medido": {"vram_peak_mb": 1300, "ms_per_frame": 300}}),
            ]), encoding="utf-8")
            res = calibrate.calibrate(calibrate.load_records([str(inp)]), out)
            self.assertTrue(res["calibrado"])
            self.assertEqual(res["muestras"], 2)
            self.assertEqual(res["vram_scale"], 1.2)
            self.assertEqual(res["ms_scale"], 1.375)
            self.assertEqual(json.loads(out.read_text())["presupuesto_usado_usd"], 0.0)
            # Los concept preview no calibran la fórmula
            prev = Path(d) / "preview.jsonl"
            prev.write_text(json.dumps({"estimado": {"ms_per_frame": 200},
                                        "medido": {"ms_per_frame": 1}, "preview": True}), encoding="utf-8")
            self.assertEqual(len(calibrate.load_records([str(inp), str(prev)])), 2)


class TestKaggleNotebook(unittest.TestCase):
    def test_generates_valid_nbformat_with_contract_and_calibration(self):
        import make_kaggle_notebook as gen
        data = pl.local_screenplay({"title": "Romero", "synopsis": "Iglesia.", "num_scenes": 1})
        nb = gen.build_notebook(data, "--engine-cmd-test", "", "arena/d26a3883-holyai0wood")
        self.assertEqual(nb["nbformat"], 4)
        self.assertEqual(nb["metadata"]["accelerator"], "NVIDIA T4 x2")
        sources = "\n".join("".join(c["source"]) for c in nb["cells"])
        self.assertIn("guion_produccion.json", sources)
        # v4.0 (fuente única ONE_CELL): sd-server real + pipeline con --engine-url
        self.assertIn("--engine-url", sources)
        self.assertIn("sd-server listo", sources)
        self.assertIn("CALIBRACION_JSONL", sources)
        self.assertIn("nvidia-smi", sources)


@unittest.skipIf(pl.httpx is None, "httpx no instalado")
class TestSdcppAdapter(unittest.TestCase):
    def test_render_via_sdcpp_polls_and_downloads(self):
        import httpx
        calls = []

        def handler(req: httpx.Request) -> httpx.Response:
            calls.append((req.method, req.url.path))
            if req.url.path.endswith("/vid_gen"):
                body = json.loads(req.content)
                self.assertEqual(body["video_frames"], 226)
                self.assertEqual(body["sample_params"]["guidance"]["txt_cfg"], 1.0)
                self.assertNotIn("n_frames", body)
                return httpx.Response(202, json={"id": "job_1", "status": "queued"})
            if req.url.path.endswith("/jobs/job_1"):
                return httpx.Response(200, json={"status": "completed",
                                                 "result": {"frame_count": 226,
                                                            "b64_json": base64.b64encode(b"MP4DATA").decode()}})
            return httpx.Response(404)

        transport = httpx.MockTransport(handler)
        with tempfile.TemporaryDirectory() as d:
            data = pl.local_screenplay({"title": "Romero", "synopsis": "Iglesia.", "num_scenes": 1})
            guion, _ = pl.validate_guion(data)
            out = Path(d) / "shot.mp4"
            async def call():
                async with httpx.AsyncClient(transport=transport, base_url="http://mock") as client:
                    return await pl.render_via_sdcpp(
                        client, "http://mock", guion, guion.escenas[0], 226, out, 768, 512)
            status, detail = asyncio.run(call())
            self.assertEqual(status, "ok")
            self.assertEqual(out.read_bytes(), b"MP4DATA")
            self.assertIn("frame_count", detail)
            self.assertIn(("POST", "/sdcpp/v1/vid_gen"), calls)

    def test_sdcpp_timeout_desde_entorno(self):
        import unittest.mock as mock
        with mock.patch.dict(os.environ, {"HOLY_SDCPP_TIMEOUT_S": "45", "HOLY_SDCPP_POLL_S": "0.5"}):
            self.assertEqual(pl._sdcpp_timeout_s(), 45.0)
            self.assertEqual(pl._sdcpp_poll_s(), 0.5)
        with mock.patch.dict(os.environ, {"HOLY_SDCPP_TIMEOUT_S": "basura", "HOLY_SDCPP_POLL_S": "basura"}):
            self.assertEqual(pl._sdcpp_timeout_s(), 3600.0)
            self.assertEqual(pl._sdcpp_poll_s(), 2.0)

    def test_max_planos_default_cero(self):
        self.assertEqual(pl.build_parser().parse_args([]).max_planos, 0)
        self.assertEqual(pl.build_parser().parse_args(["--max-planos", "1"]).max_planos, 1)

    def test_sdcpp_poll_espera_generating_hasta_completed(self):
        import unittest.mock as mock
        import httpx
        polls = {"n": 0}

        def handler(req: httpx.Request) -> httpx.Response:
            if req.url.path.endswith("/vid_gen"):
                return httpx.Response(202, json={"id": "job_2", "status": "queued"})
            if req.url.path.endswith("/jobs/job_2"):
                polls["n"] += 1
                if polls["n"] < 3:
                    return httpx.Response(200, json={"status": "generating",
                                                     "progress": {"stage": "sampling", "completed": 1, "total": 226}})
                return httpx.Response(200, json={"status": "completed",
                                                 "result": {"b64_json": base64.b64encode(b"MP4").decode()}})
            return httpx.Response(404)

        with mock.patch.dict(os.environ, {"HOLY_SDCPP_TIMEOUT_S": "30", "HOLY_SDCPP_POLL_S": "0.01"}):
            with tempfile.TemporaryDirectory() as d:
                data = pl.local_screenplay({"title": "Romero", "synopsis": "Iglesia.", "num_scenes": 1})
                guion, _ = pl.validate_guion(data)
                out = Path(d) / "shot.mp4"

                async def call():
                    async with httpx.AsyncClient(transport=httpx.MockTransport(handler), base_url="http://mock") as client:
                        return await pl.render_via_sdcpp(
                            client, "http://mock", guion, guion.escenas[0], 226, out, 768, 512)

                status, _detalle = asyncio.run(call())
                self.assertEqual(status, "ok")
                self.assertGreaterEqual(polls["n"], 3)
                self.assertEqual(out.read_bytes(), b"MP4")


@unittest.skipIf(pl.httpx is None, "httpx no instalado")
class TestLocalEngineEndToEnd(unittest.TestCase):
    def test_http_adapter_against_local_mock_engine(self):
        import threading
        from http.server import ThreadingHTTPServer
        import importlib.util
        spec = importlib.util.spec_from_file_location("mock_sd", Path(__file__).parents[1] / "scripts" / "mock_sd_server.py")
        mock_sd = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mock_sd)
        mock_sd.JOBS.clear()
        srv = ThreadingHTTPServer(("127.0.0.1", 0), mock_sd.Handler)
        thread = threading.Thread(target=srv.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as d:
                data = pl.local_screenplay({"title": "Romero", "synopsis": "Iglesia.", "num_scenes": 1})
                guion, audit = pl.validate_guion(data)
                tel = Path(d) / "t.jsonl"
                rec = asyncio.run(pl.render_shot(
                    guion, guion.escenas[0], audit["metrics"], None, Path(d), tel,
                    engine_url=f"http://127.0.0.1:{srv.server_port}"))
                self.assertEqual(rec["status"], "ok")
                self.assertEqual(rec["frames"], 226)
                self.assertTrue(rec["cache_purged"])
                # El MP4 ok NO se pierde con la purga del temporal del plano.
                self.assertEqual(rec["media"], str(Path(d) / "plano_01.mp4"))
                self.assertTrue((Path(d) / "plano_01.mp4").exists())
                self.assertIn("estimado", rec)
                self.assertIn("medido", rec)
        finally:
            srv.shutdown()
            srv.server_close()

    def test_colab_notebook_parity(self):
        root = Path(__file__).parents[1]
        source = (root / "kaggle" / "ONE_CELL.py").read_text(encoding="utf-8")
        nb = json.loads((root / "colab" / "HOLYai0wood_H3_T4.ipynb").read_text(encoding="utf-8"))
        self.assertEqual(nb["nbformat"], 4)
        self.assertEqual(nb["nbformat_minor"], 5)
        self.assertEqual(len(nb["cells"]), 2)
        self.assertTrue(all(c.get("id") for c in nb["cells"]))
        self.assertEqual("".join(nb["cells"][1]["source"]), source)
        self.assertIn("nvidia-smi", source)
        self.assertIn("auto_select_model", source)
        self.assertIn(".telemetria.jsonl", source)
        self.assertIn("CONTRATO_NOMBRE", source)
        compile(source, "ONE_CELL.py", "exec")


    def test_receive_telemetry_rejects_synthetic_and_matches_node(self):
        import subprocess
        root = Path(__file__).parents[1]
        with tempfile.TemporaryDirectory() as d:
            tel = Path(d) / "t.jsonl"
            rows = [
                {"plano_id": 1, "status": "ok", "estimado": {"vram_peak_mb": 5674, "ms_per_frame": 294},
                 "medido": {"vram_peak_mb": 6000, "ms_per_frame": 300}, "preview": False},
                {"plano_id": 2, "status": "ok", "estimado": {"vram_peak_mb": 5674, "ms_per_frame": 294},
                 "medido": {"vram_peak_mb": 6500, "ms_per_frame": 320}, "preview": False},
                {"plano_id": 3, "status": "ok", "estimado": {"vram_peak_mb": 5674, "ms_per_frame": 294},
                 "medido": {"vram_peak_mb": None, "ms_per_frame": 2}, "preview": False},
                {"plano_id": 4, "status": "dry_run", "estimado": {"vram_peak_mb": 5674, "ms_per_frame": 294},
                 "medido": {"vram_peak_mb": 9000, "ms_per_frame": 900}, "preview": True},
            ]
            tel.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
            out = Path(d) / "calibracion.json"
            inf = Path(d) / "informe.json"
            r = subprocess.run([sys.executable, str(root / "scripts" / "receive_telemetry.py"),
                                "--inputs", str(tel), "--out", str(out), "--informe", str(inf)],
                               capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            calib = json.loads(out.read_text(encoding="utf-8"))
            self.assertEqual(calib["muestras"], 2)
            self.assertEqual(calib["vram_scale"], 1.1015)
            self.assertEqual(calib["ms_scale"], 1.0544)
            informe = json.loads(inf.read_text(encoding="utf-8"))
            self.assertEqual(informe["registros_reales"], 2)
            self.assertEqual(len(informe["por_plano"]), 3)


if __name__ == "__main__":
    unittest.main(verbosity=2)
