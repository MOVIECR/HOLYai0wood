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
  ['🎬 Director + memoria', 'director.js + director_iterar.mjs', 'Biblia de consistencia (rostros canónicos kf15/kf11/kf09, dos pisos anti-filtro). Algoritmo: reglas sobre el veredicto QC → siguiente experimento; historial iteraciones.json (tope 300) para no repetir palancas a ciegas.', 'qc_video.json → sugerencias.json'],
  ['🔍 QA de video v2', 'qc_video.py', 'Por MP4: luminancia, bordes (FIND_EDGES), residuo de ruido (frame − gaussiano), saturación, movimiento, similitud vs keyframe, divergencia de color (histograma 4×4×4, chi-cuadrado) y parpadeo (variación relativa de luminancia). Reglas relativas contra la foto. UMBRALES calibrados con el AB2 limpio como regresión.', 'MP4s → qc_video.json'],
  ['🧠 Meta-QA (QA del QA)', 'meta_qa.py', 'Audita al auditor: cobertura (todo MP4 con veredicto), regresión (AB2 bueno sigue limpio, kf02 malo sigue marcado), consistencia interna (ruido medio vs frames) y orden esperado de similitudes. Score 0–100.', 'qc_video.json → meta_qa.json'],
  ['🧠 Cerebro Gemini', 'cerebro_gemini.mjs', 'LLM externo (gemini-flash-latest, validado contra models.list). Recibe resumen del QC + sugerencias + cola; devuelve diagnóstico JSON (causa, siguiente experimento, riesgo). Guarded: sin key responde sin_gemini_key y sale 0.', 'qc + cola → cerebro_gemini.json'],
  ['🔎 Investigador', 'investigar.mjs', 'Cada tick escanea GitHub (repos/issues de MiniMax H3, releases leejet/stable-diffusion.cpp) y Hugging Face (modelos, por última modificación). Sin red degrada a ok=false sin romper el bot.', 'APIs públicas → investigacion.json'],
  ['📈 Científico de Datos', 'tendencias.py', 'Señales por tema desde HN/GitHub/HF. leakage-safe por construcción (solo datos públicos pasados). Momentum z-score entre temas + probabilidad logística P=σ(1.6·z) de crecimiento a 30 días. Salida: ranking con probabilidad.', 'APIs → tendencias.json'],
  ['✍️ Guionista en jefe', 'guionista.mjs', 'Motor de beats (Romero) con RNG mulberry32 sembrado por fecha (determinista anti-duplicado). Anclas de realidad CR + humor oscuro + enseñanza tejida; pack SEO (título, descripción, keywords, hashtags) para Google.', 'tendencias → guiones_ideas.json + guion_hoy.md'],
  ['🎥/🔊 Orquesta Foto+Audio', 'cerebro_cine.mjs', 'Rulebook por tipo de escena: encuadre, lente mm, apertura, luz (K), movimiento de cámara; voces por personaje, capas de ambiente y mezcla (−16 LUFS). Lo consumen Guionista y Bocetista.', 'guion → especificaciones por plano'],
  ['✏️ Bocetista', 'bocetista.mjs', 'Genera el storyboard SVG desde el guion (horizonte/plano por encuadre, tercios, siluetas por escala, paleta por luz) y prompts de imagen EN + negativos listos para motores de frames.', 'guion → bocetos_hoy.svg + prompts_imagen.json'],
  ['🔬 Probador de modelos', 'probar_modelos.mjs', 'Descubre modelos de generación en HF, los puntúa (recencia exp-decay 90d + log descargas + relevancia), revisa siblings .gguf FL2VA del #1 y escribe guion_auto si existe. Catálogo de plataformas externas (Agnes, fal, Replicate…): con key en entorno = lista_para_probar. El bot ordena la prueba solo si hay token Modal (1 por modelo, con marca anti-duplicado).', 'HF/GitHub → modelos_candidatos.json (+ guion_auto_*.json)'],
  ['🗂️ Bot de producción', 'bot-produccion.yml', 'Orquesta horaria→cada 5 min: estado, QC, Director, Gemini, Investigación, Meta-QA, Tendencias, Guionista, Bocetista, Probador, orden de pruebas, Reporte, Telegram. Cada paso guarded (continue-on-error); commitea el estado: memoria entre ticks.', 'todo → repo (estado vivo)'],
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

### Veredictos QC por video
${lineasQc}

## Especificación por cerebro
| Cerebro | Archivo | Qué hace (algoritmos) | Entrada → Salida |
|---|---|---|---|
${CEREBROS.map(([n, f, q, io]) => `| ${n} | \`${f}\` | ${q} | ${io} |`).join('\n')}

## Cadencia y resiliencia
- Bot cada 5 minutos (GitHub cron; en rama no-default el pulso va por push/dispatch hasta el merge a main).
- Cada paso con continue-on-error y salida 0 ante falta de red/claves: ningún cerebro puede tumbar a los demás.
- Sin token Modal: el Probador registra planes y guiones_auto; sin token Telegram: los comandos quedan implementados y dormidos. El sistema sigue creando guiones, tendencias, bocetos y reportes igual.
`;
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'reporte_tecnico.md'), md);
  console.log(JSON.stringify({ ok: true, cerebros: CEREBROS.length, meta_qa_score: meta?.score ?? null }));
}

main();
