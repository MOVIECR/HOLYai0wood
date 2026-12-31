#!/usr/bin/env python3
"""Costo por generación MiniMax-H3: Kaggle ($0 + cuota GPU) vs Modal (créditos).

Precios de lista verificados en modal.com/pricing (dic 2026) — los mismos que
`scripts/modal_h3.py` y `src/compute_registry.js`. El tiempo GPU por plano debe
ser el MEDIDO (telemetría `elapsed_ms`); sin medirlo, esto imprime escenarios.

Uso:
  python3 scripts/costo_generacion.py                 # tabla de escenarios (6 planos)
  python3 scripts/costo_generacion.py --segundos 1200 --planos 9
"""
from __future__ import annotations

import argparse
import json

GPU_PRECIO_S = {"T4": 0.000150, "L4": 0.000206}
CPU_PRECIO_CORE_S = 0.0000131
RAM_PRECIO_GIB_S = 0.00000222
CREDITOS_INCLUIDOS_USD = 30.0  # Starter incluye $30/mes de cómputo
KAGGLE_CUOTA_SEMANAL_S = 108000  # 30 h/semana, reset sábados 00:00 UTC

# Escenarios de segundos GPU por plano (226 frames). 602 = cota inferior MEDIDA
# en la T4 (el job seguía "generating" al expirar el antiguo tope de 600 s).
TABLA_SEGUNDOS = (300, 602, 900, 1200, 1800, 3600)


def costo_modal(segundos_por_plano: float, planos: int, gpu: str = "L4",
                cpu_prep_s: float = 600, cpu_cores: int = 2, ram_gib: float = 16) -> dict:
    """GPU + CPU de preparación de pesos (una vez) + RAM mientras corre."""
    if gpu not in GPU_PRECIO_S:
        raise ValueError(f"GPU no soportada: {gpu} (usa {sorted(GPU_PRECIO_S)})")
    seg_gpu = float(segundos_por_plano) * int(planos)
    gpu_usd = seg_gpu * GPU_PRECIO_S[gpu]
    cpu_usd = float(cpu_prep_s) * int(cpu_cores) * CPU_PRECIO_CORE_S
    ram_usd = float(ram_gib) * (float(cpu_prep_s) + seg_gpu) * RAM_PRECIO_GIB_S
    total = gpu_usd + cpu_usd + ram_usd
    return {
        "gpu": gpu,
        "planos": int(planos),
        "segundos_gpu_por_plano": float(segundos_por_plano),
        "segundos_gpu": seg_gpu,
        "gpu_usd": round(gpu_usd, 4),
        "cpu_prep_usd": round(cpu_usd, 4),
        "ram_usd": round(ram_usd, 4),
        "total_usd": round(total, 4),
        "creditos_incluidos_usd": CREDITOS_INCLUIDOS_USD,
        "efectivo_usd_tras_creditos": round(max(0.0, total - CREDITOS_INCLUIDOS_USD), 4),
    }


def costo_kaggle(segundos_por_plano: float, planos: int, overhead_s: float = 900) -> dict:
    """Kaggle T4x2: $0 en dinero; el coste real es cuota GPU (s) de la ventana semanal."""
    cuota = int(planos) * float(segundos_por_plano) + float(overhead_s)
    return {
        "planos": int(planos),
        "segundos_gpu_por_plano": float(segundos_por_plano),
        "dinero_usd": 0.0,
        "cuota_gpu_segundos": round(cuota, 1),
        "cuota_gpu_horas": round(cuota / 3600, 2),
        "cuota_semanal_total_s": KAGGLE_CUOTA_SEMANAL_S,
    }


def escenario(segundos_por_plano: float, planos: int) -> dict:
    return {
        "segundos_por_plano": float(segundos_por_plano),
        "kaggle": costo_kaggle(segundos_por_plano, planos),
        "modal": {g: costo_modal(segundos_por_plano, planos, g) for g in sorted(GPU_PRECIO_S)},
    }


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="Costo por generación H3 · Kaggle vs Modal")
    p.add_argument("--segundos", type=float, default=None,
                   help="Segundos GPU MEDIDOS por plano (sin esto: tabla de escenarios)")
    p.add_argument("--planos", type=int, default=6, help="Número de planos del proyecto (Romero=6, Pura Vida=9)")
    p.add_argument("--tabla", action="store_true", help="Forzar la tabla de escenarios")
    args = p.parse_args(argv)
    if args.segundos is None or args.tabla:
        salida = {"planos": args.planos, "escenarios": [escenario(s, args.planos) for s in TABLA_SEGUNDOS]}
    else:
        salida = escenario(args.segundos, args.planos)
    print(json.dumps(salida, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
