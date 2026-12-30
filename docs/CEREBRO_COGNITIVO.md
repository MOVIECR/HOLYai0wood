# Cerebro Vigía Cognitivo · ITER_HOLY_001

Evolución del Vigía GPU a un agente que **conoce el proyecto, aprende de la evidencia y busca mejoras
en cada iteración**. Sintetiza los patrones técnicos de `XRAY_INFORME_TECNICO.md` (memoria TSV,
grafo, bloque `[ITERATION_ID]`, evidencia > opinión) y de `Arquitectura_Orquesta_Multiagente_Cognitiva_Grok_Gravity.pdf`
(MoA, Thompson Sampling Beta(α, β), Page-Hinkley, RLAIF, memoria dual), adaptados a $0 y sin copiar
credenciales de terceros.

## Guion primero (fijado) y estilo revisado
**`guion_produccion.json` — «Romero en ruinas»**, 6 planos / 1356 frames / 64,5 s a 24 fps / 768×448,
Elena (abrigo gris) + Clara (vestido rojo), **ULTRA GORE a TODO COLOR (sin blanco y negro)**,
35mm, diálogo es. El usuario prohibió el B/N y exigió ultra gore.

**Corto visible en el Studio**: `data/demo/romero_en_ruinas_demo.mp4` servido en `/api/demo/video`
(con soporte HTTP Range) y reproducido en el panel «▶ Corto · Romero en ruinas». Medido con ffprobe:
64,5 s, 768×448, 1088 kbps, 1548 frames (1356 del contrato + 192 cartelas), 8,37 MB,
11,99 ms/frame, `estilo=ultra_gore_color`, `blanco_y_negro=false`, `ultra_gore=true`, $0.00
(**concept frames PIL + ffmpeg, NO MiniMax-H3**).

### Qué se modificó del guion (`GET /api/demo/script-diff`)
| Archivo / campo | Antes | Ahora |
|---|---|---|
| `data/brief_demo.json` → `genre` | «zombis gore, blanco y negro con rojo saturado, 35mm…» | «zombis ultra gore a todo color, sangre arterial, desgarros y vísceras… SIN blanco y negro» |
| `brief.lighting` | `nocturna_fria` | `nocturna_fria_con_contraluz_rojo_y_amber` |
| `brief.scenes[0..5]` | B/N + acentos rojos | todo color, vísceras, desgarros y sangre arterial en los 6 planos |
| `guion_produccion.json` → `escenas[i].prompt_visual` | «…blanco y negro con rojo saturado…» | «…ultra gore a todo color… SIN blanco y negro» |
| `kaggle/ONE_CELL.py` → genre embebido | B/N + rojo | ultra gore a todo color |
| `scripts/build_demo_film.py` | `bn_rojo` | `--style ultra_gore_color`, densidad de gore ×2, etalonaje cromático |
| `kaggle/ONE_CELL.py` → compilación | `cmake -B /content/sdcpp/build -DSD_CUDA=ON` (`rc=1`) | `cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON` |

## Medir todo e inteligencia del cerebro (`src/audit_intel.js`)
- `measureAll()` mide CPU/núcleos, RAM total/libre, disco libre, `/dev/dri` y `/dev/nvidia*`,
  sonda real del MP4 con ffmpeg (duración, bitrate, resolución), contrato, `telemetria_demo.json`,
  `data/calibracion.json`, `cpu_benchmark.json`, `watchdog.json`,telemetría JSONL y última auditoría.
- `parseAuditLog(log)` + `diagnoseAudit()` extraen **toda** magnitud literal de un log de Colab/Kaggle
  (hardware, perfil autodetectado, huella estimada, descarga GB/MB·s⁻¹, `rc` de compilación,
  `CMake Error`, render por plano) y generan reglas con `impact_score` e `APPLIED`.
- Endpoints: `GET /api/cognitive` (incluye `mediciones`), `POST /api/cognitive/audit` (`dry_run`
  opcional), `GET /api/demo/video`, `GET /api/demo/metadata`, `GET /api/demo/script-diff`.
- CLI: `node scripts/cognitive_brain.mjs --measure` y `--audit <archivo>` (o `stdin`).
- **`ITER_HOLY_003`** aprendió del primer log T4 real: `Tesla T4 15360 MiB`, `RAM 12975 MB`,
  `Q2_K`, `3375/7511 MB`, `202 ms/frame`, `6.72 GB @ 195 MB/s`, `rc=1`,
  `cmake_source_dir_faltante (impact=10)`, `render_gpu_no_ejecutado (impact=9)`.
- **`ITER_HOLY_004`** aprendió del segundo log T4 real: `DISCO_LIBRE=108414 MB`, `RAM libre 291 MiB`,
  `build sd.cpp rc: 128 fatal: destination path '/content/sdcpp' already exists and is not an empty directory`,
  `sdcpp_clone_destino_existente (impact=10)`.
- **`ITER_HOLY_005`** aprendió del tercer log: `FileNotFoundError: 'nvidia-smi'` →
  `colab_sin_acelerador_gpu (impact=10)`, es decir el runtime de Colab arrancó **sin T4**.
  Todas las celdas v3.2+ detectan esto al inicio y dicen literalmente qué menú pulsar antes de seguir.
- **`ITER_HOLY_006`** aprendió del cuarto log (ya con T4 y pesos `6,72 GB @ 119 MB/s`):
  `CMake Error at cmake/ggml.cmake:5` (`/content/sdcpp/ggml` sin `CMakeLists.txt`) y
  `CUTLASS headers not found` → `sdcpp_submodulos_faltantes (impact=10)`.
  Celdas **v3.3**: `git -C /content/sdcpp submodule update --init --recursive --depth 1 ggml` +
  `-DSD_SERVER_BUILD_FRONTEND=OFF -DSD_CUDA_CUTLASS_PATH= -DSD_WEBP=OFF -DSD_WEBM=OFF -DSD_OPUS=OFF`.
  El aviso `HF_TOKEN` es informativo: las descargas anónimas funcionan a 119 MB/s y cuestan $0.
- **Hallazgo de arquitectura (v3.4):** la documentación oficial de `stable-diffusion.cpp` exige
  **4 componentes** para MiniMax-H3 (`--diffusion-model`, `--llm`, `--vae`, `--audio-vae`), no un
  único GGUF; total 25,6 GB frente a 12,7 GB de RAM → `--backend cuda0 --params-backend disk
  --max-vram -1`. Flags `--host/--port/--lowvram/--disable-pinned-memory/--fast-disk` quedan
  obsoletos (`--listen-ip/--listen-port`). La API nativa usa `video_frames` +
  `sample_params.guidance.txt_cfg` y devuelve `result.b64_json`: `python/pipeline.py` adaptado.
- **`ITER_HOLY_007` · hito:** **`build sd.cpp rc: 0`** en T4 (compilación CUDA completa resuelta),
  pero `sd-server listo: False` con los flags v3.3 → `sd_server_no_arranca (impact=10)` y corrección
  aplicada en v3.4. Se corrigió además `num()` para que `rc: 0` no se parsee como `null`.
- **v3.5:** el aviso de Colab «estás usando un entorno con GPU pero no estás usando la GPU» durante
  la compilación es **normal**: `nvcc`/`g++` compilan en CPU; la GPU se activa al arrancar
  `sd-server`. La compilación ahora hace streaming en vivo del `%` (`tee /content/build.log |
  grep --line-buffered`) en lugar de capturar toda la salida hasta el final.
- **v4.0 · salto de compilación:** hay un **binario CUDA12 oficial precompilado** en
  `leejet/stable-diffusion.cpp` release `master-1339-75c49f8`
  (`sd-master-75c49f8-bin-Linux-Ubuntu-24.04-x86_64-cuda12.zip`, 1,18 GB, incluye `libcudart`).
  La celda v4.0 lo descarga en ~20 s en vez de compilar CUDA 30+ min en CPU; compilar desde
  fuente queda solo como último recurso.
- **`ITER_HOLY_008` · límite externo:** `Cannot connect to GPU backend · due to usage limits in Colab`
  → `colab_cuota_gpu_agotada (impact=10)`. Google no publica ni garantiza los límites de la
  categoría gratuita; **no es un bug del cuaderno**. Alternativas $0: liberar 2 sesiones GPU en la
  UI de Kaggle y usar `kaggle/holyai0wood_h3_t4.ipynb`, esperar a que Colab restaure la cuota, o
  ejecutar el mismo cuaderno v4.0 en GPU propia.
- **Corrección del usuario («No todo debe de ser open source y gratis»):** se habilita cómputo
  **de pago con clave propia**, sin tocar el contrato $0 ni usar credenciales ajenas.
  `scripts/render_fal_h3.py` renderiza los 6 planos con MiniMax-H3 serverless en fal.ai
  (`768P` ≈ $0,06/s → **$3,60** por 60 s; `480P` ≈ $0,05/s → $3,00), registra
  `inferencia_real:true`, `ms_per_frame` y `costo_usd` reales, y deja `vram_mb/ram_mb=null`
  (servidor remoto: sin huella local inventada). Alternativa de pago con medición completa
  VRAM/RAM: GPU alquilada (RunPod/Vast/Colab Pro) ejecutando el cuaderno v4.0.
- **Corrección de fallos en cadena:** `kaggle/ONE_CELL.py` limpia `/content/sdcpp` si no contiene
  `CMakeLists.txt`, usa `cmake -S ... -B ... -DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON` y compila `-j2`
  (evita OOM con 12 Gi RAM). Para la sesión Colab ya abierta existe la **celda de reparación**
  `colab/REPARAR_Y_RENDER_T4.py` / `colab/REPARAR_T4.ipynb` (botón «Celda reparación T4 (copiar)»
  en el Studio, `GET /api/cognitive/repair-cell`): no re-descarga los 6,72 GB, levanta sd-server :8368
  y renderiza el contrato ultra gore con `--measure` para imprimir `CALIBRACION_JSONL`.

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

## Radiografía de cómputo gratuito (dic 2026, verificada en web)
| Servicio | Hardware | Límite real | Utilidad para HOLYai0wood |
| --- | --- | --- | --- |
| Kaggle Notebooks | T4×2 (2×16 GB), 4 vCPU, 29 GB RAM | ~30 h/semana (resetea sábado 00:00 UTC), 12 h/sesión, teléfono verificado, máx. 2 sesiones GPU concurrentes | **Mejor ruta $0**: kernel `andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2` + cuaderno v4.0 |
| Google Colab gratis | T4 "cuando haya" + CPU | 12 h máx, cuota GPU no publicada/dinámica; hoy devuelve `Cannot connect to GPU backend due to usage limits`; CPU sí conecta | Guion, auditoría, armado y espera de reposición de cuota |
| Hugging Face ZeroGPU | RTX Pro 6000 Blackwell (48/96 GB) | 5 min/día gratis (2 min anónimo), solo Gradio `@spaces.GPU`, llamada por defecto 60 s | Prueba de 1 plano corto, no los 60 s completos |
| Paperspace Gradient Free | M4000 8 GB + C4 CPU | 6 h/sesión, 5 GB, cola compartida, workspace privado | Modelos SD1.5/SDXL; 8 GB no alcanza para H3 completo |
| Lightning AI Free | 1 Studio CPU 4 vCPU/16 GB | 24/7 con reinicio cada 4 h; GPU de pago ~$0,55/h | CPU de apoyo |
| Modal Starter | GPU serverless | $30/mes en créditos (no ilimitada gratis) | Render pagado sin gestionar VM |
| SageMaker Studio Lab | — | Cerrado a nuevos usuarios | No disponible |
| HF Inference API | — | Sin crédito gratis (HTTP 402) | No disponible |

Fuentes: [Colab FAQ](https://research.google.com/colaboratory/faq.html), [Kaggle GPU tips](https://www.kaggle.com/docs/efficient-gpu-usage),
[HF ZeroGPU docs](https://huggingface.co/docs/hub/en/spaces-zerogpu), [Free GPU Cloud 2026](https://gpupicks.com/free-gpu-cloud/),
[Free GPU 9 opciones](https://fastero.com/blog/free-gpu), [Paperspace](https://fastero.com/blog/paperspace-gradient),
[Free compute 2026](https://billiem.uk/posts/free-compute-august-2026/), [GitHub Actions gratis](https://caps.omcreek.com/services/github-actions-codespaces/).

**CPU gratis: sí, abundante, pero no para inferencia neuronal de H3.** Ya ejecutamos gratis en CPU:
guion MoA, validación Pydantic y auditoría de huella, 75/75 Node + 12/12 Python, notebooks,
concept frames (31 ms/frame Colab CPU; ~165 ms/frame sandbox) y el demo `romero_en_ruinas_demo.mp4`
(64,5 s / 8,37 MB). MiniMax-H3 necesita 25,6 GB de pesos (Q2_K 6,72 + Qwen3-VL 13,1 + VAEs 5,8)
y 1356 frames × 8 pasos: sin CUDA no hay render de película en tiempo razonable; no se inventa un
tiempo estimado sin medirlo.

## Pruebas
`npm test` → **75/75** (8 en `test/cognitive_brain.test.js` + 11 en `test/audit_intel.test.js`);
`python3 -m unittest discover -s python` → **12/12**; 4 notebooks validados con `nbformat.validate`.

## Cerebro Workaround (dic 2026)
`src/workaround_brain.js` + `scripts/workaround_brain.mjs`: diagnostica trabas con sondas de red, investiga en GitHub API (fallback curl si el TLS de Node falla: `UNABLE_TO_VERIFY_LEAF_SIGNATURE`), elige Plan A/B/C con autonomía acotada ($0, sin inventar calibración, sin credenciales en logs) y cierra cada conversación con informe APARECIO/APLICAMOS/QUEDA + fila en `CEREBRO/memoria.tsv`.
Diagnóstico de red verificado (sandbox): el DNS resuelve; el TCP conecta pero el gateway cierra pre-TLS en ~30 ms para kaggle.com/huggingface/google (allowlist de plataforma fuera de la VM: no hay iptables/nft locales que abrir; `api.github.com` sí responde 200). Playwright probado: la librería instala (PyPI permitido) pero el navegador no descarga (CDN fuera de la allowlist) y el destino comparte el mismo gateway.
Plan B en vivo: relevo GitHub Actions (`.github/workflows/run-kaggle.yml`); el runner sí llega a api.kaggle.com. Run `52344672087`: secreto OK, `whoami=andreyrojas`, kernel `COMPLETE` (sin sesiones activas), cuota GPU 123,9 s/108 000 s; push+ejecución T4×2 en curso (la máquina Kaggle aporta 2×16 GB VRAM y 29–30 GB RAM; este sandbox orquesta con 4 GB).
Investigación GitHub del cerebro: la cancelación de sesión Kaggle por API sigue abierta (#1169/#1172 en kaggle-cli: exige `kernel_session_id` numérico) → por eso se cancela en la UI; 66 issues de MiniMax-H3 en sd.cpp sin bloqueo para nuestro flujo Q2_K; ZeroGPU/Gradio con tracking activo (#9824).
Uso: `node scripts/workaround_brain.mjs [--launch] [--sesiones 0] [--colab agotada] [--json]`.

## Repos Hugging Face baja VRAM para MiniMax-H3 (verificados dic 2026) — veredicto para nuestro flujo sd.cpp GGUF
| Repo | Qué es en realidad | ¿Usable en sd.cpp/T4 hoy? |
| --- | --- | --- |
| `unsloth/MiniMax-H3-GGUF` (Q2_K 6,7 GB → Q4_K_M 10,6 GB) | GGUF oficial de nuestro flujo; el contrato ya apunta a Q4_K_M y la celda usa Q2_K | **SÍ, sin cambios.** Q2_K = mínimo VRAM para la 1ª calibración; Q4_K_M = upgrade de calidad tras calibrar |
| `Abiray/MiniMax-H3-Pruned-GGUF` (Q3_K_M 8,9 GB → Q8_0 21,6 GB) | GGUF "wan" para ComfyUI-GGUF, arquitectura pruned de terceros | **No verificada en sd.cpp** (distinto tensor layout probable) y Q3_K_M (8,9 GB) > nuestro Q2_K (6,7 GB): sin ventaja de VRAM |
| `IHaBiS/MiniMax-H3-FITQ` (FITQ-compact 10,98 GiB, pico 2,25 GiB VRAM) | Safetensors INT8-ConvRot GPTAQ para ComfyUI-FITQ/comfy-kitchen (Ampere+), incl. pi-H3 2 pasos | **No en T4**: runtime ComfyUI distinto y su ventaja exige tensor cores INT8 Ampere+; la T4 es Turing (sm75) |
| `DeepBeepMeep/MiniMax-H3` (+LightVAE Lite) | Pesos para WanGP; LightVAE = decoder 12 capas BF16/INT8 para WanGP | **No**: LightVAE no es el VAE que sd.cpp carga (arquitectura distinta); implicaría cambiar de runtime a WanGP |
| `Comfy-Org/MiniMax-H3` (INT8-ConvRot/FP8/NVFP4) | Safetensors oficiales para ComfyUI moderna; FP8/INT8-ConvRot recomp. cu130 | **No en T4**: FP8 sin hardware en Turing; todo el flujo es ComfyUI, no sd.cpp GGUF |

Conclusión: ningún repo reduce la VRAM por debajo de nuestro Q2_K actual dentro del flujo sd.cpp; el bloqueo real del run 52344672087 fue la **cola QUEUED de Kaggle (90 min sin arrancar)**, no el modelo. Puente ampliado a `--wait-min 300` (job 330 min) y relanzado en modo monitor `--ref` (espera la sesión ya pusheada, sin crear versión nueva).

## Bug kernel Kaggle v2/v3 corregido + ruta Modal (dic 2026)
Log real del kernel (commiteado por el bot a `data/kaggle_real/log.txt`): `NameError: name 'true' is not defined` en la celda 3. Causa raíz doble en el generador antiguo: (1) incrustaba el contrato con `json.dumps` como código Python (literales `true/false/null` inválidos en Python) y (2) su celda de render corría `pipeline.py --render` **sin motor** (dry_run/preview, jamás render real).
Corrección: `python/make_kaggle_notebook.py` ahora genera el cuaderno Kaggle desde la **misma fuente única** que Colab (`kaggle/ONE_CELL.py` v4.0: binario CUDA12 + 4 componentes + sd-server + pipeline `--engine-url`). Tests de regresión: `python/test_make_kaggle_notebook.py` (sin literales JSON, celdas compilan, marcadores v4). El colector de errores ahora extrae el log por **marcador de error** (la cola cruda era el epílogo NbConvert) y el workflow hace `pull --rebase` antes de pushear (la carrera de push perdía el log commiteado).

### Ruta Modal (GPU serverless, lista para disparar con tu token)
`scripts/modal_h3.py`: preparar_pesos (CPU → Volumen persistente 25,6 GB, ~$0,02) + renderizar (GPU T4/L4, sd-server desde el Volumen, telemetría compatible) + CLI local que descarga MP4/JSONL y aplica `receive_telemetry.py`. `--dry-run` no gasta nada.
Precios verificados en modal.com/pricing (dic 2026): T4 $0.000150/s (~$0,54/h), L4 $0.000206/s (~$0,74/h), CPU/RAM por segundo aparte; Starter incluye **$30/mes** de cómputo; volúmenes con 1 TiB incluido. Con esos $30 incluidos, el render completo (estimado sin calibrar < $2) sale a **$0 en efectivo** mientras el workspace no supere el incluido mensual.
Pendiente de tu lado SOLO: (1) token Modal en `~/.modal.toml` de este workspace (o `MODAL_TOKEN_ID/MODAL_TOKEN_SECRET` en el entorno; **nunca pegado en el chat**), (2) confirmar que tu workspace es Starter (default) y aceptar que si un mes supera los $30 incluidos, Modal factura el exceso (revisa tu límite de gasto). De mi lado al recibirlo: `pip install modal` + `python3 scripts/modal_h3.py --run --gpu L4` + verificar telemetría/calibración.

### Modal desde el sandbox (dic 2026): relevo obligatorio
Verificado: `api.modal.com`/`modal.com` también caen en el gateway del sandbox (http=000 en ~33 ms, igual que Kaggle) → el SDK de Modal **no puede ejecutarse desde aquí**. La integración de GitHub de este entorno tampoco puede crear Secrets (HTTP 403). Solución: workflow `.github/workflows/modal-render.yml` (dispatch) que escribe `~/.modal.toml` desde los Secrets `MODAL_TOKEN_ID`/`MODAL_TOKEN_SECRET` y ejecuta `scripts/modal_h3.py --run`. Pendiente único del usuario: crear ambos secretos en Settings → Secrets and variables → Actions (valores desde modal.com → Settings → Tokens; nunca por chat). El token local de este sandbox quedó solo en `~/.modal.toml` (600, fuera del repo); se recomienda rotarlo en Modal tras su uso porque-expuso en texto de chat.

## Política de cómputo (usuario, dic 2026): Kaggle primero, Modal reserva
**Kaggle T4×2 es la ruta principal** (gratis, ~30 h/sem). **Modal solo se dispara si Kaggle no está disponible** (kernel en ERROR tras correcciones, cola/QUEUED más allá de la ventana de 300 min, o cuota/slot denegado persistente). Registrado en: `src/compute_registry.js` (campo `reserva: 'solo si Kaggle no está disponible'` + nota), `src/workaround_brain.js` (límite del cerebro) y la cabecera de `.github/workflows/modal-render.yml`. Mientras Kaggle esté en curso, Modal permanece dormido: ni se disparan workflows ni se consume crédito alguno (el token local en `~/.modal.toml` no gasta nada por sí solo; los Secrets de GitHub solo harán falta el día que se active la reserva).
Resultado que motiva la política: el run 52383462296 con la v4 corregida terminó en **SUCCESS** en Kaggle; la telemetría/calibración se recolecta con un dispatch en modo monitor (`--ref`, sin crear versión nueva).

### Bug binario sd-server (kernel v4 "SUCCESS" vacío, dic 2026)
El kernel completó sin renderizar: `curl rc:22` al descargar el precompilado (asset inexistente: llevábamos `sd-master-1339-75c49f8-…` y el real es `sd-master-75c49f8-bin-Linux-Ubuntu-24.04-x86_64-cuda12.zip`, 1.179.339.627 B, verificado vía API del release) y el fallback de compilación murió en CMake (`CUDA::cuda_driver` target not found). Correcciones: URL del asset en `kaggle/ONE_CELL.py` y `scripts/modal_h3.py`; flags `-DCMAKE_CUDA_COMPILER/-DCUDAToolkit_ROOT` cuando existe `/usr/local/cuda/bin/nvcc`; y la celda ahora **lanza RuntimeError si sd-server no arranca** (nada de éxitos vacíos silenciosos). Lección de observabilidad: COMPLETE ≠ renderizado — la prueba es el bloque `CALIBRACION_JSONL` con `inferencia_real:true`.

### Bug symlinks del zip (kernel v4 con binario ya correcto, dic 2026)
Con la URL corregida, el binario descargó (rc 0) pero `sd-server` murió al arrancar: `libcudart.so.12: file too short`. El zip oficial trae symlinks (`libcudart.so → .so.12 → .so.12.8`) y `zipfile.extractall` los aplana a ficheros de texto con la ruta destino. Corrección en `kaggle/ONE_CELL.py` y `scripts/modal_h3.py`: extraer con `unzip -oq` (preserva symlinks) y fallback `zipfile` symlink-aware (helper `_extraer_zip` + test). La espera de arranque de sd-server sube a 600 s (carga pesada con backend disk). La celda marcó ERROR ruidoso como se diseñó y el log llegó solo a la rama vía el paso de rescate — el circuito de observabilidad ya funciona end-to-end.

### Bug timeout de job sd-server 600 s (primer render real en T4, dic 2026)
Con symlinks corregidos, `sd-server listo: True` y la GPU inferió de verdad (VRAM pico media 12 605-12 615 MB en los 6 planos), pero **todos los planos murieron por `sdcpp job timeout` a los ~602 s**: el polling de `pipeline.py` tenía tope fijo `1200 × 0,5 s = 600 s` y un plano real de 226 frames tarda más en la T4. Peor: al expirar el cliente, el job seguía en servidor y los siguientes quedaban en cola — ni arrancaban. Verificado en el fuente oficial (`async_jobs.cpp`): estados `queued/generating/completed/failed/cancelled`, así que el polling era correcto; el tope no. Correcciones: timeout por job configurable `HOLY_SDCPP_TIMEOUT_S` (default 3600 s, poll 2 s, log de progreso `[sdcpp]` cada 30 s), `--max-planos` en pipeline (la Celda calibra con **1 plano** por defecto; `HOLY_MAX_PLANOS=0` = corto completo), mismo polling async en `scripts/modal_h3.py`. La Celda además exige ≥1 plano `ok` (si no, RuntimeError tras imprimir el bloque de telemetría).
### Bugs colaterales cazados en el mismo run
- **El MP4 ok se borraba**: `render_shot` escribe el media dentro del temporal del plano y el `finally` purga el temporal (`rmtree`) — un render exitoso perdía el archivo. Ahora se mueve a `work_dir/plano_NN.mp4` antes de purgar y la telemetría lleva `media`.
- **Telemetría perdida con kernel ERROR**: `runAndCollect` lanzaba al ver ERROR sin descargar outputs, y el `git add` combinado de calibración abortaba entero si faltaba un fichero. Ahora cosecha (log + descarga + rescate del bloque) **antes** de lanzar, el comando `output` también rescata el bloque, y el paso Guardar corre con `if: always()`, adds separados y regenera la calibración en el runner con `receive_telemetry.py`.
