#!/usr/bin/env python3
"""Recepcion automatica de telemetria real (Colab / Kaggle T4 / PC local).

Lee JSONL(s), genera data/calibracion.json y un informe por plano
(estimado vs medido) sin fabricar numeros cuando la telemetria es sintetica.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "python"))
import calibrate as cal  # noqa: E402


def main() -> int:
    p = argparse.ArgumentParser(description="Recibe JSONL real y calibra el auditor")
    p.add_argument("--inputs", nargs="+", default=[
        "data/kaggle_real", "data/colab_real", "guion_produccion.telemetria.jsonl",
    ])
    p.add_argument("--out", default="data/calibracion.json")
    p.add_argument("--informe", default="data/calibracion_informe.json")
    args = p.parse_args()

    records = cal.load_records(args.inputs)
    reales = []
    por_plano = []
    for r in records:
        est, med = r.get("estimado", {}), r.get("medido", {})
        sintetico = med.get("vram_peak_mb") is None and (med.get("ms_per_frame") or 0) < 10
        concept_cpu = r.get("inferencia_real") is False
        por_plano.append({
            "plano_id": r.get("plano_id"),
            "status": r.get("status"),
            "estimado": {k: est.get(k) for k in ("vram_peak_mb", "ram_peak_mb", "ms_per_frame")},
            "medido": {k: med.get(k) for k in ("vram_peak_mb", "ram_peak_mb", "ms_per_frame")},
            "sintetico": sintetico,
            "concept_cpu": concept_cpu,
        })
        if not sintetico and not concept_cpu:
            reales.append(r)

    result = cal.calibrate(reales, Path(args.out), write=False)
    if not result["calibrado"]:
        print("Sin mediciones reales: data/calibracion.json no se modifica.", file=sys.stderr)
        return 1
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    informe = {
        "recibido_utc": datetime.now(timezone.utc).isoformat(),
        "fuentes": args.inputs,
        "registros_leidos": len(records),
        "registros_reales": len(reales),
        "calibracion": result,
        "por_plano": por_plano,
        "presupuesto_usado_usd": 0.0,
    }
    out_inf = Path(args.informe)
    out_inf.parent.mkdir(parents=True, exist_ok=True)
    out_inf.write_text(json.dumps(informe, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(informe, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
