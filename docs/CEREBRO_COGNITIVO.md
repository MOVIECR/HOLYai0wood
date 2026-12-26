# Cerebro Vigía Cognitivo · ITER_HOLY_001

Evolución del Vigía GPU a un agente que **conoce el proyecto, aprende de la evidencia y busca mejoras
en cada iteración**. Sintetiza los patrones técnicos de `XRAY_INFORME_TECNICO.md` (memoria TSV,
grafo, bloque `[ITERATION_ID]`, evidencia > opinión) y de `Arquitectura_Orquesta_Multiagente_Cognitiva_Grok_Gravity.pdf`
(MoA, Thompson Sampling Beta(α, β), Page-Hinkley, RLAIF, memoria dual), adaptados a $0 y sin copiar
credenciales de terceros.

## Guion primero (fijado)
**`guion_produccion.json` — «Romero en ruinas»**, 6 planos / 1356 frames / 64,5 s a 24 fps / 768×448,
Elena (abrigo gris) + Clara (vestido rojo), B/N + rojo saturado, 35mm, diálogo es.
Demo PIL+ffmpeg disponible en `data/demo/romero_en_ruinas_demo.mp4` (**no** MiniMax-H3).

## Componentes
| Archivo | Rol |
|---|---|
| `CEREBRO/BIBLIA_HOLYAI0WOOD.md` | Conocimiento semántico del proyecto (identidad, arquitectura, estado verificado) |
| `CEREBRO/memoria.tsv` | Memoria episódica persistente `timestamp\|contexto\|regla\|impact_score` |
| `CEREBRO/grafo.json` | Grafo de conocimiento derivado de la memoria |
| `src/cognitive_brain.js` | Memoria, reputaciones Beta(α,β) + Thompson Sampling, RLAIF, Page-Hinkley, scouting de mejoras, formato `[ITERATION_ID]` |
| `scripts/cognitive_brain.mjs` | CLI `--iter`, `--memoria`, `--biblia`, `--backends`, `--scout`, `--graph`, `--drift`, `--reward id:valor` |
| `data/cognitive_state.json` | Estado de la última iteración (ignorado por git) |
| `src/server.js` | `GET /api/cognitive`, `POST /api/cognitive/iterate`; botón «Iterar cerebro cognitivo» en panel 05 |

## Primera iteración ejecutada (`ITER_HOLY_001`)
```
[ITER_HOLY_001]
- LEARNED calibracion_gpu_pendiente: calibrado=false muestras=0; CPU telemetry=6 regs inferencia_real=false (impact=10)
- LEARNED benchmark_sin_inferencia_neuronal: modo=concept_frames_stdlib; ms_por_frame_medido=150; inferencia_real=false (impact=8)
- APPLIED Proveer --engine-cmd con sd.cpp/diffusers/ComfyUI CPU real para medir inferencia; no declarar render neuronal sobre concept frames.
- NEXT_AUTO_STEP Ejecutar celda T4 en Colab o que el Vigía libere slot Kaggle para medir VRAM/RAM/ms reales por plano.
- MEMORY_COMMIT (TSV) ...
- HUMAN_NEEDED Abrir Colab T4 → Ejecutar todas → pegar CALIBRACION_JSONL; o cancelar 2 sesiones en UI de Kaggle.
```

## Bucle de mejora continua
1. Leer evidencia real (`data/calibracion.json`, `data/cpu_benchmark.json`, `data/watchdog.json`,
   `data/colab_real/*.jsonl`, `data/research.json`) — **nunca** inferir mediciones.
2. Ranquear mejoras por `impact_score` y reforzar reputaciones Beta con `reward` (`--reward id:0|1`).
3. Detectar drift con Page-Hinkley sobre series de mediciones.
4. Escribir `CEREBRO/memoria.tsv`, `CEREBRO/grafo.json`, `data/cognitive_state.json` y emitir el bloque `[ITERATION_ID]`.
5. Repetir al llegar `CALIBRACION_JSONL` real (`inferencia_real:true`), que habilita `data/calibracion.json`.

## Recuento de los 10 conectores activos y uso efectivo
Los 10 conectores están `enabled` y fueron invocados por API en `ITER_HOLY_001` (registro con IDs en
`CEREBRO/BIBLIA_HOLYAI0WOOD.md` §5):

| # | Conector | Uso efectivo |
|---|---|---|
| 1 | `google_drive` | Respaldo `HOLYai0wood_memoria.tsv` |
| 2 | `dropbox` | Copia `/HOLYai0wood/memoria.tsv` |
| 3 | `google_sheets` | Hoja «Mediciones» con 3 filas honestas (`inferencia_real=false` en CPU) |
| 4 | `linear` | `HOL-2` para activar GPU T4 y calibrar |
| 5 | `notion` | Página `ITER_HOLY_001` con estado verificado |
| 6 | `google_docs` | Protocolo literal de arranque Colab T4 |
| 7 | `google_slides` | Diapositiva de arranque «Romero en ruinas» |
| 8 | `supabase` | Proyecto `holyai0wood-cognitivo` con tablas `memoria_tsv`, `mediciones_reales`, `iteraciones` |
| 9 | `gmail` | Borrador de alerta (no enviado sin confirmación del usuario) |
| 10 | `google_calendar` | Evento diario de iteración del Cerebro Vigía (7 días) |

## Pruebas
`npm test` → **57/57** (8 nuevos tests en `test/cognitive_brain.test.js`); `python3 -m unittest discover -s python` → **10/10**.
