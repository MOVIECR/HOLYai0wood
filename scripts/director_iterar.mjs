#!/usr/bin/env node
// Bucle del Cerebro Director: lee el QC de video y propone la siguiente
// iteración ejecutable (experimento) para curar el problema detectado.
// Escribe data/produccion/sugerencias.json (lo muestra el Studio y lo
// commitea el bot en cada tick). Uso: node scripts/director_iterar.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return fallback; }
};
const escribirAtomico = (ruta, contenido) => {
  const tmp = `${ruta}.tmp.${process.pid}`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, contenido); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, ruta);
};

const qc = leer('data/produccion/qc_video.json', { videos: [] });
const videos = qc.videos || [];
const conProblemas = videos.filter((v) => (v.problemas || []).length > 0);
const abes = videos.filter((v) => /\/ab\d*_/.test(v.archivo));
const ab = abes.find((v) => !(v.problemas || []).length) || abes[0];
const sugerencias = [];

if (ab && !(ab.problemas || []).length) {
  sugerencias.push({
    titulo: 'Aplicar el ajuste ganador a los masters',
    video: ab.archivo,
    cambios: [
      '864x480 + flow_shift=1 + img_cfg=2 + sin tiling como preset master',
      'Generar guion_pura_vida con pasos=28 y esos parámetros',
      'Re-renderizar masters en Modal A100 (kf11, kf13, kf14) y cola Kaggle $0',
    ],
  });
} else if (ab && ab.problemas.includes('ruido_alto')) {
  sugerencias.push({
    titulo: 'Fase 2: FL2VA pruned Q8_0 (maximo del repo) + img_cfg=3 en Modal A100',
    video: ab.archivo,
    cambios: [
      'vae_fp32=true en el guion (decode sin textura fp16)',
      'Difusión FL2VA pruned Q8_0 en el Volumen (verificado: el repo unsloth no publica FL2VA full; 404 en run 53016188159)',
      'Mantener 864x480 + flow_shift=1 + img_cfg=2 + 28 pasos',
      'Guion listo: guion_ab2_kf15_fase2.json',
    ],
  });
} else if (ab) {
  sugerencias.push({
    titulo: 'Repetir el A/B cambiando una sola palanca segun el problema',
    video: ab.archivo,
    cambios: [`Problemas: ${ab.problemas.join(', ')}`, 'Ver recomendaciones en qc_video.json'],
  });
}

for (const v of conProblemas) {
  if (v.archivo.includes('ab_')) continue;
  sugerencias.push({
    titulo: 'Re-render de este plano con el preset curado',
    video: v.archivo,
    cambios: [
      '864x480 + flow_shift=1 + img_cfg=2 + sin tiling (preset del A/B)',
      ...(v.recomendaciones || []).slice(0, 1),
    ],
  });
}


// ---- Thompson Sampling (bandido Bayesiano Beta(α,β)) ----
// Cada palanca de generación es un brazo con Beta(α,β) inicial (1,1):
// clip limpio en QA v2 + Meta-QA -> α++; clip con problema -> β++ en el brazo
// cuya ausencia explica el fallo. El siguiente experimento muestrea cada
// Beta y explota el brazo ganador sin dejar de explorar (μ = α/(α+β)).
const BRAZOS_THOMPSON = {
  img_cfg_alto: 'img_cfg=3.0 + txt_cfg=1.0 (anclar el frame al keyframe)',
  q8_pruned: 'FL2VA pruned Q8_0 en A100 (máxima cuantización del repo)',
  sin_tiling_vae: 'sin_tiling_vae=true (evita retícula/parpadeo del VAE temporal)',
  pasos_35: '35 pasos euler (menos morphing y flicker)',
  flow_shift_1: 'flow_shift=1',
  res_864: '864x480 (receta oficial FL2VA, menos textura sintética)',
  prompt_corto: 'prompt solo acción+cámara, sin adjetivos de color nuevos',
  vae_fp32: 'VAE fp32 solo si el repo lo publica (experimental, hoy 404)',
};
const hashSemilla = (txt) => { let h = 2166136261; for (let i = 0; i < txt.length; i++) h = Math.imul(h ^ txt.charCodeAt(i), 16777619); return h >>> 0; };
const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function gammaMuestra(shape, rng) {
  if (shape < 1) return gammaMuestra(shape + 1, rng) * Math.pow(Math.max(rng(), 1e-12), 1 / shape);
  const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let v; do { v = 1 - rng(); } while (v <= 1e-12);
    const x = Math.sqrt(-2 * Math.log(v)) * Math.cos(2 * Math.PI * rng());
    const vv = 1 + c * x;
    if (vv <= 0) continue;
    const u = rng();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - vv ** 3 + Math.log(vv ** 3))) return Math.max(d * vv * vv, 1e-9);
  }
}
const betaMuestra = (a, b, rng) => { const ga = gammaMuestra(a, rng); return ga / (ga + gammaMuestra(b, rng)); };
const thFile = leer('data/produccion/thompson_brazos.json', { brazos: {}, evidencia_contada: [] });
thFile.brazos = thFile.brazos || {};
for (const nombre of Object.keys(BRAZOS_THOMPSON)) thFile.brazos[nombre] ||= { alpha: 1, beta: 1 };
const vistas = new Set(thFile.evidencia_contada || []);
const tocar = (brazo, exito) => { const br = thFile.brazos[brazo]; if (exito) br.alpha += 1; else br.beta += 1; };
const NUCLEO_GANADOR = ['img_cfg_alto', 'q8_pruned', 'sin_tiling_vae', 'pasos_35', 'flow_shift_1', 'res_864'];
for (const v of videos) {
  const claveEvidencia = `${v.archivo}|${(v.problemas || []).join(',')}|${Math.round(v.ruido_residuo_medio || 0)}`;
  if (vistas.has(claveEvidencia)) continue; // idempotencia: mismo veredicto no cuenta 2x
  vistas.add(claveEvidencia);
  const probs = v.problemas || [];
  if (!probs.length) NUCLEO_GANADOR.forEach((b) => tocar(b, true));
  if (probs.includes('ruido_alto')) { tocar('img_cfg_alto', false); tocar('sin_tiling_vae', false); }
  if (probs.includes('no_respeta_keyframe')) { tocar('img_cfg_alto', false); tocar('prompt_corto', false); }
  if (probs.includes('color_deriva')) { tocar('prompt_corto', false); tocar('img_cfg_alto', false); }
  if (probs.includes('parpadeo') || probs.includes('morphing_temporal')) tocar('pasos_35', false);
}
thFile.evidencia_contada = [...vistas].slice(-500);
thFile.actualizado = new Date().toISOString();
const rngT = mulberry32(hashSemilla(`${thFile.actualizado.slice(0, 10)}|${JSON.stringify(thFile.brazos)}`));
const rankingT = Object.entries(thFile.brazos).map(([brazo, br]) => ({
  brazo, descripcion: BRAZOS_THOMPSON[brazo], alpha: br.alpha, beta: br.beta,
  esperado: +(br.alpha / (br.alpha + br.beta)).toFixed(3),
  muestra: +betaMuestra(br.alpha, br.beta, rngT).toFixed(4),
})).sort((x, y) => y.muestra - x.muestra);
const thompson = {
  metodo: 'Thompson Sampling Beta(α,β); limpio α++, fallo β++; se elige max muestra',
  brazos: thFile.brazos, evidencia_contada: vistas.size,
  siguiente: rankingT[0] ? { brazo: rankingT[0].brazo, descripcion: rankingT[0].descripcion, muestra: rankingT[0].muestra } : null,
  ranking_top3: rankingT.slice(0, 3),
};
if (thompson.siguiente) {
  sugerencias.push({
    titulo: `Thompson Sampling: probar ${thompson.siguiente.brazo}`,
    video: thompson.siguiente.brazo,
    cambios: [thompson.siguiente.descripcion, `Top3: ${rankingT.slice(0, 3).map((r) => `${r.brazo} (μ=${r.esperado}, muestra=${r.muestra})`).join(' · ')}`],
  });
}

const salida = {
  generado: new Date().toISOString(),
  thompson,
  videos_analizados: videos.length,
  videos_con_problemas: conProblemas.map((v) => v.archivo),
  sugerencias,
};
fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
escribirAtomico(path.join(ROOT, 'data', 'produccion', 'sugerencias.json'),
  JSON.stringify(salida, null, 2) + '\n');
escribirAtomico(path.join(ROOT, 'data', 'produccion', 'thompson_brazos.json'),
  JSON.stringify(thFile, null, 2) + '\n');
// Memoria persistente del bucle: cada iteración queda registrada.
try {
  const hist = leer('data/produccion/iteraciones.json', []);
  if (Array.isArray(hist)) {
    hist.push({ generado: salida.generado, videos_con_problemas: salida.videos_con_problemas, primera_sugerencia: sugerencias[0]?.titulo || null });
    escribirAtomico(path.join(ROOT, 'data', 'produccion', 'iteraciones.json'), JSON.stringify(hist.slice(-300), null, 2) + '\n');
  }
} catch {}

console.log(JSON.stringify({
  ok: true,
  videos_analizados: videos.length,
  con_problemas: salida.videos_con_problemas,
  primera_sugerencia: sugerencias[0]?.titulo || null,
  thompson_siguiente: thompson.siguiente?.brazo || null,
}));
