# Arquitectura del Cerebro · HOLYai0wood

Adaptación del documento **Arquitectura de Orquesta Multiagente Cognitiva (Grok + Gravity Engine)** a la producción cinematográfica con `stable-diffusion.cpp` / MiniMax-H3, bajo restricción estricta de **costo $0** y sin dependencias externas.

## 1. Análisis del stack propuesto

| Elemento del brief | Veredicto técnico |
| --- | --- |
| MiniMax-H3 para video + audio estéreo y diálogos en español | Correcto: jointly genera video y audio, 24 fps fijos, retícula `17k+5`, tamaños múltiplos de 32, hasta ~15 s de coherencia. `sd-server` expone FL2VA (`vid_gen` con `init_image`/`end_image`) y Ref2VA (`ref_images` + `<Picture 1>`). |
| Kaggle T4 ×2 + ComfyUI-MultiGPU + `unsloth Q4_K_M` + Turbo 8 pasos + SageAttention 2 | Técnicamente coherente para **Turing** (sin FP8/INT8): Q4_K conserva calidad y 30 GB VRAM combinados evitan OOM. **Bloqueo de política:** Kaggle prohíbe NSFW en Notebooks/Datasets/Modelos ([Community Guidelines](https://www.kaggle.com/community-guidelines), [AUP](https://www.kaggle.com/aup)); solo usable para pruebas SFW. |
| `IHaBiS/MiniMax-H3-FITQ` (~11 GB) / `unsloth Q2_K..Q4_K` / `Abiray` podado (~8.9 GB) | Válidos para 4–12 GB con `--offload-to-cpu --max-vram 6 --fast-disk`. En `sd.cpp`, los pesos se transmiten por segmentos; `--max-vram 3` en LLaDA-Image da salida idéntica a ~2.5× tiempo. |
| `lightx2v` Turbo 4/8 pasos + SageAttention 2 | Aceleradores correctos; en `sd.cpp` los LoRA van en el campo estructurado `lora[]` (no en tags `<lora:...>` del prompt). |
| Audio VAE fp32 (577 MB) | Necesario para audio/diálogo; se puede omitir para video silencioso. |
|ubicación del proyecto (Costa Rica) + licencia | Revisar licencia de [MiniMax-H3](https://huggingface.co/MiniMaxAI/MiniMax-H3): tiene cláusulas territoriales (US/UE/UK/Corea requieren licencia) y condiciones de uso. Para contenido adulto, produce en **cómputo propio** y verifica licencia + ley local. |

> Este repositorio implementa la infraestructura neutral de generación y orquestación. No redacta guiones ni prompts sexualmente explícitos; el usuario aporta el guion y es responsable de cumplir licencias, políticas de plataforma y normativa aplicable.

## 2. Mapeo de las 4 fases del PDF al código

| Fase del documento | Concepto original | Implementación en HOLYai0wood |
| --- | --- | --- |
| Fase 1 | DAG (LangGraph) + MoA + Thompson Sampling + consenso bayesiano + HNSW | `src/brain.js`: `planFilm()` (DAG de planos), `selectSquad()` y `debate()` con `Beta(α,β)`, `DualMemory.retrieve()` (coseno + decaimiento por recencia) |
| Fase 2 | Cerebro horario $0: Ingestor / Científico / Estratega / Guardián + MILP + Markov + genética | `src/brain.js`: `consumeEvent()`, `hourlyTick()`, `QuotaSolver.allocate()` (0-1 knapsack bajo `costUsd=0`), `MarkovFatigueGuard`, `PageHinkley`, `GeneticEvolver` |
| Fase 3 | Corteza Sensorial / Hipocampo Dual / Prefrontal / Metacognición, doble velocidad | Reflejo: `SemanticRouter` (<1 ms, sin LLM) + `consumeEvent`; consolidación: `hourlyTick()` con memoria episódica y grafo de entidades (`DualMemory.facts`) |
| Fase 4 | Gravity Engine: eventos atraen agentes bajo leyes físicas de presupuesto | `EVENT_ROUTER` asigna `action` a cada evento (`reinforce_positive`, `quota_backoff`, `evolve_prompts`…), `isSafeToRender()` aplica la guarda, y el presupuesto `$0` es inmutable en `QuotaSolver` |

### Funciones objetivo (adaptadas)

- **Utilidad de especialista:** `U_i = Beta(α_i, β_i) − λ·C_i`, con `C_i` el peso de costo/latencia; `α, β` se actualizan por RLAIF (`feedback()` / `reinforce()`).
- **Asignación de cuota $0:** maximiza `Σ (valor_plano / (minutos_estimados + 0.5))` sujeta a `Σ minutos ≤ maxMinutes`, `Σ planos ≤ maxShots`, `costo = 0`, y al escudo de Markov `P(quemado) < 0.15`.
- **Consenso bayesiano:** pondera las salidas del escuadrón por `α/(α+β)` y calcula `reward` medio que alimenta el detector Page-Hinkley; si hay drift, `GeneticEvolver` cruza y muta los prompts de menor reward.

## 3. Flujo de extremo a extremo

```
Brief + planos (usuario)
  → SemanticRouter → DAG planFilm()
  → MoA debate (Director / Cinematógrafo / Auditor_Continuidad / Sonido / Políticas)
  → consenso Beta(α,β) + grafo de entidades (continuidad)
  → QuotaSolver (coste $0, Kaggle 30h o GPU local)
  → FilmStudio.render() → /api/jobs → sd-server (sdcpp) o concept preview
  → feedback humano (RLAIF) → reinforce(α,β) → hourlyTick() → manifest.json + assemble.sh
```

### Endpoints nuevos

| Método | Ruta | Función |
| --- | --- | --- |
| `GET` | `/api/brain` | Estado de agentes, memoria, drift, presupuesto y últimos eventos |
| `POST` | `/api/brain/event` | Evento de gravedad → enrutamiento y acción |
| `POST` | `/api/brain/tick` | Consolidación horaria (deriva + evolución + reasignación) |
| `POST` | `/api/brain/feedback` | RLAIF: `reward` 0..1 actualiza Beta(α,β) |
| `GET` / `POST` | `/api/films` | Listar / planificar película |
| `POST` | `/api/films/:id/render` | Renderizar planos en cola y exportar `manifest.json` + `assemble.sh` |
| `GET` | `/api/profiles` | Perfiles de despliegue $0 y notas de política/licencia |

## 4. Conectar un LLM real (opcional, §4.4 del PDF)

Los especialistas son funciones deterministas locales para cumplir $0 sin API keys. Para sustituirlas por Groq (Llama 3.3) u OpenVINO local, inyecta `llmFn` al construir `CognitiveBrain`:

```js
const brain = new CognitiveBrain({
  dataFile: './data/brain.json',
  llmFn: async (agent, shot, ctx) => {
    const text = await myLocalLlm(`${agent.role}\nPlano: ${shot.prompt}\nMemoria: ...`);
    return { prompt: text, reward: 0.8, notes: 'generado por LLM local' };
  },
});
```

El estado (`α`, `β`, episodios, entidades, eventos, drift) persiste en `data/brain.json` entre reinicios.
