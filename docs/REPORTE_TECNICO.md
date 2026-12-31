# HOLYai0wood Studio · Reporte técnico del sistema

**Obra:** «Romero en ruinas» — cortometraje de 6 planos, 1356 frames @ 24 fps (64,5 s), 768×448, color, ultra gore, diálogo en español, audio estéreo, estética 35 mm. Sin blanco y negro, por contrato.
**Rama:** `arena/d26a3883-holyai0wood` · **Pruebas:** 76/76 Node + 12/12 Python · **Presupuesto:** $0 (invariante `presupuesto_usado_usd = 0.0` hasta orden explícita de pago).

---

## 1. Mapa de capas (qué hace cada pieza y cómo)

### 1.1 Contrato y guion (la única fuente de verdad)
- `guion_produccion.json`: los 6 planos con prompt, seed, pasos (8), modelo declarado (`unsloth/MiniMax-H3-GGUF:Q4_K_M`), perfil `local_low_vram`, resolución y duración. Todo el sistema lee de ahí; nada se inventa fuera.
- `python/pipeline.py`: valida el contrato (Pydantic), audita la **huella de hardware** antes de descargar un solo peso (VRAM/RAM/disco necesarios = pesos + KV + VAE + 10 %) y aborta si no cabe. Si no cabe, no gasta ancho de banda.
- Guion generado con **MoA** (mezcla de agentes: guionista, director de arte, diseñador sonoro, auditor técnico) y pulido por el cerebro cognitivo; reportería de investigación en `src/research.js`/`src/groq.js`.

### 1.2 Cerebros (cuatro, todos autocontenidos en el repo)
1. **Cerebro Cognitivo** (`src/cognitive_brain.js`, `scripts/cognitive_brain.mjs`): memoria TSV (`CEREBRO/memoria.tsv`), grafo de conocimiento, Thompson Sampling Beta (reputación que aprende con evidencia real), Page-Hinkley (detectar drift), iteraciones con ID (`ITER_HOLY_001…008`). Regla de oro: **evidencia medida > opinión**; jamás `sysadmin:`.
   - `src/audit_intel.js`: lee logs de auditoría y diagnostica fallos (p. ej. `colab_cuota_gpu_agotada`, `sd_server_no_arranca`, `sdcpp_submodulos_faltantes`) con severidad y arreglo aplicado.
2. **Cerebro Vigía GPU** (`src/watchdog.js`, `scripts/watchdog.mjs`): vigila Kaggle; cuando se libera un slot T4, lanza la actualización del **mismo kernel** (sin crear notebooks nuevos) y recoge la telemetría.
3. **Orquesta CPU** (`src/cpu_orchestrator.js`): reparte el trabajo CPU (guion, auditoría, storyboard, tests) entre especialistas; es lo que mantiene el proyecto avanzando sin GPU.
4. **Cerebro Workaround** (`src/workaround_brain.js`, `scripts/workaround_brain.mjs`): diagnostica trabas con sondas de red reales, investiga workarounds en GitHub API (con fallback curl si el TLS de Node falla), elige **Plan A/B/C** y cierra cada ciclo con informe *APARECIÓ / APLICAMOS / QUEDA* + fila en la memoria TSV. Autonomía acotada: $0, sin inventar calibración, sin credenciales en logs.

### 1.3 Registro de cómputo (`src/compute_registry.js`)
Catálogo vivo de backends ordenado por coste: Kaggle T4×2 (~30 h/sem, 2×16 GB VRAM, 29–30 GB RAM), Colab T4/CPU 12 h, HF ZeroGPU (5 min/día, solo Gradio), Paperspace M4000 8 GB, Lightning CPU, Modal (créditos), fal.ai MiniMax-H3 (pago opt-in). Cada entrada lleva hardware, cuota real verificada y notas de compatibilidad.

### 1.4 Motor de inferencia real (donde haya GPU CUDA)
- **stable-diffusion.cpp `sd-server`**, binario oficial precompilado CUDA 12 (`master-1339-75c49f8`, ~1,18 GB, descarga en ~20 s; compilar en vivo tardaba 15–30 min). Si ya existe en disco, la celda lo reutiliza.
- **4 componentes MiniMax-H3** (`unsloth/MiniMax-H3-GGUF`, 25,6 GB en disco): modelo de difusión `fl2va_pruned-Q2_K.gguf` (6,72 GB) + LLM `qwen3vl_32b` (13,1 GB) + VAE de vídeo fp16 + VAE de audio fp32.
- Arranque clave: `--backend cuda0 --params-backend disk --max-vram -1` (los pesos hacen streaming disco→RAM→VRAM: por eso cabe en una T4 de 15 GB) + `--sampling-method euler --cfg-scale 1`.
- API local: `POST /sdcpp/v1/vid_gen` con `{prompt, width, height, video_frames, fps, sample_params}` → resultado en `result.b64_json` (base64). Render por plano, 8 pasos.
- **Alternativa pago (lista, NO ejecutada):** `scripts/render_fal_h3.py` contra fal.ai MiniMax-H3 con `FAL_KEY` propia (~$3,60 los 60 s a 768P, telemetría compatible `estimado/medido`, `inferencia_real:true`); exige orden explícita (rompería el invariante $0).
- **Demo CPU (honesta):** concept frames PIL + ffmpeg (`data/demo/romero_en_ruinas_demo.mp4`, 64,5 s, 11,99 ms/frame) — es storyboard animado etiquetado `inferencia_real:false`, **nunca** se presenta como render H3.

### 1.5 Puentes a GPU gratuita
- **Kaggle API** (`src/kaggle.js` + `scripts/kaggle_api.mjs`): `SaveKernel` con `SAVE_AND_RUN_ALL` y `machine_shape: NvidiaTeslaT4`, polling de `GetKernelSessionStatus`, descarga de outputs, `GetAcceleratorQuotaStatistics`. Fix incluido: `--update` sin valor resuelve solo al kernel existente; por defecto usa el cuaderno **Kaggle** (rutas `/kaggle/working`), no el de Colab.
- **Kaggle MCP** (`scripts/kaggle_mcp.mjs`): cliente JSON-RPC propio sobre `https://www.kaggle.com/mcp` (initialize → sesión → tools/call SSE; probado contra mock local). `create/status/info/cancel` — ojo: cancelar exige `kernel_session_id` numérico que la API pública no expone por slug (issues abiertos #1169/#1172 en kaggle-cli).
- **GitHub Actions relevo** (`.github/workflows/run-kaggle.yml`): el runner de GitHub sí tiene salida total a kaggle.com (el sandbox de Arena no: allowlist de plataforma). Diagnósticos `RAW_STATUS/RAW_QUOTA/whoami` en el log, push+espera (300 min), artefacto y commit de telemetría/log a la rama. `calibracion.yml` auto-calibra cuando aterriza un JSONL.
- **Colab**: cuadernos v4.0 autocontenidos (`colab/HOLYai0wood_H3_T4.ipynb`, `REPARAR_T4.ipynb`, `CELL_COPY_PASTE_T4.py`). Fuente única: `kaggle/ONE_CELL.py` → regenera los 3 cuadernos (4 notebooks validados con `nbformat.validate`).

### 1.6 Calibración honesta (el corazón anti-alucinación)
- Cada render real emite telemetría JSONL (`CALIBRACION_JSONL`): `estimado` (predicción del modelo de costes) vs `medido` (ms/frame, VRAM/RAM reales), `inferencia_real`, coste.
- `scripts/receive_telemetry.py` + `src/calibrate.js` validan la huella (rechazan preview/`inferencia_real:false` como calibración) y solo entonces escriben `data/calibracion.json` con escalas aprendidas.
- **Estado hoy: SIN calibración real** (archivo ausente) — se espera la primera GPU que complete el kernel v3.

### 1.7 Studio web y conectores
- `src/server.js` (Node, puerto 3000): sirve la UI (`public/index.html`, `public/guion.js`) y la API: contrato/guion, backends, calibración, puente Kaggle, **celda de reparación T4 completa lista para copiar** (`/api/cognitive/repair-cell` entrega el cuaderno v4.0 entero, nunca fragmentos) y el demo en streaming (`/api/demo/video`, range 206).
- **10 conectores activos** (Google Drive/Docs/Sheets/Slides/Gmail, Dropbox, Notion, Linear, Supabase, Calendar; IDs en `CEREBRO/BIBLIA_HOLYAI0WOOD.md` §5): hoja «Mediciones», página de iteración, issue `HOL-2`, borrador de alerta (sin enviar), evento diario del Vigía…

---

## 2. Flujo completo (extremo a extremo)
1. **Guion MoA** → `guion_produccion.json` (única verdad).
2. **Auditoría de huella** (CPU, $0): ¿caben 25,6 GB de pesos + estados en VRAM/RAM/disco de la GPU destino?
3. **GPU** (la que sea, ver §3): descarga binario CUDA12 + 4 componentes → arranca `sd-server` → render por plano (8 pasos euler) → MP4 por plano.
4. **Telemetría** JSONL por plano → `receive_telemetry.py` → `data/calibracion.json` (escalas reales) → el estimador queda calibrado para planificar siguientes renders sin GPU (_estimado_ fiable).
5. **Ensamble**: `src/film.js`/ffmpeg concatena los 6 planos → corto final visible/descargable en el Studio.

## 3. ¿Da igual de dónde venga la GPU? Casi: requisitos reales
La misma celda v4.0 corre en cualquier **CUDA Linux con internet** que cumpla: GPU NVIDIA ≥6–8 GB VRAM (Q2_K + `disk` streaming; ideal 12–16 GB), RAM ≥12 GB (ideal 29–30 GB), disco ≥40 GB, salida a GitHub/Hugging Face para pesos.

| Fuente | ¿Sirve la celda tal cual? | Nota |
| --- | --- | --- |
| Kaggle T4×2 / T4 | ✅ (en cola ahora, v3) | ~30 h/sem gratis; cola batch puede tardar horas |
| Colab T4/L4/A100 | ✅ | Cuota GPU gratuita hoy agotada en esta cuenta (`ITER_HOLY_008`); CPU sí |
| GPU propia / alquilada (RunPod, Vast, Lambda…) | ✅ | Un solo comando/pegar celda; coste según proveedor |
| fal.ai API | ✅ (sin GPU propia) | Pago opt-in con clave propia; no ejecutado |
| HF ZeroGPU | ❌ | Solo Gradio `@spaces.GPU`, sin shell linux: no corre la celda |
| Paperspace M4000 8 GB | ❌ práctico | 5 GB de disco < 25,6 GB de pesos |
| CPU (cualquiera) | ❌ para H3 real | Sí para todo lo demás (paso 1, 2, 4, 5 y demo) |

## 4. Qué hacemos mientras tanto (todo CPU, $0)
- Vigilar el kernel v3 y, si cae en ERROR, leer `data/kaggle_real/log.txt` (el workflow ya lo commitea) y corregir la celda.
- Pulir prompts/diálogos/planos y el storyboard (demo) — mejora directa del contrato.
- Sincronizar conectores con el estado actual (Sheets «Mediciones», Notion, Linear HOL-2).
- Mantener la suite verde (76/76 + 12/12) y la documentación al día (este reporte).
- Preparar el aterrizaje de la calibración: al llegar el JSONL, `receive_telemetry.py` la aplica sola vía `calibracion.yml`.

## 5. Límites honestos (verificados, no opinados)
- Sin una GPU que complete una sesión, **no existe** inferencia MiniMax-H3 real ni calibración: el sistema lo reporta como pendiente, nunca como hecho.
- La salida del sandbox está allowlisteada (solo GitHub/npm/PyPI): Kaggle/HF se alcanzan vía relevo Actions, MCP o PC del usuario.
- Cancelar sesiones Kaggle por API sigue sin soporte público por slug (issues #1169/#1172); la UI sí lo permite.
- Los repos HF de moda (FITQ, Comfy-Org INT8/FP8, LightVAE) son ecosistema ComfyUI/WanGP para GPU Ampere+: en una T4 no superan a nuestro Q2_K en sd.cpp (veredicto detallado en `docs/CEREBRO_COGNITIVO.md`).

*Generado por el Cerebro Workaround · «evidencia medida > opinión».*
