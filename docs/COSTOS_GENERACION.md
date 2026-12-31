# Costo por generación — Kaggle vs Modal (experimento)

**Calculadora:** `scripts/costo_generacion.py` (tests en `python/test_costo_generacion.py`)
**Precios:** lista oficial modal.com/pricing verificada dic 2026 — los mismos de `scripts/modal_h3.py` y `src/compute_registry.js`.

| | Kaggle T4×2 | Modal T4 | Modal L4 |
|---|---|---|---|
| Dinero por generación | **$0.00** | $0.000150/s GPU | $0.000206/s GPU |
| El coste real | Cuota GPU semanal (108 000 s ≈ 30 h, reset sábados 00:00 UTC) | Créditos Starter: **$30/mes incluidos** | Créditos Starter: **$30/mes incluidos** |
| CPU/RAM | incluido en la sesión | CPU $0,0000131/core/s · RAM $0,00000222/GiB/s (prep. de pesos una sola vez + 16 GiB en render) | igual |

El tiempo GPU por plano **medido** en la T4 de Kaggle es >602 s (el job seguía `generating` al expirar el antiguo tope de 600 s; VRAM pico 12,6 GB). Hasta que el run de calibración entregue el `elapsed_ms` real, se trabaja con escenarios. Reemplázalos con el dato real:

```bash
python3 scripts/costo_generacion.py --segundos <elapsed_ms/1000 del plano> --planos 9
```

## Experimento: 1 plano (226 frames)

| s GPU/plano | Kaggle (cuota) | Modal T4 (lista) | Modal L4 (lista) | Efectivo tras créditos |
|---|---|---|---|---|
| 602 (cota inferior medida) | 1 502 s · $0 | $0,1487 | $0,1824 | **$0.00** |
| 900 | 1 800 s · $0 | $0,2040 | $0,2544 | **$0.00** |
| 1200 | 2 100 s · $0 | $0,2597 | $0,3269 | **$0.00** |
| 3600 (peor caso) | 4 500 s · $0 | $0,7049 | $0,9065 | **$0.00** |

## Proyecto completo

| Proyecto | Escenario | Kaggle cuota | Modal T4 lista | Modal L4 lista | Efectivo |
|---|---|---|---|---|---|
| Romero en ruinas (6 planos) | 1200 s/plano | 8 100 s (2,25 h) · $0 | $1,3728 | $1,7760 | **$0.00** |
| Pura Vida, Maldita Muerte (9 planos) | 1200 s/plano | 11 700 s (3,25 h) · $0 | $2,0406 | $2,6454 | **$0.00** |
| Pura Vida (9 planos) | 3600 s/plano (peor caso) | 33 300 s (9,25 h) · $0 | $6,0479 | $7,8623 | **$0.00** |

**Lectura:** incluso en el peor caso, ambos proyectos juntos caben en los **$30/mes incluidos** del Starter de Modal (el costo efectivo sería $0). El costo en dinero solo aparece tras agotar los créditos: harían falta >115 planos de 1200 s en L4 en un mismo mes. En Kaggle el dinero siempre es $0; el límite práctico es la cuota semanal y el tope de 2 h por celda/kernel (por eso el corto completo se rinde por tandas de planos).

## Protocolo del experimento (ambas plataformas, mismo plano)

1. **Kaggle (en curso):** 1 plano de `guion_produccion.json` con timeout de job 3600 s → `elapsed_ms` real de la T4 en la telemetría.
2. **Modal:** requiere los Secrets `MODAL_TOKEN_ID` y `MODAL_TOKEN_SECRET` en GitHub (Settings → Secrets and variables → Actions), creados por el usuario en la UI — **nunca en el chat ni en el repo**. El workflow `modal-render.yml` ya trae `max_planos` con default **1** (experimento acotado a céntimos) y GPU L4 por defecto.
3. Comparar: segundos GPU medidos en cada plataforma × tarifas de arriba. Con el dato real, la tabla de escenarios se reemplaza por una sola fila: `--segundos <medido>`.

Hasta completar el paso 2, Modal sigue en **reserva** (política del usuario): ningún workflow de Modal se dispara con Kaggle disponible salvo esta medición puntual de 1 plano autorizada por el usuario.
