# BIBLIA DE HOLYai0wood Studio (Cerebro Vigía · memoria semántica)

> Documento vivo de conocimiento del proyecto. Fuente de verdad para lo que **somos**,
> **qué estamos haciendo** y **cómo funciona**. Nunca incluir credenciales de terceros.

## 1. Identidad y propósito
- **Proyecto:** HOLYai0wood Studio (`MOVIECR/HOLYai0wood`, rama `arena/d26a3883-holyai0wood`).
- **Meta:** judicial cinematográfico completo con MiniMax-H3 (video + audio estéreo, diálogo en español),
  100% open source, presupuesto **$0**, sin inventar mediciones ni hardware.
- **Guion de arranque (primer guion en pruebas):** **`guion_produccion.json` — «Romero en ruinas»**,
  6 planos / 1356 frames estimados / 64,5 s a 24 fps / 768×448; Elena (abrigo gris) y Clara (vestido rojo),
  B/N + rojo saturado, 35mm. Demo PIL+ffmpeg ya renderizada: `data/demo/romero_en_ruinas_demo.mp4`
  (68,75 s, 1650 frames, 9,48 ms/frame, 8,48 MB, **no MiniMax-H3**).

## 2. Arquitectura técnica (cómo funciona)
- `src/server.js` + `public/` · panel interactivo, endpoints `/api/computo`, `/api/watchdog/probe`,
  `/api/cpu-orchestrate`, `/api/kaggle/*`.
- `python/pipeline.py` + `src/{contract,recipes,groq,research,film,calibrate}.js` · contrato
  `guion_produccion.json`, 6 etapas (investigación → guion → storyboard → render → audio → ensamblaje),
  estimación VRAM/RAM y presupuesto $0.
- **Dos cerebros:**
  1. **Vigía GPU** (`src/watchdog.js`, `scripts/watchdog.mjs`): sondea backends reales, publica
     `data/watchdog.json`, `--update --max-hours 12` sobre kernel Kaggle existente.
  2. **Orquesta CPU 12 h** (`src/cpu_orchestrator.js`, `python/cpu_benchmark.py`,
     `colab/ONE_CELL_CPU.py`): 4 especialistas MoA + 6 etapas + gate por `inferencia_real`.
- **Cerebro Cognitivo** (`src/cognitive_brain.js`, `scripts/cognitive_brain.mjs`): memoria TSV
  (`CEREBRO/memoria.tsv`), grafo de conocimiento (`CEREBRO/grafo.json`), reputaciones
  Beta(α, β) con Thompson Sampling, Page-Hinkley para drift y búsqueda de mejoras por iteración.
- **Anti-sintético:** `scripts/receive_telemetry.py` y `src/calibrate.js` exigen
  `inferencia_real === true`; excluyen `preview===true`, `sintetico`, `vram==null && ms<10`
  y `concept_cpu` (ms mediana 1.375). `data/calibracion.json` solo se escribe con datos reales.

## 3. Estado verificado (evidencia, no opinión)
| Recurso | Medición real | Consecuencia |
|---|---|---|
| Colab CPU 12 h | `nproc=2`, `12 Gi` RAM, `108 G` disco, `GPU_LOCAL: False`, `$0.00`; composición `1356 frames / 41731 ms = 31 ms/frame` | baseline concept, `inferencia_real:false`, `receive_telemetry.py rc=1` |
| Kaggle T4 | `whoami=andreyrojas`, cuota `0s/108000s`, 2 sesiones GPU ocupadas → `Maximum batch GPU session count of 2 reached`; «No Active Events» en UI | no hay slot desde sandbox (`ECONNRESET`); usar Colab T4 o cancelar sesiones en UI |
| Sandbox local | `cores:2`, `RAM 3940 MB`, sin `/dev/dri`, sin `/dev/nvidia*`, sin `cmake` | sin GPU local; `concept_frames_stdlib 186 ms/frame` |
| Pendiente | `data/calibracion.json` ausente (`calibrado:false, muestras:0`) | **no hay ninguna medición MiniMax-H3 GPU todavía** |

## 4. Protocolo de arranque iterativo
1. Fijar guion: `guion_produccion.json` («Romero en ruinas», 6 planos) — único punto de partida.
2. Ejecutar `node scripts/cognitive_brain.mjs --iter` → aprende, escribe `CEREBRO/memoria.tsv`, grafo y bloque `[ITER_...]`.
3. Obtener GPU real: Colab T4 (`colab/HOLYai0wood_H3_T4.ipynb`, celda única, clona antes de instalar)
   o liberar slots en UI de Kaggle; pegar `CALIBRACION_JSONL` literal.
4. `python scripts/receive_telemetry.py --inputs data/colab_real/<archivo>.jsonl` → solo entonces
   se escribe `data/calibracion.json` con `inferencia_real:true`.
5. Repetir iteración con nueva evidencia; actualizar α/β y `CEREBRO/grafo.json`.

## 5. Conectores disponibles (10)
`dropbox`, `gmail`, `google_calendar`, `google_docs`, `google_drive`, `google_sheets`,
`google_slides`, `linear`, `notion`, `supabase` — todos `enabled`. Uso preferente:
Drive/Docs/Notion/Slides (documentación y entrega), Sheets/Supabase (tabla de mediciones y memoria),
Linear (seguimiento de mejoras), Gmail/Calendar (alertas y agenda de iteraciones), Dropbox (copia de respaldo).

### Registro de uso efectivo (ITER_HOLY_001, verificado vía API)
1. `google_drive` → `HOLYai0wood_memoria.tsv` (`19x4pLxY7X9_I6UY7CdV2zzc4_pIUeppe`): respaldo memoria TSV.
2. `dropbox` → `/HOLYai0wood/memoria.tsv` (`id:E2MGRAFRbGEAAAAAAAAABQ`): copia externa.
3. `google_sheets` → `HOLYai0wood · Romero en ruinas · Mediciones reales` (`13FpKLgzDRUK_Ui5XaNgkmZSDnIy5eumFi93XD3rrDUU`, hojas Mediciones/Iteraciones): 3 filas de mediciones honestas, `inferencia_real=false` en CPU.
4. `linear` → equipo `Holyaiwood` (`HOL`), issue `HOL-2` (`d1a6f0c9-f0a8-4478-b302-837431c985e1`): activar GPU T4 y calibrar con `inferencia_real:true`.
5. `notion` → página `HOLYai0wood · Cerebro Vigía Cognitivo · ITER_HOLY_001` (`442ac979-5866-8195-9a3b-f55fa04955df`): estado verificado y siguiente paso humano.
6. `google_docs` → `HOLYai0wood · Protocolo de arranque «Romero en ruinas»` (`17GUOuInIv_yz0iEOJ2HCuudjGflR0cOaQrYqxHfOZrU`): protocolo literal de ejecución Colab T4.
7. `google_slides` → `HOLYai0wood · Romero en ruinas · Arranque GPU T4` (`1fuXeCMX7uziqAV8AUm_myqhyylM81LHHaJnaVPW1Diw`): diapositiva de arranque.
8. `supabase` → proyecto `holyai0wood-cognitivo` (`aehqjsijoutvdmuoxjef`): tablas `memoria_tsv`, `mediciones_reales`, `iteraciones`; 2 mediciones y `ITER_HOLY_001` cargados.
9. `gmail` → borrador `r6183978792125798016` (asunto «HOLYai0wood · Activar GPU T4 y calibrar Romero en ruinas»): alerta lista para envío, **no enviada** sin confirmación del usuario.
10. `google_calendar` → evento recurrente diario `1cvdenhbul77cvdeev91iruahg` (7 días desde 2026-12-27): iteración del Cerebro Vigía.

## 6. Lecciones de memoria (X-RAY · impacto)
- La evidencia manda sobre la opinión: jamás marcar `calibrado:true` con `inferencia_real:false`.
- `--update` sobre kernel existente en vez de crear notebooks nuevos (`429 Too many new notebooks created`).
- Commits del puente con `[skip-kaggle] [skip-calibracion]` para no disparar workflows.
- Ninguna credencial de proyectos ajenos en este repositorio.
