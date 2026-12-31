#!/usr/bin/env node
// Reporte técnico vivo de la Orquesta: qué hace cada cerebro (especificación)
// + foto del estado en este instante (QC, tendencias, meta-QA, iteraciones,
// modelos, guion del día). Se regenera en cada tick del bot: siempre fresco.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return fallback; }
};

const CEREBROS = [
  ['🎬 Director + memoria', 'director.js + director_iterar.mjs', 'Biblia de consistencia (rostros canónicos kf15/kf11/kf09, dos pisos anti-filtro). Thompson Sampling Beta(α,β) por palanca (img_cfg, Q8, sin tiling, pasos, flow_shift, 864p, prompt corto): limpio α++, fallo β++; elige el brazo ganador por muestra sin dejar de explorar. Historial iteraciones.json (tope 300).', 'qc_video.json → sugerencias.json + thompson_brazos.json'],
  ['🔍 QA de video v3', 'qc_video.py', 'Por MP4: residuo de ruido (frame − gaussiano), saturación, movimiento, similitud vs keyframe, deriva de color χ² (histograma 4×4×4), parpadeo y FLUJO ÓPTICO (Farnebäck OpenCV si está; proxy block-matching SAD en CPU si no) sobre frames consecutivos → morphing_temporal. Identidad facial InsightFace buffalo_l (coseno ≥0.65) cuando el modelo está disponible, guarded. Umbrales calibrados con AB2 limpio.', 'MP4s → qc_video.json'],
  ['🧠 Meta-QA (QA del QA)', 'meta_qa.py', 'Cobertura, regresión (AB2 limpio, kf02 marcado), consistencia interna + CANARY (inyecta ruido σ=18 al AB2 y exige que el QA lo detecte; si aprueba, score=0 y bloqueo de entregas) + CUSUM sobre la serie de ruido medio por tick (alerta de recalibración). Score 0–100.', 'qc_video.json → meta_qa.json (+ blackboard.db)'],
  ['🧠 Cerebro Gemini', 'cerebro_gemini.mjs', 'LLM externo (gemini-flash-latest, validado contra models.list). Recibe resumen del QC + sugerencias + cola; devuelve diagnóstico JSON. Guarded con circuit breaker: sin key/error cuenta fallo; tras 3 ticks el circuito abre 30 min y el Director sigue con heurísticos locales.', 'qc + cola → cerebro_gemini.json'],
  ['🔎 Investigador', 'investigar.mjs', 'Cada tick escanea GitHub (repos/issues de MiniMax H3, releases leejet/stable-diffusion.cpp) y Hugging Face (modelos, por última modificación). Sin red degrada a ok=false sin romper el bot.', 'APIs públicas → investigacion.json'],
  ['📈 Científico de Datos', 'tendencias.py', 'Señales HN/GitHub/HF → z-score + P=logística(1.6z). Historial persistente por tick + PELT (ruptures, guarded; fallback de ventanas) para separar picos de un día de cambios estructurales.', 'APIs → tendencias.json + tendencias_historial.json'],
  ['✍️ Guionista en jefe', 'guionista.mjs', 'Motor de beats (Romero) con RNG mulberry32 sembrado por fecha (determinista anti-duplicado). Anclas de realidad CR + humor oscuro + enseñanza tejida; pack SEO (título, descripción, keywords, hashtags) para Google.', 'tendencias → guiones_ideas.json + guion_hoy.md'],
  ['🎥/🔊 Orquesta Foto+Audio', 'cerebro_cine.mjs', 'Rulebook por escena: encuadre, lente mm, apertura, temp_k (Kelvin explícito por escena), movimiento de cámara; voces, ambientes por capas y DSP EBU R128 en dos pasadas (loudnorm=I=-16:TP=-1.0:LRA=11) + sidechain ducking −6 dB del ambiente bajo el diálogo.', 'guion → especificaciones por plano'],
  ['✏️ Bocetista + contrato', 'bocetista.mjs + validar_scene_spec.py', 'Storyboard SVG + prompts EN/negativos + scene_spec.json firmado por plano (foto K, paleta, prompt, audio/DSP) con hash SHA-256 por escena y del contrato. El validador rechaza en CPU (ms) si la paleta no casa con los Kelvin, ANTES de encender GPU.', 'guion → bocetos_hoy.svg + prompts_imagen.json + scene_spec.json → scene_spec_validacion.json'],
  ['🔬 Probador de modelos', 'probar_modelos.mjs', 'Descubre/puntúa en HF (recencia exp-decay 90d + log descargas + relevancia); si el #1 trae .gguf FL2VA calcula SHA-256(URL+archivo): si ya está en tested_models.json aborta sin gastar GPU; si no, escribe guion_auto con la receta ganadora. El bot despacha Modal solo con token (marca anti-duplicado).', 'HF/GitHub → modelos_candidatos.json + tested_models.json (+ guion_auto_*.json)'],
  ['🗂️ Blackboard + FSM + Bot', 'blackboard.py + bot_produccion.py + bot-produccion.yml', 'Pizarra SQLite WAL como fuente única de verdad (tareas PENDING→DRAFTED→RENDERING→QA_VERIFY→APPROVED/REJECTED, health con circuit breakers, brazos Thompson, historial QC). Escritura JSON atómica (tmp+fsync+replace). Bot cada 5 min: todos los pasos guarded y commiteando estado como memoria entre ticks.', 'todo → blackboard.db + espejos JSON en el repo'],
  ['📡 Telegram', 'telegram.js + telegram_brain.mjs + poller Studio', 'Comandos /estado /qc /siguiente /refresh /publicar /despachar_kaggle /ayuda. Solo chat autorizado. Long-polling en Studio + barrido --once en el bot.', 'Telegram ↔ gh/workflows'],
];

function main() {
  const qc = leer('data/produccion/qc_video.json', { videos: [] });
  const meta = leer('data/produccion/meta_qa.json', null);
  const tend = leer('data/produccion/tendencias.json', null);
  const hist = leer('data/produccion/iteraciones.json', []);
  const modelos = leer('data/produccion/modelos_candidatos.json', null);
  const ideas = leer('data/produccion/guiones_ideas.json', []);
  const ideaHoy = ideas[ideas.length - 1] || null;
  const cola = leer('data/produccion/cola.json', { items: [] });
  const bb = leer('data/produccion/blackboard_resumen.json', null);
  const sug = leer('data/produccion/sugerencias.json', null);
  const validSpec = leer('data/produccion/scene_spec_validacion.json', null);

  const lineasQc = (qc.videos || []).map((v) =>
    `- \`${v.archivo}\` — ruido ${v.ruido_residuo_medio} · sim ${v.similitud_keyframe?.diff_media ?? 's/d'} · parpadeo ${v.parpadeo_relativo ?? 's/d'} · color ${v.color_divergencia ?? 's/d'} → **${(v.problemas || []).join(', ') || 'LIMPIO'}**`).join('\n') || '- (sin videos)';
  const topMod = modelos?.evaluados?.[0];

  const md = `# Reporte técnico de la Orquesta — ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC

## Foto en vivo
- **Meta-QA score:** ${meta ? `${meta.score}/100 (ok=${meta.ok}, hallazgos=${(meta.hallazgos || []).length})` : 's/d'}
- **Tendencia top:** ${tend?.top_tendencia ? `${tend.top_tendencia} (P=${tend.temas?.[tend.top_tendencia]?.prob_crecimiento_30d})` : 's/d'}
- **Iteraciones registradas:** ${Array.isArray(hist) ? hist.length : 0}
- **Modelo candidato #1:** ${topMod ? `${topMod.id} (score ${topMod.score})` : 's/d'} · Plataformas externas listas: ${(modelos?.externas || []).filter((x) => x.estado === 'lista_para_probar').map((x) => x.nombre).join(', ') || 'ninguna (sin keys)'}
- **Guion vigente:** ${ideaHoy ? `${ideaHoy.id} — ${ideaHoy.titulo_interno}` : 's/d'}
- **Cola Kaggle:** ${(cola.items || []).length} planos
- **Meta-QA canary/CUSUM:** canary ${meta?.canary ? `ejecutado=${meta.canary.ejecutado} ok=${meta.canary.ok} (residuo ${meta.canary.residuo_antes}→${meta.canary.residuo_despues})` : 's/d'} · CUSUM alerta=${meta?.cusum?.alerta ?? 's/d'} (S=${meta?.cusum?.s_final ?? 's/d'}, ${meta?.cusum?.fuente ?? 's/d'}) · bloqueo_entregas=${meta?.bloqueo_entregas ?? 's/d'}
- **Thompson Sampling:** siguiente brazo = ${sug?.thompson?.siguiente ? `${sug.thompson.siguiente.brazo} (muestra ${sug.thompson.siguiente.muestra})` : 's/d'}
- **Blackboard (SQLite WAL):** tareas ${bb ? JSON.stringify(bb.tareas_por_estado || {}) : 's/d'} · modelos probados por hash=${bb?.modelos_probados ?? 's/d'} · circuitos abiertos=${(bb?.circuitos_abiertos || []).join(', ') || 'ninguno'}
- **Pre-Flight scene_spec:** ok=${validSpec?.ok ?? 's/d'} (${validSpec?.escenas ?? 0} escenas, errores ${(validSpec?.errores || []).length})

### Veredictos QC por video
${lineasQc}

## Especificación por cerebro
| Cerebro | Archivo | Qué hace (algoritmos) | Entrada → Salida |
|---|---|---|---|
${CEREBROS.map(([n, f, q, io]) => `| ${n} | \`${f}\` | ${q} | ${io} |`).join('\n')}

## Blueprint (open-source, zero-cost)
- **Pizarra SQLite WAL** (\`blackboard.py\`): fuente única de verdad, lectores concurrentes sin servidor; JSON atómico tmp+fsync+replace en Director/Bocetista/Probador/Reporte.
- **FSM + circuit breakers** (\`bot_produccion.py\`): PENDING→DRAFTED→RENDERING→QA_VERIFY→APPROVED/REJECTED; 3 fallos de un cerebro abren su circuito 30 min y el resto sigue.
- **Pre-flight $0**: scene_spec inválido (paleta/Kelvin, prompt, negativo) se rechaza en CPU antes de Modal/Kaggle.
- **Idempotencia SHA-256**: \`tested_models.json\` bloquea re-probar el mismo URL+.gguf.
- **Canary + CUSUM**: el QA se auto-audita con ruido inyectado y vigila deriva temporal del ruido medio.

## Cadencia y resiliencia
- Bot cada 5 minutos (GitHub cron; en rama no-default el pulso va por push/dispatch hasta el merge a main).
- Cada paso con continue-on-error y salida 0 ante falta de red/claves: ningún cerebro puede tumbar a los demás.
- Sin token Modal: el Probador registra planes y guiones_auto; sin token Telegram: los comandos quedan implementados y dormidos. El sistema sigue creando guiones, tendencias, bocetos y reportes igual.
`;
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  const ruta = path.join(ROOT, 'data', 'produccion', 'reporte_tecnico.md');
  const tmp = `${ruta}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, md); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, ruta);
  console.log(JSON.stringify({ ok: true, cerebros: CEREBROS.length, meta_qa_score: meta?.score ?? null }));
}

main();
