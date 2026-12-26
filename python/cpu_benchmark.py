#!/usr/bin/env python3
"""P2-CPU · Benchmark real de ms/frame en CPU (12 h sin GPU).

Mide 1 frame con --engine-cmd (sd.cpp CUDA=OFF, diffusers CPU, ComfyUI CPU)
o, si no hay motor, con el compositor PIL/ffmpeg (declarado honestamente como
concept frames, NO inferencia). Calcula viabilidad real en 12 horas.
"""
from __future__ import annotations

import argparse
import json
import os
import resource
import shlex
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def cpu_info() -> dict:
    cores = os.cpu_count() or 1
    ram_mb = None
    try:
        info = Path("/proc/meminfo").read_text(encoding="utf-8")
        line = next(l for l in info.splitlines() if l.startswith("MemTotal:"))
        ram_mb = round(int(line.split()[1]) / 1024)
    except Exception:
        pass
    return {"cores": cores, "ram_total_mb": ram_mb}


def benchmark_engine(cmd: str, out: Path, width: int, height: int) -> tuple[int, int | None]:
    parts = shlex.split(cmd)
    parts = [p.replace("{OUT}", str(out)).replace("{WIDTH}", str(width)).replace("{HEIGHT}", str(height))]
    started = time.perf_counter()
    r = subprocess.run(parts, capture_output=True, text=True)
    ms = round((time.perf_counter() - started) * 1000)
    rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    ram_peak_mb = round(rss / 1024) if rss > 0 else None
    if r.returncode != 0:
        raise RuntimeError(f"engine-cmd falló ({r.returncode}): {(r.stderr or r.stdout)[-500:]}")
    return ms, ram_peak_mb


def benchmark_pil(out: Path, width: int, height: int) -> tuple[str, int, int | None]:
    """Composición real de 1 concept frame: PIL si está, si no raster PPM stdlib."""
    started = time.perf_counter()
    try:
        from PIL import Image, ImageDraw
        img = Image.new("RGB", (width, height), (18, 18, 20))
        draw = ImageDraw.Draw(img)
        draw.rectangle((int(width * 0.2), int(height * 0.1), int(width * 0.8), int(height * 0.9)),
                       outline=(180, 20, 20), width=3)
        draw.ellipse((int(width * 0.4), int(height * 0.3), int(width * 0.6), int(height * 0.55)),
                     fill=(60, 60, 65), outline=(190, 30, 30), width=2)
        out.parent.mkdir(parents=True, exist_ok=True)
        img.save(out)
        modo = "concept_frames_pil"
    except ImportError:
        # Raster real sin dependencias (P6 PPM), mismo coste de composición CPU.
        out.parent.mkdir(parents=True, exist_ok=True)
        ppm = out.with_suffix(".ppm")
        bg, red, grey = (18, 18, 20), (180, 20, 20), (60, 60, 65)
        x0, x1, y0, y1 = int(width * 0.2), int(width * 0.8), int(height * 0.1), int(height * 0.9)
        cx, cy, rx, ry = width // 2, int(height * 0.425), int(width * 0.1), int(height * 0.125)
        with ppm.open("wb") as fh:
            fh.write(f"P6\n{width} {height}\n255\n".encode("ascii"))
            for y in range(height):
                row = bytearray(width * 3)
                for x in range(width):
                    inside = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1
                    border = (x0 <= x <= x1 and (y0 <= y <= y0 + 3 or y1 - 3 <= y <= y1)) or \
                             (y0 <= y <= y1 and (x0 <= x <= x0 + 3 or x1 - 3 <= x <= x1))
                    c = grey if inside else (red if border else bg)
                    i = x * 3
                    row[i:i + 3] = bytes(c)
                fh.write(row)
        out = ppm
        modo = "concept_frames_stdlib"
    ms = round((time.perf_counter() - started) * 1000)
    return modo, ms, None


def main() -> int:
    p = argparse.ArgumentParser(description="Benchmark CPU real y viabilidad 12 h")
    p.add_argument("--engine-cmd", default="", help="Comando de 1 frame; placeholders {OUT} {WIDTH} {HEIGHT}")
    p.add_argument("--width", type=int, default=768)
    p.add_argument("--height", type=int, default=448)
    p.add_argument("--frames-por-plano", type=int, default=226)
    p.add_argument("--horas", type=float, default=12.0)
    p.add_argument("--out", default="data/cpu_benchmark.json")
    args = p.parse_args()

    hw = cpu_info()
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    sample = out.parent / "cpu_sample.png"
    if args.engine_cmd:
        modo, inferencia_real = "engine_cmd_cpu", True
        ms, ram_peak = benchmark_engine(args.engine_cmd, sample, args.width, args.height)
    else:
        inferencia_real = False
        modo, ms, ram_peak = benchmark_pil(sample, args.width, args.height)

    presupuesto_ms = args.horas * 3600 * 1000
    frames_viables = int(presupuesto_ms // max(1, ms))
    planos_viables = frames_viables // max(1, args.frames_por_plano)
    result = {
        "modo": modo,
        "inferencia_real": inferencia_real,
        "ancho": args.width, "alto": args.height,
        "cores": hw["cores"], "ram_total_mb": hw["ram_total_mb"],
        "ms_por_frame_medido": ms,
        "ram_pico_mb_medido": ram_peak,
        "horas_presupuesto": args.horas,
        "frames_viables_en_presupuesto": frames_viables,
        "planos_viables_en_presupuesto": planos_viables,
        "seis_planos_viables": planos_viables >= 6,
        "presupuesto_usado_usd": 0.0,
        "muestra": str(sample.with_suffix(".ppm" if modo == "concept_frames_stdlib" else ".png")),
    }
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
