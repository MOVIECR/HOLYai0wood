#!/usr/bin/env python3
"""Genera colab/HOLYai0wood_CPU_12H.ipynb a partir de colab/ONE_CELL_CPU.py."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "colab" / "ONE_CELL_CPU.py"
OUT = ROOT / "colab" / "HOLYai0wood_CPU_12H.ipynb"


def build() -> dict:
    code = SOURCE.read_text(encoding="utf-8").splitlines(keepends=True)
    markdown = [
        "# HOLYai0wood Studio · Orquesta CPU (Colab 12 h, $0)\n",
        "\n",
        "**Pasos literales:**\n",
        "1. **Entorno → Cambiar tipo de entorno → Ninguna (CPU)** → Guardar.\n",
        "2. **Entorno de ejecución → Ejecutar todas** (`Ctrl + F9`).\n",
        "3. La celda mide hardware real, genera `guion_produccion.json`, ejecuta un benchmark real "
        "de 1 frame, aplica el gate de 12 h, compone la película y emite `CALIBRACION_JSONL`.\n",
        "4. Copia ese bloque y pégalo en el chat.\n",
        "\n",
        "No se finge inferencia neuronal: si el benchmark es PIL, se declara `inferencia_real: false` "
        "y no contamina la calibración GPU. Cuando Kaggle libere GPU, el **Cerebro Vigía** lanza los "
        "6 planos MiniMax-H3 sobre el mismo contrato.\n",
    ]
    return {
        "cells": [
            {"cell_type": "markdown", "id": "cpu-instrucciones", "metadata": {}, "source": markdown},
            {"cell_type": "code", "id": "cpu-celda-unica", "execution_count": None,
             "metadata": {}, "outputs": [], "source": code},
        ],
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python"},
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }


def main() -> None:
    OUT.write_text(json.dumps(build(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"generado: {OUT} ({OUT.stat().st_size} B)")


if __name__ == "__main__":
    main()
