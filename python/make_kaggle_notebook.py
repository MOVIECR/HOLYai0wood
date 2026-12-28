#!/usr/bin/env python3
"""Genera kaggle/holyai0wood_h3_t4.ipynb desde kaggle/ONE_CELL.py (fuente única v4.0).

Corrección (kernel Kaggle v2/v3, log real): la versión anterior incrustaba el
contrato con json.dumps como código Python (`"usar_light_vae": true` ->
NameError: name 'true' is not defined) y su celda de render corría
pipeline.py --render SIN motor (dry_run/preview). Ahora el cuaderno Kaggle es
exactamente la celda única v4.0 —la misma que Colab—: audita hardware real,
descarga el binario CUDA12 precompilado + los 4 componentes, arranca
sd-server (cuda0 + params-backend disk) y renderiza con telemetría real
`CALIBRACION_JSONL`.

Uso:
  python python/make_kaggle_notebook.py [--out kaggle/holyai0wood_h3_t4.ipynb]
Las credenciales NO se escriben en el notebook.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "kaggle" / "ONE_CELL.py"


def build_notebook(contract=None, engine_cmd="", engine_url="", repo_branch="arena/d26a3883-holyai0wood") -> dict:
    """Misma celda que Colab (kaggle/ONE_CELL.py v4.0); solo cambia el entrypoint."""
    code = SOURCE.read_text(encoding="utf-8").splitlines(keepends=True)
    markdown = [
        "# HOLYai0wood · MiniMax-H3 en Kaggle T4×2 ($0)\n",
        "\n",
        "Contrato `guion_produccion.json` → auditoría de huella → render por plano → purga → telemetría real.\n",
        "Acelerador del notebook: **T4 ×2** (15 GB VRAM c/u, 29 GB RAM).\n",
        "\n",
        "Fuente única: `kaggle/ONE_CELL.py` v4.0 (binario CUDA12 precompilado + 4 componentes + "
        "`--params-backend disk`). Al terminar imprime `== CALIBRACION_JSONL ==` por plano.\n",
    ]
    return {
        "cells": [
            {"cell_type": "markdown", "id": "holyai0wood-kaggle-instrucciones", "metadata": {}, "source": markdown},
            {"cell_type": "code", "id": "holyai0wood-celda-unica", "execution_count": None,
             "metadata": {}, "outputs": [], "source": code},
        ],
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python"},
            "accelerator": "NVIDIA T4 x2",
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def main() -> int:
    p = argparse.ArgumentParser(description="Genera notebook Kaggle T4×2 desde ONE_CELL v4.0")
    p.add_argument("--contract", default="", help="(compat) la celda única construye el contrato; se ignora")
    p.add_argument("--out", default="kaggle/holyai0wood_h3_t4.ipynb")
    p.add_argument("--engine-cmd", default="", help="(compat) ignorado: sd-server lo arranca la celda única")
    p.add_argument("--engine-url", default="", help="(compat) ignorado")
    p.add_argument("--branch", default="arena/d26a3883-holyai0wood", help="(compat) la celda clona esta rama")
    args = p.parse_args()
    nb = build_notebook(repo_branch=args.branch)
    out = Path(args.out)
    if not out.is_absolute():
        out = ROOT / out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({"notebook": str(out.relative_to(ROOT)), "cells": len(nb["cells"]),
                      "fuente": "kaggle/ONE_CELL.py"}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
