#!/usr/bin/env python3
"""Genera colab/HOLYai0wood_H3_T4.ipynb a partir de kaggle/ONE_CELL.py.

Misma celda, mismo contrato, misma telemetria: solo cambia el entrypoint
(Kaggle API/MCP/Import vs. Colab 1 clic). Sin duplicar logica.
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "kaggle" / "ONE_CELL.py"
OUT = ROOT / "colab" / "HOLYai0wood_H3_T4.ipynb"


def build() -> dict:
    code = SOURCE.read_text(encoding="utf-8").splitlines(keepends=True)
    markdown = [
        "# HOLYai0wood · Romero en ruinas · MiniMax-H3 en T4 ($0)\n",
        "\n",
        "**Pasos literales:**\n",
        "1. Entorno → *Cambiar tipo de entorno* → Acelerador de hardware: **T4 GPU** → Guardar.\n",
        "2. *Entorno de ejecución → Ejecutar todas* (`Ctrl + F9`).\n",
        "3. Espera la sección `== 5 · RENDER MEDIDO ==`; imprime `estimado` vs `medido` por plano.\n",
        "4. Descarga `guion_produccion.telemetria.jsonl` (panel Archivos → `/content/HOLYai0wood`) "
        "y pega su contenido + el log en el chat para aplicar `python/calibrate.py`.\n",
        "\n",
        "Auditoría real antes de descargar pesos: VRAM/RAM/disco y huella `weights + KV + VAE + 10%`. "
        "Si no cabe, aborta sin gastar ancho de banda. Costo: **$0.00**.\n",
    ]
    return {
        "cells": [
            {"cell_type": "markdown", "id": "holyai0wood-instrucciones", "metadata": {}, "source": markdown},
            {"cell_type": "code", "id": "holyai0wood-celda-unica", "execution_count": None,
             "metadata": {}, "outputs": [], "source": code},
        ],
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python"},
            "accelerator": "T4",
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(build(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"generado: {OUT} ({OUT.stat().st_size} B)")


if __name__ == "__main__":
    main()
