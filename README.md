# HOLYai0wood

An AI cinema studio front end for [**leejet/stable-diffusion.cpp**](https://github.com/leejet/stable-diffusion.cpp).

HOLYai0wood gives you a director's console for still frames and motion clips: prompt & negative prompt, shot presets, aspect ratios, sampler/scheduler controls, seed and batch management, img2img input, live sampling previews, and a persistent reel of generated takes. It talks to `sd-server`'s native **`sdcpp` API** (with `/sdapi/v1/*` fallback), and ships with an offline **concept preview mode** so the studio is usable before any model weights are downloaded.

```
Browser (HOLYai0wood UI)  ──►  Node proxy (src/server.js)  ──►  sd-server (stable-diffusion.cpp)
                                    │  SSE job events, reel persistence
                                    └─►  data/gallery/
```

## Quick start

```bash
npm start          # → http://localhost:3000
npm test           # smoke + integration tests (no engine required)
```

With no `sd-server` running, the studio shows a clear **Concept preview** badge and generates deterministic, seeded concept frames locally. This is intentional preview art — not diffusion output — so you can explore the whole workflow immediately.

## Enable real diffusion inference

### 1. Fetch and build stable-diffusion.cpp

Requires `git`, `cmake`, and a C++ compiler. The upstream checkout lives in `vendor/` (git-ignored) so this repo stays lightweight.

```bash
bash scripts/setup.sh                 # CPU build
SD_BACKEND=cuda bash scripts/setup.sh # NVIDIA (requires CUDA Toolkit)
SD_BACKEND=vulkan bash scripts/setup.sh
SD_BACKEND=metal bash scripts/setup.sh
```

Supported `SD_BACKEND` values: `cpu` (default), `cuda`, `vulkan`, `metal`, `hipblas`, `opencl`, `sycl`, `musa`. Extra CMake options can be passed via `CMAKE_ARGS`.

### 2. Add model weights

Place weights in `./models/` following stable-diffusion.cpp's category folders, e.g.:

```
models/
  checkpoints/        # SD 1.5 / SDXL / SD3.5 single-file checkpoints
  diffusion_models/   # Flux, Wan, Qwen-Image, Z-Image, MiniMax-H3, ...
  text_encoders/
  tokenizers/
  vae/
  loras/
  upscalers/
```

See the [upstream model guides](https://github.com/leejet/stable-diffusion.cpp/tree/master/docs/models) for the exact component combinations each family needs. The studio scans these folders and lists them under **Scene Setup → Model / recipe** (selection is passed to the engine where supported; startup model selection is configured on `sd-server` itself).

### 3. Start both processes

```bash
npm run engine        # starts sd-server on 127.0.0.1:8368 with --model-dir ./models
npm start             # starts the HOLYai0wood studio on 0.0.0.0:3000
```

If you built into a custom directory or have an existing `sd-server`, point the studio to it:

```bash
SD_SERVER_URL=http://127.0.0.1:8368 npm start
```

You can also override the engine URL and API key per browser session via **Engine → Engine Connection** (stored in `localStorage`, sent as `X-SD-Engine-Url` / `X-SD-Api-Key` headers).

## MiniMax-H3 & LLaDA-Image recipes

The studio ships a **Director's recipe** catalog (`GET /api/recipes`, `src/recipes.js`) built from
[stable-diffusion.cpp's recipes and model guides](https://github.com/leejet/stable-diffusion.cpp/tree/master/docs/models),
the [Awesome MiniMax-H3](https://github.com/wildminder/awesome-minimax-H3) index of checkpoints/quants/LoRAs, and
[Tomiigo/minimax-h3-16gb](https://github.com/Tomiigo/minimax-h3-16gb)'s measured VRAM/RAM notes.

Selecting a recipe applies its recommended steps, CFG, sampler, scheduler, dimensions, frame count and sigma schedule, and the server enforces structural constraints before submitting a job:

| Recipe | Endpoint | Defaults | Constraints / features |
| --- | --- | --- | --- |
| `minimax-h3-fl2va` | `/sdcpp/v1/vid_gen` | 1344×768, 56 frames, 24 fps, CFG 1, flow shift 12 | 32-pixel grid, `17k+5` frames, fixed 24 fps, first + end frame (`init_image`, `end_image`) |
| `minimax-h3-ref2va` | `/sdcpp/v1/vid_gen` | 1344×768, 56 frames, 24 fps, CFG 1, flow shift 12 | Omni-reference `ref_images` with `<Picture 1>` tokens; six-section prompt template |
| `minimax-h3-image` | `/sdcpp/v1/img_gen` | 1024×1024, 6 steps, CFG 1, custom sigmas | Reference-image editing via `ref_images`, 2D image VAE |
| `llada-image-turbo` | `/sdcpp/v1/img_gen` | 1024×1024, 4 steps, CFG 1, `llada_image` scheduler | Plain-language editing requires `*-connectors-edit.safetensors` with SigVQ; edit size ÷ 32 |
| `llada-image` | `/sdcpp/v1/img_gen` | 1024×1024, 50 steps, CFG 5, `llada_image` scheduler | Edit at 1024×1024; never mix Base and Turbo components |
| `hyperflow-h3-flash-fl2va` | `/sdcpp/v1/vid_gen` | 1344×768, 124 frames, 6 steps, custom sigmas | Reuses H3 encoders/VAEs with the 6-step HyperFlow schedule |

Click **Model kit & VRAM** in the recipe card for per-slot component checklists, download links, and hardware profiles.

### MiniMax-H3 components

Load a matching set (see [Awesome MiniMax-H3](https://github.com/wildminder/awesome-minimax-H3) for FP8/INT8/GGUF variants and Turbo acceleration LoRAs):

```
models/
  diffusion_models/  minimax_h3_fl2va_pruned_int8_convrot.safetensors  (or ref2va / GGUF)
  text_encoders/     qwen3vl_32b_minimax_h3 (or P-H3-Image 4B + connector / ClipProj)
                     + matching Qwen3-VL vision tower for reference inputs
  vae/               minimax_h3_video_vae_fp16.safetensors
                     minimax_h3_audio_vae_fp32.safetensors   (optional: silent video)
```

For **Ref2VA** reference conditioning, use the [six-section prompt format](https://github.com/Tomiigo/minimax-h3-16gb) (`subject_definitions`, `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`) — the **Use prompt template** button inserts it. Reference images cannot be combined with `init_image`/`end_image`.

### LLaDA-Image instruction editing

Keep Base or Turbo transformer, text encoder and connectors together; only the FLUX.2 VAE, SigVQ encoder and `tokenizer.json` are shared. Editing requires the `*-connectors-edit.safetensors` file (includes SigVQ), a plain instruction prompt such as `change the sign text to 'sd.cpp'`, a reference image in **Reference image(s)**, and dimensions divisible by 32. Turbo uses **4 steps / CFG 1.0**; Base uses **50 steps / CFG 5** and should edit at 1024×1024. See the [LLaDA-Image editing guide](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/llada_image.md#image-editing).

### Low-VRAM engine flags

For 16 GB / 8 GB cards, start `sd-server` with offload and attention chunking (see **Model kit & VRAM** in the UI):

```bash
SD_EXTRA_ARGS="--offload-to-cpu --max-vram 12 --model-args minimax_h3_attn_chunk_budget=0.25" npm run engine
# 8–12 GB: add --fast-disk, use smaller dimensions/frame counts and Turbo LoRAs
```

Notes from [Tomiigo/minimax-h3-16gb](https://github.com/Tomiigo/minimax-h3-16gb): host RAM (≥32 GB) matters as much as VRAM, and fast storage avoids stalls when offloaded weights are streamed each step.

## Cerebro de Orquesta Cognitiva (películas)

La pestaña **Cerebro** implementa la [Arquitectura de Orquesta Multiagente Cognitiva](docs/ARQUITECTURA_CEREBRO.md) adaptada a la producción de películas: enrutamiento semántico de eventos, Mixture of Agents con Thompson Sampling `Beta(α,β)` y consenso bayesiano, memoria dual (episódica + grafo de continuidad), guarda de Markov contra reintentos, detección de drift (Page-Hinkley), evolución genética de prompts y optimizador de cuotas bajo presupuesto **`$0`**. Los planos se renderizan por `/api/jobs` y se exportan como `data/films/<id>/manifest.json` + `assemble.sh` (ffmpeg).

## Guion · Groq → Cerebro → Render

La pestaña **Guion · Groq → Cerebro** toma el brief y produce `guion_produccion.json` bajo el contrato unificado:

- **Groq** (capa gratuita, `GROQ_API_KEY` opcional) redacta el guion con los roles `Guionista`, `Director de Arte`, `Diseñador Sonoro`, `Auditor Técnico`; sin clave o ante 429 degrada al guionista local determinista, siempre a `$0.00`.
- El contrato incluye `telemetria_cerebro`, `configuracion_hardware` y `escenas` (≤15–20 s/plano, retícula H3 `17k+5` @ 24 fps), más auditoría previa de **VRAM/RAM pico y ms/frame** contra el perfil asignado.
- `POST /api/films/from-contract` entrega el plan al Cerebro, que ejecuta consenso bayesiano, Thompson Sampling, memoria dual + guarda de Markov y encola los planos en `/api/jobs` hasta el render.
- `POST /api/research` audita repos de GitHub/HF y reporta ahorro VRAM y aceleración estimados antes de integrarlos.

| Variable | Default | Meaning |
| --- | --- | --- |
| `GROQ_API_KEY` | *(empty)* | Clave gratuita de Groq para redacción de guiones |
| `GROQ_MODEL` | `llama-3.3-70b-versatile` | Modelo Groq (alternativa gratuita: `llama-3.1-8b-instant`) |

### Arranque en un solo comando (hardware real)
```bash
bash scripts/probe-hardware.sh   # imprime GPU, RAM, disco, CMake, CUDA y estado de sd-server
```
Con esa salida y el motor activo, el auditor fija presupuesto y checkpoint, y `python/pipeline.py --contract guion_produccion.json --render --engine-cmd "..."` mide VRAM/RAM pico y ms/frame por plano.

### Notebook Kaggle T4×2 listo para usar
`kaggle/holyai0wood_h3_t4.ipynb` incluye verificación de GPU, clonado de esta rama, contrato `guion_produccion.json`, auditoría de huella, ejecución con muestreo `nvidia-smi` + purga por plano y calibración. Para generarlo con tu contrato real:
```bash
python python/make_kaggle_notebook.py --contract guion_produccion.json \
  --out kaggle/holyai0wood_h3_t4.ipynb --engine-cmd "/ruta/sd-cli -m <gguf> --prompt {PROMPT} --n_frames {FRAMES} --steps {STEPS} -o {OUT}"
```

## Configuration

Copy `.env.example` to `.env` and adjust:

| Variable | Default | Meaning |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Studio listen address |
| `PORT` | `3000` | Studio listen port |
| `SD_SERVER_URL` | `http://127.0.0.1:8368` | `sd-server` base URL |
| `SD_API_KEY` | *(empty)* | Bearer key if `sd-server --api-key` is used |
| `MODEL_DIR` | `./models` | Local weights directory to scan |
| `DATA_DIR` | `./data` | Gallery index & generated files |
| `ALLOWED_ORIGINS` | *(empty)* | Comma-separated extra CORS origins |

`scripts/start-engine.sh` also honours `SD_SERVER_PATH`, `SD_LISTEN_IP`, `SD_LISTEN_PORT`, `SD_API_KEY`, and `SD_EXTRA_ARGS` (e.g. `--offload-to-cpu`).

## Studio proxy API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Engine reachability, mode, local model count |
| `GET` | `/api/capabilities` | `sdcpp` capabilities + `sdapi` discovery |
| `GET` | `/api/models` | Local weight files, checkpoints, LoRAs, samplers, schedulers |
| `POST` | `/api/jobs` | Submit a generation job (`202` + job snapshot) |
| `GET` | `/api/jobs` | Recent jobs |
| `GET` | `/api/jobs/:id` | Job status |
| `GET` | `/api/jobs/:id/events` | Server-sent events: `status`, `progress`, `result` |
| `POST` | `/api/jobs/:id/cancel` | Cancel queued/running job |
| `GET` | `/api/gallery` | Saved takes |
| `DELETE` | `/api/gallery/:id` | Delete a take and its media |
| `GET` | `/api/media/:filename` | Serve a saved frame or clip |

Generation prefers `POST /sdcpp/v1/img_gen` or `/sdcpp/v1/vid_gen` and polls `GET /sdcpp/v1/jobs/:id` for stage/step/preview updates; older servers fall back to `POST /sdapi/v1/txt2img` or `/img2img` with `/sdapi/v1/progress` polling.

## Project layout

```
src/
  server.js   HTTP proxy, SSE streaming, static UI, gallery API
  engine.js   sd-server client (sdcpp native + sdapi fallback, response decoding)
  jobs.js     Job lifecycle, progress stream, offline concept preview
  catalog.js  Local model directory scanner + seeded concept-frame renderer
  store.js    Gallery persistence (data/gallery.json + data/gallery/)
  config.js   Environment / .env configuration
public/       Zero-build vanilla HTML/CSS/JS studio UI
scripts/      setup.sh (fetch & build upstream), start-engine.sh
test/         Node test suite with a mock sd-server
```

## Credits

Inference engine: [leejet/stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) (MIT). HOLYai0wood is an independent front end and is not affiliated with the upstream project.
