# BIBLIA DE HOLYai0wood Studio (Cerebro Vigía · memoria semántica)

> Documento vivo de conocimiento del proyecto. Fuente de verdad para lo que **somos**,
> **qué estamos haciendo** y **cómo funciona**. Nunca incluir credenciales de terceros.

## 1. Identidad y propósito
- **Proyecto:** HOLYai0wood Studio (`MOVIECR/HOLYai0wood`, rama `arena/d26a3883-holyai0wood`).
- **Meta:** judicial cinematográfico completo con MiniMax-H3 (video + audio estéreo, diálogo en español),
  100% open source, presupuesto **$0** en el contrato; el usuario autorizó además
  **cómputo de pago con clave propia** («No todo debe de ser open source y gratis»):
  `scripts/render_fal_h3.py` (fal.ai MiniMax-H3 ≈ $3,60 por 60 s a 768P) o GPU alquilada
  ejecutando el cuaderno v4.0. Sin inventar mediciones ni hardware; sin credenciales ajenas.
- **Guion de arranque (primer guion en pruebas):** **`guion_produccion.json` — «Romero en ruinas»**,
  6 planos / 1356 frames estimados / 64,5 s a 24 fps / 768×448; Elena (abrigo gris) y Clara (vestido rojo),
  **ULTRA GORE a TODO COLOR** (sin blanco y negro), 35mm. Demo PIL+ffmpeg ya renderizada:
  `data/demo/romero_en_ruinas_demo.mp4` (64,5 s, 1548 frames = 1356 del contrato + 192 cartelas,
  11,99 ms/frame, 8,37 MB, `estilo=ultra_gore_color`, `blanco_y_negro=false`, **no MiniMax-H3**),
  visible en el panel «▶ Corto · Romero en ruinas» del Studio (`/api/demo/video`, soporta Range).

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
- **Cerebro Cognitivo** (`src/cognitive_brain.js`, `src/audit_intel.js`, `scripts/cognitive_brain.mjs`):
  memoria TSV (`CEREBRO/memoria.tsv`), grafo (`CEREBRO/grafo.json`), reputaciones Beta(α, β) con
  Thompson Sampling, Page-Hinkley para drift, **instrumentación total** (`measureAll()`: CPU, RAM,
  disco, `/dev/dri`, ffprobe real del MP4, contrato, telemetría, watchdog, calibración) e
  **ingesta de logs literales** (`parseAuditLog` + `diagnoseAudit` → `data/colab_real/audit_ultimo.json`,
  `POST /api/cognitive/audit`, CLI `--audit <archivo>`, `--measure`).
- **Anti-sintético:** `scripts/receive_telemetry.py` y `src/calibrate.js` exigen
  `inferencia_real === true`; excluyen `preview===true`, `sintetico`, `vram==null && ms<10`
  y `concept_cpu` (ms mediana 1.375). `data/calibracion.json` solo se escribe con datos reales.

## 3. Estado verificado (evidencia, no opinión)
| Recurso | Medición real | Consecuencia |
|---|---|---|
| Colab CPU 12 h | `nproc=2`, `12 Gi` RAM, `108 G` disco, `GPU_LOCAL: False`, `$0.00`; composición `1356 frames / 41731 ms = 31 ms/frame` | baseline concept, `inferencia_real:false`, `receive_telemetry.py rc=1` |
| Kaggle T4 | `whoami=andreyrojas`, cuota `0s/108000s`, 2 sesiones GPU ocupadas → `Maximum batch GPU session count of 2 reached`; «No Active Events» en UI | no hay slot desde sandbox (`ECONNRESET`); usar Colab T4 o cancelar sesiones en UI |
| Sandbox local | `cores:2`, `RAM 3940 MB`, sin `/dev/dri`, sin `/dev/nvidia*`, sin `cmake` | sin GPU local; `concept_frames_stdlib 186 ms/frame` |
| Colab T4 (log real pegado, `ITER_HOLY_003`) | `Tesla T4 15360 MiB, driver 580.82.07`, `RAM 12975 MB`, `DISCO_LIBRE 115238 MB`, `PERFIL=local_low_vram`; `modelo=unsloth/MiniMax-H3-GGUF:Q2_K`, `estimado VRAM/RAM=3375/7511 MB`, `202 ms/frame`, `~4.57 min`, `optimo`, `$0.00`; pesos `6.72 GB @ 195 MB/s`; **`build sd.cpp rc: 1`** `CMake Error: source directory "/content/HOLYai0wood" does not appear to contain CMakeLists.txt` | causa raíz: `cmake -B ...` sin `-S /content/sdcpp`; **corregido** a `cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON` en `kaggle/ONE_CELL.py` + notebook regenerado |
| Colab T4, 2.º log (`ITER_HOLY_004`) | `DISCO_LIBRE=108414 MB`, `Mem 12Gi / free 291Mi / available 11Gi`; **`build sd.cpp rc: 128`** `fatal: destination path '/content/sdcpp' already exists and is not an empty directory` | causa: clone previo dejó `/content/sdcpp` incompleto; corregido limpiando si falta `CMakeLists.txt`, `cmake -S ... -DSD_BUILD_EXAMPLES=ON` y `-j2`. Celda de reparación lista: `colab/REPARAR_Y_RENDER_T4.py` / `colab/REPARAR_T4.ipynb` |
| Colab sin acelerador (`ITER_HOLY_005`) | `FileNotFoundError: [Errno 2] No such file or directory: 'nvidia-smi'` tras clonar el repo | runtime arrancó en CPU (sin T4); las celdas v3.2 lo detectan al inicio e indican `Entorno → Cambiar tipo de entorno → T4 GPU → Guardar` |
| Colab T4, 3.º log (`ITER_HOLY_006`) | `PLANOS=6 FRAMES=1356`, `3375/7511 MB`, `202 ms/frame`, `6,72 GB @ 119 MB/s` en caché; **`build sd.cpp rc: 1`** `cmake/ggml.cmake:5: /content/sdcpp/ggml does not contain a CMakeLists.txt` + `CUTLASS headers not found` | `git clone --depth 1` no trae submodulos; celdas v3.3 inicializan `ggml` y desactivan CUTLASS/frontend/webp/webm/opus (`-DSD_CUDA_CUTLASS_PATH=`, `-DSD_SERVER_BUILD_FRONTEND=OFF`) |
| Colab T4, 4.º log (`ITER_HOLY_007`) | **`build sd.cpp rc: 0`** (compilación CUDA OK), pero `sd-server listo: False` con un `-m` y flags obsoletos | v3.4 arranca con los 4 componentes y flags actuales; imprime `sd_server.log` si falla |
| Colab, cuota (`ITER_HOLY_008`) | `Cannot connect to GPU backend · due to usage limits in Colab` | **límite externo de Google, no bug del cuaderno**: Kaggle T4×2 (liberar 2 sesiones en UI), esperar reposición de cuota o GPU propia con el mismo cuaderno v4.0 |
| Pendiente | `data/calibracion.json` ausente (`calibrado:false, muestras:0`); `SIN RENDER GPU REAL` | **no hay ninguna medición MiniMax-H3 GPU todavía**; al ejecutar el cuaderno v4.0 con T4 se genera `CALIBRACION_JSONL` |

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
- **Estilo del corto fijado por el usuario:** PROHIBIDO blanco y negro; **ULTRA GORE a TODO COLOR**.
  Se modifica `data/brief_demo.json` (genre/lighting/scenes) → `guion_produccion.json`
  (`escenas[i].prompt_visual`), `kaggle/ONE_CELL.py` (genre embebido) y
  `scripts/build_demo_film.py --style ultra_gore_color` (color + densidad de gore ×2).
  El Studio muestra el diff exacto en `/api/demo/script-diff` y reproduce el MP4 en `/api/demo/video`.
- **CMake en Colab/Kaggle:** `cmake -B <build>` sin `-S <src>` usa el cwd del repo como fuente y falla
  (`rc: 1`). Siempre `cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON`.
- **Clone idempotente:** un `git clone` interrumpido deja `/content/sdcpp` a medias y el siguiente
  falla `rc=128`. Si no existe `CMakeLists.txt`, `rm -rf /content/sdcpp` antes de clonar; compilar
  con `-j2` para no agotar 12 Gi RAM. Celda lista para la sesión abierta: `colab/CELL_COPY_PASTE_T4.py`.
- **Submodulos de sd.cpp:** `git clone --depth 1` NO baja submodulos; `ggml` es obligatorio
  (`git -C /content/sdcpp submodule update --init --recursive --depth 1 ggml`). CUTLASS, frontend,
  WebP/WebM/Opus son opcionales y se desactivan con flags vacíos/OFF para no descargar GB extra.
- El aviso `HF_TOKEN` de Hugging Face es informativo: sin token funciona anónimo ($0, 119 MB/s).
- **MiniMax-H3 = 4 componentes en sd.cpp** (doc oficial y wiki): `minimax_h3_fl2va_pruned-Q2_K.gguf`
  (6,72 GB, ya en caché) + `qwen3vl_32b_minimax_h3-Q2_K_M.gguf` (13,10 GB) +
  `vae/minimax_h3_video_vae_fp16.safetensors` (5,21 GB) +
  `vae/minimax_h3_audio_vae_fp32.safetensors` (0,61 GB), todos en `unsloth/MiniMax-H3-GGUF`.
  Con 12,7 GB RAM, arrancar `sd-server` con `--diffusion-model … --llm … --vae … --audio-vae …
  --listen-ip 127.0.0.1 --listen-port 8368 --backend cuda0 --params-backend disk --max-vram -1
  --sampling-method euler --cfg-scale 1`. API nativa: `POST /sdcpp/v1/vid_gen` con `video_frames`,
  `fps`, `sample_params.sample_method/sample_steps/guidance.txt_cfg`; resultado `result.b64_json`.
- Medir todo antes de actuar: `node scripts/cognitive_brain.mjs --measure` y pegar el log en
  `/api/cognitive/audit`; las estimaciones de huella NO son mediciones (`inferencia_real:false`).
- La evidencia manda sobre la opinión: jamás marcar `calibrado:true` con `inferencia_real:false`.
- `--update` sobre kernel existente en vez de crear notebooks nuevos (`429 Too many new notebooks created`).
- Commits del puente con `[skip-kaggle] [skip-calibracion]` para no disparar workflows.
- Ninguna credencial de proyectos ajenos en este repositorio.
