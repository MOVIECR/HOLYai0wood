#!/usr/bin/env python3
"""P5 · Calibra la fórmula de huella con telemetría real (estimado vs medido).

Lee JSONL de `python/pipeline.py` o `data/films/<id>/telemetria.jsonl` y escribe
`data/calibracion.json`, consumido por `GET /api/calibracion`.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from pathlib import Path


def load_records(inputs: list[str]) -> list[dict]:
    records = []
    for raw in inputs:
        p = Path(raw)
        if p.is_dir():
            files = sorted(p.rglob("*.jsonl"))
        else:
            files = [p]
        for f in files:
            if not f.exists():
                continue
            for line in f.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                try:
                    rec = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if "estimado" in rec or "medido" in rec:
                    candidate = rec
                elif "telemetry" in rec:
                    candidate = rec["telemetry"]
                else:
                    continue
                # Los concept preview SVG no representan inferencia real.
                if candidate.get("preview") is True:
                    continue
                records.append(candidate)
    return records


def calibrate(records: list[dict], out: Path, *, write: bool = True) -> dict:
    vram_ratios, ms_ratios, vram_deltas, ms_deltas = [], [], [], []
    for r in records:
        est, med = r.get("estimado", {}), r.get("medido", {})
        if med.get("vram_peak_mb") is None and (med.get("ms_per_frame") or 0) < 10:
            continue
        if est.get("vram_peak_mb") and med.get("vram_peak_mb"):
            vram_ratios.append(med["vram_peak_mb"] / est["vram_peak_mb"])
            vram_deltas.append(med["vram_peak_mb"] - est["vram_peak_mb"])
        if est.get("ms_per_frame") and med.get("ms_per_frame"):
            ms_ratios.append(med["ms_per_frame"] / est["ms_per_frame"])
            ms_deltas.append(med["ms_per_frame"] - est["ms_per_frame"])

    n = max(len(vram_ratios), len(ms_ratios))
    result = {
        "calibrado": n > 0,
        "muestras": n,
        "muestras_vram": len(vram_ratios),
        "muestras_ms": len(ms_ratios),
        "vram_scale": round(statistics.median(vram_ratios), 4) if vram_ratios else None,
        "ms_scale": round(statistics.median(ms_ratios), 4) if ms_ratios else None,
        "delta_medio_vram_mb": round(statistics.mean(vram_deltas), 1) if vram_deltas else None,
        "delta_medio_ms_per_frame": round(statistics.mean(ms_deltas), 1) if ms_deltas else None,
        "presupuesto_usado_usd": 0.0,
    }
    if write:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return result


def main() -> int:
    p = argparse.ArgumentParser(description="Calibra estimaciones con mediciones reales")
    p.add_argument("--inputs", nargs="+", default=["data/films", "guion_produccion.telemetria.jsonl"],
                   help="Archivos o directorios .jsonl")
    p.add_argument("--out", default="data/calibracion.json")
    args = p.parse_args()
    records = load_records(args.inputs)
    result = calibrate(records, Path(args.out))
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["calibrado"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
