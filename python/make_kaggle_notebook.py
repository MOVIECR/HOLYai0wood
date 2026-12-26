#!/usr/bin/env python3
"""Genera un notebook Kaggle T4×2 listo para ejecutar el contrato y medir VRAM/RAM/ms-frame.

Uso:
  python python/make_kaggle_notebook.py --contract guion_produccion.json \
      --out kaggle/holyai0wood_h3_t4.ipynb \
      --engine-cmd "/ruta/sd-cli -m <gguf> --prompt {PROMPT} --n_frames {FRAMES} --steps {STEPS} -o {OUT}"
Las credenciales NO se escriben en el notebook.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline as pl  # noqa: E402


def cell(source: str, kind: str = "code") -> dict:
    lines = [line + "\n" for line in source.strip("\n").split("\n")]
    lines[-1] = lines[-1].rstrip("\n")
    return {
        "cell_type": kind,
        "id": f"h3-{abs(hash(source)) % 100000:05d}",
        "metadata": {},
        "source": lines,
        **({"execution_count": None, "outputs": []} if kind == "code" else {}),
    }


def build_notebook(contract: dict, engine_cmd: str, engine_url: str, repo_branch: str) -> dict:
    cells = [
        cell("# HOLYai0wood · MiniMax-H3 en Kaggle T4×2 ($0)\n"
             "Contrato `guion_produccion.json` → auditoría de huella → render por plano → purga → telemetría real.\n"
             "Acelerador del notebook: **T4 ×2** (15 GB VRAM c/u, 29 GB RAM).", "markdown"),
        cell("!nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader\n"
             "!free -h\n"
             "!df -h .\n"
             "!python -m pip install -q -r requirements.txt\n"
             "# Perfil automático según VRAM detectada\n"
             "import subprocess, json\n"
             "vram = int(subprocess.check_output(\n"
             "    ['nvidia-smi','--query-gpu=memory.total','--format=csv,noheader,nounits']).decode().splitlines()[0])\n"
             "PERFIL = 'kaggle_t4' if vram >= 12000 else 'local_low_vram'\n"
             "print('VRAM total MB:', vram, '| perfil:', PERFIL)"),
        cell("!git clone https://github.com/MOVIECR/HOLYai0wood.git\n"
             f"%cd HOLYai0wood\n"
             f"!git checkout {repo_branch}"),
        cell("# Reemplaza este bloque por tu guion_produccion.json descargado de la UI si lo generaste allí.\n"
             "import json\n"
             f"CONTRACT = {json.dumps(contract, ensure_ascii=False, indent=2)}\n"
             "from pathlib import Path\n"
             "Path('guion_produccion.json').write_text(json.dumps(CONTRACT, ensure_ascii=False, indent=2), encoding='utf-8')\n"
             "print('proyecto_id:', CONTRACT['proyecto_id'], '| planos:', len(CONTRACT['escenas']))"),
        cell("from python import pipeline as pl\n"
             "guion, audit = pl.validate_guion(CONTRACT)\n"
             "assert guion is not None, audit['errors']\n"
             "assert audit['metrics']['estado'] == 'optimo', audit['warnings']\n"
             "print(json.dumps(audit['metrics'], ensure_ascii=False, indent=2))"),
    ]
    render_cmd = ""
    if engine_cmd:
        render_cmd = f" --engine-cmd {json.dumps(engine_cmd)}"
    elif engine_url:
        render_cmd = f" --engine-url {json.dumps(engine_url)}"
    cells.append(cell(
        "# Ejecución por plano: muestreo nvidia-smi + RSS, purga de caché/temp tras cada plano.\n"
        "# Ajusta --engine-cmd a la ruta real de tus pesos y del motor en este notebook.\n"
        f"!python python/pipeline.py --contract guion_produccion.json --out guion_produccion.json --render{render_cmd}\n"
        "print(Path('guion_produccion.telemetria.jsonl').read_text(encoding='utf-8'))"))
    cells.append(cell(
        "# Calibración con las mediciones reales de esta sesión.\n"
        "!python python/calibrate.py --inputs guion_produccion.telemetria.jsonl --out data/calibracion.json"))
    return {
        "cells": cells,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python", "version": "3.11"},
            "accelerator": "NVIDIA T4 x2",
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def main() -> int:
    p = argparse.ArgumentParser(description="Genera notebook Kaggle T4×2 para el contrato")
    p.add_argument("--contract", default="", help="Ruta a guion_produccion.json (vacío = plantilla)")
    p.add_argument("--out", default="kaggle/holyai0wood_h3_t4.ipynb")
    p.add_argument("--engine-cmd", default="", help="Comando del motor con placeholders {PROMPT} {FRAMES} {STEPS} {OUT}")
    p.add_argument("--engine-url", default="", help="URL base sd-server si corre en el notebook")
    p.add_argument("--branch", default="arena/d26a3883-holyai0wood")
    args = p.parse_args()
    contract = json.loads(Path(args.contract).read_text(encoding="utf-8")) if args.contract else pl.local_screenplay({
        "title": "Romero en ruinas",
        "genre": "zombis ultra gore a todo color, sangre arterial y viscera, sin blanco y negro, 35mm, estilo Romero y Tarantino",
        "synopsis": "Un grupo de supervivientes defiende una iglesia abandonada mientras la ciudad cae.",
        "num_scenes": 6, "clip_seconds": 10, "perfil": "kaggle_t4",
    })
    nb = build_notebook(contract, args.engine_cmd, args.engine_url, args.branch)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(nb, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps({"notebook": str(out), "cells": len(nb["cells"]),
                      "proyecto_id": contract["proyecto_id"]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
