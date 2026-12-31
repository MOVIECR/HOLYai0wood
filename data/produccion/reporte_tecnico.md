# Reporte técnico de la Orquesta — 2026-12-31 19:35:53 UTC

## Foto en vivo
- **Meta-QA score:** 100/100 (ok=true, hallazgos=0)
- **Tendencia top:** video_ia_generativo (P=0.886)
- **Iteraciones registradas:** 5
- **Modelo candidato #1:** s/d · Plataformas externas listas: ninguna (sin keys)
- **Guion vigente:** idea_2026-12-31 — PURA VIDA, MALDITA MUERTE — EL MERCADO CENTRAL ENTRE TOLDOS
- **Cola Kaggle:** 14 planos

### Veredictos QC por video
- `data/modal_real/shot_01.mp4` — ruido 5.22 · sim 24.86 · parpadeo 0.0462 · color 0.037 → **no_respeta_keyframe, ruido_alto**
- `data/demo/modal_kf01_anim.mp4` — ruido 4.42 · sim 21.69 · parpadeo 0.0555 · color 0.0351 → **no_respeta_keyframe, ruido_alto**
- `data/demo/ab2_kf15_fase2.mp4` — ruido 2.12 · sim 5.6 · parpadeo 0.0033 · color 0.0021 → **LIMPIO**
- `data/demo/ab_kf15_mejorado.mp4` — ruido 3.6 · sim 13.07 · parpadeo 0.0221 · color 0.0399 → **ruido_alto**
- `data/demo/master_kf11_dona_maria.mp4` — ruido 5.07 · sim 71.13 · parpadeo 0.0451 · color 0.3684 → **no_respeta_keyframe, ruido_alto, color_deriva**

## Especificación por cerebro
| Cerebro | Archivo | Qué hace (algoritmos) | Entrada → Salida |
|---|---|---|---|
| 🎬 Director + memoria | `director.js + director_iterar.mjs` | Biblia de consistencia (rostros canónicos kf15/kf11/kf09, dos pisos anti-filtro). Algoritmo: reglas sobre el veredicto QC → siguiente experimento; historial iteraciones.json (tope 300) para no repetir palancas a ciegas. | qc_video.json → sugerencias.json |
| 🔍 QA de video v2 | `qc_video.py` | Por MP4: luminancia, bordes (FIND_EDGES), residuo de ruido (frame − gaussiano), saturación, movimiento, similitud vs keyframe, divergencia de color (histograma 4×4×4, chi-cuadrado) y parpadeo (variación relativa de luminancia). Reglas relativas contra la foto. UMBRALES calibrados con el AB2 limpio como regresión. | MP4s → qc_video.json |
| 🧠 Meta-QA (QA del QA) | `meta_qa.py` | Audita al auditor: cobertura (todo MP4 con veredicto), regresión (AB2 bueno sigue limpio, kf02 malo sigue marcado), consistencia interna (ruido medio vs frames) y orden esperado de similitudes. Score 0–100. | qc_video.json → meta_qa.json |
| 🧠 Cerebro Gemini | `cerebro_gemini.mjs` | LLM externo (gemini-flash-latest, validado contra models.list). Recibe resumen del QC + sugerencias + cola; devuelve diagnóstico JSON (causa, siguiente experimento, riesgo). Guarded: sin key responde sin_gemini_key y sale 0. | qc + cola → cerebro_gemini.json |
| 🔎 Investigador | `investigar.mjs` | Cada tick escanea GitHub (repos/issues de MiniMax H3, releases leejet/stable-diffusion.cpp) y Hugging Face (modelos, por última modificación). Sin red degrada a ok=false sin romper el bot. | APIs públicas → investigacion.json |
| 📈 Científico de Datos | `tendencias.py` | Señales por tema desde HN/GitHub/HF. leakage-safe por construcción (solo datos públicos pasados). Momentum z-score entre temas + probabilidad logística P=σ(1.6·z) de crecimiento a 30 días. Salida: ranking con probabilidad. | APIs → tendencias.json |
| ✍️ Guionista en jefe | `guionista.mjs` | Motor de beats (Romero) con RNG mulberry32 sembrado por fecha (determinista anti-duplicado). Anclas de realidad CR + humor oscuro + enseñanza tejida; pack SEO (título, descripción, keywords, hashtags) para Google. | tendencias → guiones_ideas.json + guion_hoy.md |
| 🎥/🔊 Orquesta Foto+Audio | `cerebro_cine.mjs` | Rulebook por tipo de escena: encuadre, lente mm, apertura, luz (K), movimiento de cámara; voces por personaje, capas de ambiente y mezcla (−16 LUFS). Lo consumen Guionista y Bocetista. | guion → especificaciones por plano |
| ✏️ Bocetista | `bocetista.mjs` | Genera el storyboard SVG desde el guion (horizonte/plano por encuadre, tercios, siluetas por escala, paleta por luz) y prompts de imagen EN + negativos listos para motores de frames. | guion → bocetos_hoy.svg + prompts_imagen.json |
| 🔬 Probador de modelos | `probar_modelos.mjs` | Descubre modelos de generación en HF, los puntúa (recencia exp-decay 90d + log descargas + relevancia), revisa siblings .gguf FL2VA del #1 y escribe guion_auto si existe. Catálogo de plataformas externas (Agnes, fal, Replicate…): con key en entorno = lista_para_probar. El bot ordena la prueba solo si hay token Modal (1 por modelo, con marca anti-duplicado). | HF/GitHub → modelos_candidatos.json (+ guion_auto_*.json) |
| 🗂️ Bot de producción | `bot-produccion.yml` | Orquesta horaria→cada 5 min: estado, QC, Director, Gemini, Investigación, Meta-QA, Tendencias, Guionista, Bocetista, Probador, orden de pruebas, Reporte, Telegram. Cada paso guarded (continue-on-error); commitea el estado: memoria entre ticks. | todo → repo (estado vivo) |
| 📡 Telegram | `telegram.js + telegram_brain.mjs + poller Studio` | Comandos /estado /qc /siguiente /refresh /publicar /despachar_kaggle /ayuda. Solo chat autorizado. Long-polling en Studio + barrido --once en el bot. | Telegram ↔ gh/workflows |

## Cadencia y resiliencia
- Bot cada 5 minutos (GitHub cron; en rama no-default el pulso va por push/dispatch hasta el merge a main).
- Cada paso con continue-on-error y salida 0 ante falta de red/claves: ningún cerebro puede tumbar a los demás.
- Sin token Modal: el Probador registra planes y guiones_auto; sin token Telegram: los comandos quedan implementados y dormidos. El sistema sigue creando guiones, tendencias, bocetos y reportes igual.
