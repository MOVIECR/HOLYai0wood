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

const salida = {
  generado: new Date().toISOString(),
  videos_analizados: videos.length,
  videos_con_problemas: conProblemas.map((v) => v.archivo),
  sugerencias,
};
fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'sugerencias.json'),
  JSON.stringify(salida, null, 2) + '\n');
// Memoria persistente del bucle: cada iteración queda registrada.
try {
  const hist = leer('data/produccion/iteraciones.json', []);
  if (Array.isArray(hist)) {
    hist.push({ generado: salida.generado, videos_con_problemas: salida.videos_con_problemas, primera_sugerencia: sugerencias[0]?.titulo || null });
    fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'iteraciones.json'), JSON.stringify(hist.slice(-300), null, 2) + '\n');
  }
} catch {}

console.log(JSON.stringify({
  ok: true,
  videos_analizados: videos.length,
  con_problemas: salida.videos_con_problemas,
  primera_sugerencia: sugerencias[0]?.titulo || null,
}));
