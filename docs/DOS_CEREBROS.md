# HOLYai0wood Studio · Dos cerebros (Vigía GPU + Orquesta CPU)

Estrategia activa mientras Kaggle mantiene **2 sesiones batch GPU ocupadas**
(`Maximum batch GPU session count of 2 reached.`, cuota `0s / 108000s`):
**usar Colab CPU 12 h ($0)** hasta confirmar GPU, sin dejar de vigilar Kaggle.

| Cerebro | Archivo | Función | Estado persistente |
| --- | --- | --- | --- |
| **Vigía GPU** | `src/watchdog.js`, `scripts/watchdog.mjs` | consulta Kaggle API; cuando un slot T4 se libera, lanza `--update` sobre `andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2` (mismo kernel, sin crear notebooks nuevos) | `data/watchdog.json` |
| **Orquesta CPU** | `src/cpu_orchestrator.js`, `python/cpu_benchmark.py`, `colab/ONE_CELL_CPU.py` | coordina 4 profesionales MoA, mide 1 frame real, aplica gate `6×226×ms <= 12 h`, entrega storyboard + concept frames + WAV + paquete GPU-ready | `data/cpu_benchmark.json`, `data/cpu_orquestacion.json` |
| **Registro de cómputo** | `src/compute_registry.js`, `GET /api/computo` | enumera backends reales, activo `colab_cpu_12h`; GitHub Actions CPU y Hugging Face ZeroGPU como respaldo (HF solo si hay `HF_TOKEN` propio) | — |

**Honestidad de medición:** `colab/ONE_CELL_CPU.py` escribe
`"inferencia_real": false` y `"status": "ok_cpu_concept"`; `src/calibrate.js` y
`scripts/receive_telemetry.py` los excluyen de `data/calibracion.json` para no
contaminar la calibración GPU. Si se pasa `--engine-cmd` con un motor CPU real
(sd.cpp / diffusers / ComfyUI CPU), `inferencia_real: true` y el gate decide si
6 planos caben en 12 h; nunca se afirma render MiniMax-H3 sin medición.

## Colab CPU 12 h · pasos literales

1. Abre en tu navegador:
   `https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_CPU_12H.ipynb`
2. Menú **Entorno → Cambiar tipo de entorno** → selecciona **Ninguna (CPU)** → **Guardar**.
3. Menú **Entorno de ejecución → Ejecutar todas** (`Ctrl + F9`).
4. La celda imprime `nproc`, `free -h`, `df -h .`, `GPU_LOCAL: False`, genera
   `guion_produccion.json`, mide 1 frame (`data/cpu_benchmark.json`), aplica el
   gate de 12 h, compone `data/demo/romero_en_ruinas_demo.mp4` y emite el bloque
   `=== CALIBRACION_JSONL_INICIO ... CALIBRACION_JSONL_FIN ===`.
5. **Copia todo ese bloque y pégalo en el chat.** No hace falta token ni tarjeta.

## Cerebro Vigía · comandos literales

Desde tu PC (donde `api.kaggle.com` sí responde) o desde GitHub Actions:

```bash
bash scripts/kaggle-env.sh node scripts/watchdog.mjs --once --probe-only    # solo diagnóstico
bash scripts/kaggle-env.sh node scripts/watchdog.mjs --interval-sec 300 --max-hours 12
```
El segundo comando sondea cada 5 min hasta 12 h; al detectar slot libre ejecuta
`node scripts/kaggle_api.mjs run --update --user andreyrojas --wait-min 90`
sobre el kernel existente y guarda el resultado en `data/watchdog.json`.
También está disponible en el Studio: **05 · Dos Cerebros** →
**Sondear GPU (Vigía)** (`POST /api/watchdog/probe`) y **Preparar Orquesta CPU**
(`POST /api/cpu-orchestrate`).

## Verificación ejecutada
- `npm test` → **49/49**; `PYTHONPATH=/tmp/pydeps python3 python/test_pipeline.py` → **10/10**.
- `python3 python/make_colab_cpu_notebook.py` → `colab/HOLYai0wood_CPU_12H.ipynb` (7271 B, `nbformat.validate` OK).
- `python3 python/cpu_benchmark.py --out data/cpu_benchmark.json` → `concept_frames_stdlib`, `inferencia_real: false`, `186 ms/frame`, `cores: 2`, `ram_total_mb: 3940`.
- `bash scripts/kaggle-env.sh node scripts/watchdog.mjs --once --probe-only` → `sin_conectividad` (`ECONNRESET`, firewall del sandbox), `gpu_disponible: false` registrado en `data/watchdog.json`.
