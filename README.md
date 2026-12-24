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
