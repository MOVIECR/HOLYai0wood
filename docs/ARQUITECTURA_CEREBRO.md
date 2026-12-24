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

**Regla de oro de memoria:** `pico_VRAM ≈ 0.32·pesos + KV/activaciones + VAE + 10%`, `pico_RAM ≈ 0.72·pesos + KV + VAE + 1.2 GB + 10%`. `estimateFootprint()` en `src/profiles.js` audita estos dos valores antes de aceptar cualquier bloque; si exceden el presupuesto, `estado_sistema = alerta_memoria`.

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

`python/pipeline.py` implementa el mismo contrato con `asyncio`, `subprocess`, `pydantic` y `httpx`: validación estricta de `guion_produccion.json`, llamada a Groq con reintento 429, auditoría de huella antes de cada plano, ejecución de `sd-server`/ComfyUI por `subprocess`, purga de caché y temporales, y emisión de métricas por iteración (VRAM/RAM pico MB, ms/frame).

```bash
python -m pip install pydantic httpx
GROQ_API_KEY=gsk_... python python/pipeline.py --brief brief.json --out guion_produccion.json --render
```

El estado del Cerebro persiste en `data/brain.json` entre reinicios.
