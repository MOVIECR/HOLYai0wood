# Colab CPU 12 h · verificado con ejecución real (2026-12-26)

Celda: `colab/HOLYai0wood_CPU_12H.ipynb` (generada desde `colab/ONE_CELL_CPU.py`).
Entorno: **Ninguna (CPU)**, sin token, sin tarjeta, **$0.00**.
Telemetría recibida del usuario y guardada literalmente en
`data/colab_real/guion_produccion.telemetria.jsonl` (6 líneas `ok_cpu_concept`).

## Auditoría real de hardware (antes de asignar bloques)
```
nproc: 2
free -h: total 12Gi | used 929Mi | free 9.4Gi | buff/cache 2.7Gi | available 11Gi | Swap 0B
df -h .: overlay 108G | Used 88M | Avail 108G | Use 1% /
GPU_LOCAL: False | MODO: CPU-only 12 h | COSTO: $0.00
```
Benchmark de 1 frame (`python/cpu_benchmark.py`): `modo: concept_frames_pil`,
`inferencia_real: false`, `ancho×alto: 768×448`, `cores: 2`,
`ram_total_mb: 12976`, `ms_por_frame_medido: 81`,
`frames_viables_en_presupuesto: 533333`, `planos_viables_en_presupuesto: 2359`,
`seis_planos_viables: true`, `presupuesto_usado_usd: 0.0`, `muestra: data/cpu_sample.png`.

## Contrato y auditoría de huella (catálogo, no medición GPU)
`PLANOS=6 FRAMES=1356 | estimado VRAM/RAM=3262/11403 MB | 408 ms/frame | estado=optimo`
(`local_low_vram`, `FITQ-compact`: pesos 11200 MB, offload TE 5376 MB, margen VRAM 834 MB, margen RAM 4597 MB, `compute_compatible: true`).

## Producción CPU real
`scripts/build_demo_film.py --contract guion_produccion.json --out data/demo/romero_en_ruinas_demo.mp4`
```
duracion_segundos: 64.5 | frames_totales: 1548 | resolucion: 768x448 | fps: 24 | planos: 6
composicion_ms_por_frame: 24.28 | tamano_mb: 8.11 | presupuesto_usado_usd: 0.0
motor: concept frames PIL + ffmpeg (sin GPU)
COMPOSICION CPU REAL: 1356 frames en 41731 ms = 31 ms/frame
```

## Anti-sintético (confirmado con los datos reales del usuario)
`python3 scripts/receive_telemetry.py --inputs data/colab_real/guion_produccion.telemetria.jsonl`
→ `rc=1`, stderr literal: `Sin mediciones reales: data/calibracion.json no se modifica.`
`data/calibracion.json` permanece **ausente** (`calibrado:false, muestras:0`): los 6 registros
tienen `inferencia_real: false`, `vram_peak_mb: null`, `ms_per_frame: 31` y no calibran GPU.
**No se reclama render MiniMax-H3 en CPU.**

## Siguiente paso · confirmar GPU en el mismo Colab
Abrir `https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_H3_T4.ipynb`,
**Entorno → Cambiar tipo de entorno → T4 GPU → Guardar**, **Ejecutar todas** (`Ctrl + F9`)
y pegar el bloque `CALIBRACION_JSONL_INICIO…FIN` (`docs/COLAB_CIERRE.md`).
La celda GPU ahora clona la rama antes de `pip install -r requirements.txt` e instala
`cmake/ninja` vía pip si faltan, para no fallar en el primer arranque de Colab.
