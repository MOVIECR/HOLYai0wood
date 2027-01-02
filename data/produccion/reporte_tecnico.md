# Reporte técnico de la Orquesta — 2027-01-02 10:20:51 UTC

## Foto en vivo
- **Meta-QA score:** 92/100 (ok=true, hallazgos=1)
- **Tendencia top:** minimax_h3 (P=0.948)
- **Iteraciones registradas:** 32
- **Modelo candidato #1:** Hearmeman/minimax-h3-loras (score 0.953) · Plataformas externas listas: ninguna (sin keys)
- **Guion vigente:** idea_2027-01-02 — PURA VIDA, MALDITA MUERTE — LA INTERAMERICANA ENTRE NIEBLA
- **Cola Kaggle:** 14 planos
- **Meta-QA canary/CUSUM:** canary ejecutado=false ok=null (residuo undefined→undefined) · CUSUM alerta=false (S=0, snapshot_qc_actual) · bloqueo_entregas=false
- **Thompson Sampling:** siguiente brazo = pasos_35 (muestra 0.9696)
- **Blackboard (SQLite WAL):** tareas {"DRAFTED":5} · modelos probados por hash=0 · circuitos abiertos=ninguno
- **Pre-Flight scene_spec:** ok=true (5 escenas, errores 0)

### Veredictos QC por video
- `data/modal_real/shot_01.mp4` — ruido 4.06 · sim 84.23 · parpadeo 0.0135 · color 0.327 → **no_respeta_keyframe, color_deriva**
- `data/modal_real/shot_02.mp4` — ruido 6.8 · sim s/d · parpadeo 0.0335 · color s/d → **LIMPIO**
- `data/modal_real/shot_03.mp4` — ruido 4.25 · sim s/d · parpadeo 0.0072 · color s/d → **LIMPIO**
- `data/modal_real/shot_04.mp4` — ruido 4.77 · sim s/d · parpadeo 0.0174 · color s/d → **LIMPIO**
- `data/modal_real/shot_05.mp4` — ruido 8.77 · sim s/d · parpadeo 0.0618 · color s/d → **LIMPIO**
- `data/modal_real/shot_06.mp4` — ruido 7.05 · sim s/d · parpadeo 0.0745 · color s/d → **LIMPIO**
- `data/modal_real/shot_07.mp4` — ruido 6.96 · sim s/d · parpadeo 0.0141 · color s/d → **LIMPIO**
- `data/modal_real/shot_08.mp4` — ruido 6.13 · sim s/d · parpadeo 0.0072 · color s/d → **LIMPIO**
- `data/modal_real/shot_09.mp4` — ruido 6.1 · sim s/d · parpadeo 0.014 · color s/d → **LIMPIO**
- `data/modal_real/shot_10.mp4` — ruido 6.88 · sim s/d · parpadeo 0.0516 · color s/d → **LIMPIO**
- `data/modal_real/shot_11.mp4` — ruido 5.44 · sim s/d · parpadeo 0.1244 · color s/d → **LIMPIO**
- `data/modal_real/shot_12.mp4` — ruido 6.59 · sim s/d · parpadeo 0.0097 · color s/d → **LIMPIO**
- `data/demo/modal_kf01_anim.mp4` — ruido 4.42 · sim 21.69 · parpadeo 0.0555 · color 0.0351 → **no_respeta_keyframe, ruido_alto**
- `data/demo/ab2_kf15_fase2.mp4` — ruido 2.12 · sim 5.6 · parpadeo 0.0033 · color 0.0021 → **LIMPIO**
- `data/demo/ab_kf15_mejorado.mp4` — ruido 3.6 · sim 13.07 · parpadeo 0.0221 · color 0.0399 → **ruido_alto**
- `data/demo/master_kf11_dona_maria.mp4` — ruido 4.1 · sim 10.55 · parpadeo 0.0158 · color 0.0013 → **LIMPIO**

## Especificación por cerebro
| Cerebro | Archivo | Qué hace (algoritmos) | Entrada → Salida |
|---|---|---|---|
| 🎬 Director + memoria | `director.js + director_iterar.mjs` | Biblia de consistencia (rostros canónicos kf15/kf11/kf09, dos pisos anti-filtro). Thompson Sampling Beta(α,β) por palanca (img_cfg, Q8, sin tiling, pasos, flow_shift, 864p, prompt corto): limpio α++, fallo β++; elige el brazo ganador por muestra sin dejar de explorar. Historial iteraciones.json (tope 300). | qc_video.json → sugerencias.json + thompson_brazos.json |
| 🔍 QA de video v3 | `qc_video.py` | Por MP4: residuo de ruido (frame − gaussiano), saturación, movimiento, similitud vs keyframe, deriva de color χ² (histograma 4×4×4), parpadeo y FLUJO ÓPTICO (Farnebäck OpenCV si está; proxy block-matching SAD en CPU si no) sobre frames consecutivos → morphing_temporal. Identidad facial InsightFace buffalo_l (coseno ≥0.65) cuando el modelo está disponible, guarded. Umbrales calibrados con AB2 limpio. | MP4s → qc_video.json |
| 🧠 Meta-QA (QA del QA) | `meta_qa.py` | Cobertura, regresión (AB2 limpio, kf02 marcado), consistencia interna + CANARY (inyecta ruido σ=18 al AB2 y exige que el QA lo detecte; si aprueba, score=0 y bloqueo de entregas) + CUSUM sobre la serie de ruido medio por tick (alerta de recalibración). Score 0–100. | qc_video.json → meta_qa.json (+ blackboard.db) |
| 🧠 Cerebro Gemini | `cerebro_gemini.mjs` | LLM externo (gemini-flash-latest, validado contra models.list). Recibe resumen del QC + sugerencias + cola; devuelve diagnóstico JSON. Guarded con circuit breaker: sin key/error cuenta fallo; tras 3 ticks el circuito abre 30 min y el Director sigue con heurísticos locales. | qc + cola → cerebro_gemini.json |
| 🔎 Investigador | `investigar.mjs` | Cada tick escanea GitHub (repos/issues de MiniMax H3, releases leejet/stable-diffusion.cpp) y Hugging Face (modelos, por última modificación). Sin red degrada a ok=false sin romper el bot. | APIs públicas → investigacion.json |
| 📈 Científico de Datos | `tendencias.py` | Señales HN/GitHub/HF → z-score + P=logística(1.6z). Historial persistente por tick + PELT (ruptures, guarded; fallback de ventanas) para separar picos de un día de cambios estructurales. | APIs → tendencias.json + tendencias_historial.json |
| ✍️ Guionista en jefe | `guionista.mjs` | Motor de beats (Romero) con RNG mulberry32 sembrado por fecha (determinista anti-duplicado). Anclas de realidad CR + humor oscuro + enseñanza tejida; pack SEO (título, descripción, keywords, hashtags) para Google. | tendencias → guiones_ideas.json + guion_hoy.md |
| 🎥/🔊 Orquesta Foto+Audio | `cerebro_cine.mjs` | Rulebook por escena: encuadre, lente mm, apertura, temp_k (Kelvin explícito por escena), movimiento de cámara; voces, ambientes por capas y DSP EBU R128 en dos pasadas (loudnorm=I=-16:TP=-1.0:LRA=11) + sidechain ducking −6 dB del ambiente bajo el diálogo. | guion → especificaciones por plano |
| ✏️ Bocetista + contrato | `bocetista.mjs + validar_scene_spec.py` | Storyboard SVG + prompts EN/negativos + scene_spec.json firmado por plano (foto K, paleta, prompt, audio/DSP) con hash SHA-256 por escena y del contrato. El validador rechaza en CPU (ms) si la paleta no casa con los Kelvin, ANTES de encender GPU. | guion → bocetos_hoy.svg + prompts_imagen.json + scene_spec.json → scene_spec_validacion.json |
| 🔬 Probador de modelos | `probar_modelos.mjs` | Descubre/puntúa en HF (recencia exp-decay 90d + log descargas + relevancia); si el #1 trae .gguf FL2VA calcula SHA-256(URL+archivo): si ya está en tested_models.json aborta sin gastar GPU; si no, escribe guion_auto con la receta ganadora. El bot despacha Modal solo con token (marca anti-duplicado). | HF/GitHub → modelos_candidatos.json + tested_models.json (+ guion_auto_*.json) |
| 🗂️ Blackboard + FSM + Bot | `blackboard.py + bot_produccion.py + bot-produccion.yml` | Pizarra SQLite WAL como fuente única de verdad (tareas PENDING→DRAFTED→RENDERING→QA_VERIFY→APPROVED/REJECTED, health con circuit breakers, brazos Thompson, historial QC). Escritura JSON atómica (tmp+fsync+replace). Bot cada 5 min: todos los pasos guarded y commiteando estado como memoria entre ticks. | todo → blackboard.db + espejos JSON en el repo |
| 📡 Telegram | `telegram.js + telegram_brain.mjs + poller Studio` | Comandos /estado /qc /siguiente /refresh /publicar /despachar_kaggle /ayuda. Solo chat autorizado. Long-polling en Studio + barrido --once en el bot. | Telegram ↔ gh/workflows |

## Blueprint (open-source, zero-cost)
- **Pizarra SQLite WAL** (`blackboard.py`): fuente única de verdad, lectores concurrentes sin servidor; JSON atómico tmp+fsync+replace en Director/Bocetista/Probador/Reporte.
- **FSM + circuit breakers** (`bot_produccion.py`): PENDING→DRAFTED→RENDERING→QA_VERIFY→APPROVED/REJECTED; 3 fallos de un cerebro abren su circuito 30 min y el resto sigue.
- **Pre-flight $0**: scene_spec inválido (paleta/Kelvin, prompt, negativo) se rechaza en CPU antes de Modal/Kaggle.
- **Idempotencia SHA-256**: `tested_models.json` bloquea re-probar el mismo URL+.gguf.
- **Canary + CUSUM**: el QA se auto-audita con ruido inyectado y vigila deriva temporal del ruido medio.

## Cadencia y resiliencia
- Bot cada 5 minutos (GitHub cron; en rama no-default el pulso va por push/dispatch hasta el merge a main).
- Cada paso con continue-on-error y salida 0 ante falta de red/claves: ningún cerebro puede tumbar a los demás.
- Sin token Modal: el Probador registra planes y guiones_auto; sin token Telegram: los comandos quedan implementados y dormidos. El sistema sigue creando guiones, tendencias, bocetos y reportes igual.
