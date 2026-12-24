# Arquitectura del Cerebro · HOLYai0wood

Ingeniería de producción cinematográfica 100% open source y **$0** con `stable-diffusion.cpp` / MiniMax-H3: capa de guion vía Groq (o guionista local), contrato JSON validado, auditoría de viabilidad de memoria antes de cada bloque, Cerebro multiagente cognitivo y render por etapas desacopladas.

## 1. Auditoría técnica del stack

| Elemento | Análisis de viabilidad |
| --- | --- |
| MiniMax-H3 (video + audio estéreo, diálogos en español) | Genera conjuntamente video y audio, 24 fps fijos, retícula `17k+5`, tamaños múltiplos de 32, hasta ~15 s de coherencia. `sd-server` expone FL2VA (`vid_gen` con `init_image`/`end_image`) y Ref2VA (`ref_images` + `<Picture 1>`). |
| Kaggle T4 ×2 + ComfyUI-MultiGPU + `unsloth Q4_K_M` + Turbo 8 pasos + SageAttention 2 | Turing sin FP8/INT8: `Q4_K_M` (10.60 GB) / `Q4_K_S` (9.5 GB) conservan fidelidad; 30 GB VRAM combinados y 29 GB RAM evitan OOM. |
| `IHaBiS/MiniMax-H3-FITQ` (~11 GB) / `unsloth Q2_K..Q4_K` / `Abiray` podado (~8.9 GB) | Válidos para 4–12 GB con `--backend te=cpu --offload-to-cpu --max-vram 4 --fast-disk`. En `sd.cpp` los pesos se transmiten por segmentos; `--max-vram 3` en LLaDA-Image produce salida equivalente a ~2.5× tiempo. |
| `lightx2v` Turbo 4/8 pasos + SageAttention 2 + `ComfyUI-Spectrum-MiniMax-H3` | Aceleradores: 20→8 pasos, +30–40% atención, +25–30% reciclaje de pasos. En `sd.cpp` los LoRA van en el campo `lora[]` (no en tags `<lora:...>` del prompt). |
| `DeepBeepMeep/MiniMax-H3` + LightVAE Lite | Obligatorio en baja RAM: VAE 600 → 260 MB; evita picos latentes durante la decodificación. |
| `--lowvram --disable-pinned-memory` + purga por plano | Documentado por `reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM` y `ByronLeeeee/ComfyUI-MiniMax-H3-Optimization-Suite`; se aplica tras cada plano. |
| Audio VAE fp32 (577 MB) | Necesario para audio/diálogo; opcional para video silencioso. |

**Regla de oro de memoria (con offload `te=cpu`):** si `teShare` es la fracción de pesos del text encoder descargada a CPU,
`pico_VRAM ≈ 0.32·(pesos − pesos·teShare) + KV + VAE + 10%`, `pico_RAM ≈ 0.72·pesos + KV + VAE + 1.2 GB + 10%`, `ms/frame ≈ base·(pasos/8)·(0.92 si LightVAE)·(1 + 0.35·teShare)`.
Además se verifica compatibilidad de generación de GPU (`turing < ampere < ada`): T4 no ejecuta INT8/FP8 de `LTX-2.5:distilled-int8`. `estimateFootprint()` en `src/profiles.js` y `estimate_footprint()` en `python/pipeline.py` aplican la misma fórmula antes de aceptar cada bloque; si memoria o cómputo fallan, `estado_sistema = alerta_memoria` y `autoSelectModel()` elige el checkpoint viable más rápido.

| Perfil | Presupuesto VRAM / RAM | Modelo por defecto | VRAM / RAM pico | ms/frame | Estado |
| --- | --- | --- | --- | --- | --- |
| `kaggle_t4` | 15 000 / 29 000 MB | `Q4_K_M` | 5 674 / 11 790 MB | 294 | `optimo` |
| `local_low_vram` | 4 096 / 16 000 MB | `FITQ-compact` (`te=cpu`, 5 376 MB en CPU) | 3 263 / 11 404 MB | 408 | `optimo` |
| `hf_zerogpu` | 40 000 / 80 000 MB | `Q4_K_S` | 5 071 / 10 571 MB | 276 | `optimo` |
| `local_high_vram` | 24 000 / 16 000 MB | `Q4_K_M` | 6 037 / 12 153 MB | 320 | `optimo` |

Modelos sin checkpoint verificable (`Pika H3 Flex`, `LTX-2.3 / LTX-2 distilled`, `MAGI-2-preview 114B`) permanecen en `UNCERIFIED_CANDIDATES` con `weightsMb: null`: no se auditan ni se seleccionan hasta recibir URL y tamaño de pesos. `MAGI-2-preview` exige 8 GPUs de servidor y queda descartado para 16 GB RAM / T4 16 GB VRAM por aritmética de memoria.

**Kaggle $0:** `KAGGLE_API_TOKEN` se lee del entorno o de `~/.kaggle/access_token` (chmod 600) mediante `scripts/kaggle-env.sh`; nunca se escribe en el repositorio.

## 2. Contrato unificado `guion_produccion.json`

Toda la tubería (Groq → Cerebro → render → telemetría) lee y escribe este único esquema, validado en `src/contract.js`:

```json
{
  "proyecto_id": "string",
  "telemetria_cerebro": {
    "estado_sistema": "optimo|alerta_memoria|actualizando_repos",
    "herramientas_descubiertas": ["repo"],
    "presupuesto_usado_usd": 0.0
  },
  "configuracion_hardware": {
    "perfil": "kaggle_t4|local_low_vram|hf_zerogpu|local_high_vram",
    "modelo_seleccionado": "unsloth/MiniMax-H3-GGUF:Q4_K",
    "pasos_inferencia": 8,
    "usar_light_vae": true
  },
  "escenas": [
    {
      "plano_id": 1,
      "duracion_segundos": 10,
      "prompt_visual": "...",
      "dialogo_audio": { "idioma": "es", "texto": "...", "tono": "tenso|susurro|urgente|ambiente" },
      "estado_markov": { "iluminacion": "nocturna_fria", "continuidad_sujeto": "hash_o_descripcion_fija" }
    }
  ]
}
```

La auditoría devuelve `valid`, `errors`, `warnings`, `metrics` (`vramPeakMb`, `ramPeakMb`, `msPerFrame`, `vramBudgetMb`, `ramBudgetMb`, `frameGrid24fps`, `totalFrames`, `estimatedRenderMinutes`, `presupuesto_usado_usd`). Los planos de 15–20 s se limitan a 15 s recomendados y la retícula de frames se alinea a `17k+5` @ 24 fps.

## 3. Mapeo de las 4 fases del documento a código

| Fase | Concepto | Implementación |
| --- | --- | --- |
| Fase 1 | DAG + MoA + Thompson Sampling + consenso bayesiano | `buildGroqMessages()` / `GroqScreenwriter` con roles `Guionista`, `Director de Arte`, `Diseñador Sonoro`, `Auditor Técnico`; `src/brain.js`: `planFilm()`, `selectSquad()` (`Beta(α,β)`), `debate()`, `DualMemory.retrieve()` |
| Fase 2 | Cerebro horario $0: Ingestor / Científico / Estratega / Guardián + MILP + Markov + genética | `src/brain.js`: `consumeEvent()`, `hourlyTick()`, `QuotaSolver.allocate()` (0-1 knapsack bajo `costUsd=0`), `MarkovFatigueGuard`, `PageHinkley`, `GeneticEvolver`; `src/groq.js` balancea cuotas Groq con reintento exponencial ante 429 y fallback local |
| Fase 3 | Corteza Sensorial / Hipocampo Dual / Prefrontal / Metacognición | Reflejo: `SemanticRouter` + `estimateFootprint`; consolidación: `hourlyTick()` con memoria episódica y grafo de entidades; `ResearchWindow` inspecciona GitHub/HF y alimenta `telemetria_cerebro` |
| Fase 4 | Gravity Engine: presupuesto y gravedad de eventos | `EVENT_ROUTER`, `isSafeToRender()`, `FilmStudio.render()`, purga de caché VRAM/RAM/temporales tras cada plano |

### Funciones objetivo

- **Utilidad de especialista:** `U_i = Beta(α_i, β_i) − λ·C_i`, actualizada por RLAIF (`feedback()` / `reinforce()`).
- **Asignación de cuota $0:** maximiza `Σ (valor_plano / (minutos_estimados + 0.5))` sujeta a `Σ minutos ≤ maxMinutes`, `Σ planos ≤ maxShots`, `costo = 0`, y `P(quemado) < 0.15`.
- **Consenso bayesiano:** pondera las salidas del escuadrón por `α/(α+β)`; el detector Page-Hinkley dispara `GeneticEvolver` si hay drift.

## 4. Flujo de extremo a extremo

```
Brief del usuario (UI)
  → Groq (o guionista local $0) → guion_produccion.json
  → validateContract() + estimateFootprint() [VRAM/RAM/ms-frame]
  → POST /api/films/from-contract → SemanticRouter → DAG planFilm()
  → MoA debate (Guionista / Director de Arte / Diseñador Sonoro / Auditor Técnico)
  → Thompson Beta(α,β) + consenso + DualMemory + MarkovFatigueGuard
  → QuotaSolver ($0) → FilmStudio.render() → /api/jobs → sd-server (sdcpp) o preview
  → purga caché/temp por plano → feedback RLAIF → manifest.json + assemble.sh
```

### Endpoints

| Método | Ruta | Función |
| --- | --- | --- |
| `GET` | `/api/contract/template` | Plantilla del contrato, modelos Groq y perfiles |
| `POST` | `/api/contract/validate` | Validación de esquema + auditoría de memoria y rendimiento |
| `POST` | `/api/guion` | Genera `guion_produccion.json` con Groq (fallback local ante 429 / sin clave) |
| `GET` / `POST` | `/api/research` | Ventana de investigación GitHub/HF con métricas de ahorro |
| `POST` | `/api/films/from-contract` | Entrega el contrato validado al Cerebro y encola planos (`render: true`) |
| `GET` | `/api/brain` | Estado de agentes, memoria, drift, telemetría, presupuesto e investigación |
| `POST` | `/api/brain/event` | Evento de gravedad → enrutamiento y acción |
| `POST` | `/api/brain/tick` | Consolidación horaria (deriva + evolución + reasignación) |
| `POST` | `/api/brain/feedback` | RLAIF: `reward` 0..1 actualiza `Beta(α,β)` |
| `GET` / `POST` | `/api/films` | Listar / planificar película |
| `POST` | `/api/films/:id/render` | Renderizar planos y exportar `manifest.json` + `assemble.sh` |
| `GET` | `/api/profiles` | Catálogo de perfiles, modelos, aceleradores y semillas de investigación |

## 5. Capa de producción Python (equivalente operativo)

`python/pipeline.py` implementa el mismo contrato con `asyncio`, `subprocess`, `pydantic` y `httpx`: validación estricta de `guion_produccion.json`, llamada a Groq con reintento 429, auditoría de huella antes de cada plano, tres adaptadores de ejecución (`--engine-cmd` por `subprocess`, `--engine-url` nativo `/sdcpp/v1/{vid_gen,img_gen}` + polling `/jobs`, `--comfy-url` + `--comfy-workflow` vía `/prompt` + `/history`), purga de caché y temporales tras cada plano, y telemetría por iteración `estimado` vs `medido`:

- **P1 · Medición real:** `VramSampler` muorea `nvidia-smi --query-gpu=memory.used -lms 100` durante el plano; `child_max_rss_mb()` lee `getrusage(RUSAGE_CHILDREN)`; `ms_per_frame` medido = `elapsed_ms / frames`. En Node, `FilmStudio` muorea `nvidia-smi` y escribe `data/films/<id>/telemetria.jsonl` con `estimado`, `medido` y `delta`.
- **P2 · Purga:** `data/tmp/<shotId>_*` se crea por plano y se elimina al finalizar; en Python `purge_after_shot()` limpia el directorio temporal del plano.

```bash
python -m pip install pydantic httpx
# Motor local por comando (con muestreo nvidia-smi / RSS)
python python/pipeline.py --brief brief.json --out guion_produccion.json --render \
  --engine-cmd "/ruta/sd-cli -m <gguf> --prompt {PROMPT} --n_frames {FRAMES} --steps {STEPS} -o {OUT}"
# O vía sd-server / proxy del estudio
python python/pipeline.py --brief brief.json --render --engine-url http://127.0.0.1:3000
# O vía ComfyUI con workflow parametrizado
python python/pipeline.py --brief brief.json --render --comfy-url http://127.0.0.1:8188 --comfy-workflow workflow.json
```

Salida: `guion_produccion.telemetria.jsonl` (y `data/films/<id>/telemetria.jsonl` en Node) con `estimado`, `medido`, `delta`, `elapsed_ms`, `presupuesto_usado_usd: 0.0` y `cache_purged`.

### P3 · Investigación autónoma persistente
`ResearchWindow` (`src/research.js`) combina las 12 semillas verificadas con búsquedas en GitHub (`minimax-h3 in:name,description`), transporte dual `fetch` → `curl` del sistema, caché atómica en `data/research.json`, detección de `changes{nuevos,eliminados}` y evaluación de ahorro VRAM / aceleración antes de integrar. Alimenta `telemetria_cerebro.herramientas_descubiertas` y `estado_sistema: actualizando_repos` cuando hay hallazgos nuevos.

### P4 · UI en vivo y exportación
`GET /api/models/audit?perfil=...` filtra modelos por viabilidad y los muestra con VRAM pico y ms/frame en el selector; `GET /api/films/:id/events` emite SSE `event: film` cada 400 ms durante el render; `GET /api/films/:id/export` y `/api/films/:id/download?file=...` exponen `manifest.json`, `assemble.sh`, `concat.txt` y `telemetria.jsonl`. La pestaña `Guion` muestra progreso en vivo, estimado vs medido y enlaces de descarga; la pestaña `Cerebro` muestra telemetría por plano y exportaciones.

### P5 · Calibración con medición real
`python/calibrate.py --inputs data/films ... --out data/calibracion.json` calcula medianas de `medido/estimado` (`vram_scale`, `ms_scale`) y deltas medios, expuestos en `GET /api/calibracion`. Sin mediciones reales devuelve `{calibrado:false, muestras:0, formula:"estimacion por catalogo"}`.

### Endpoints añadidos
`GET /api/models/audit`, `GET /api/films/:id/events`, `GET /api/films/:id/export`, `GET /api/films/:id/download`, `GET /api/calibracion`.

Pruebas: `npm test` (37) y `PYTHONPATH=... python3 python/test_pipeline.py` (6).

El estado del Cerebro persiste en `data/brain.json` entre reinicios.
