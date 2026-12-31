#!/usr/bin/env node
// Probador de modelos autónomo (sin intervención humana):
// 1) Descubre sistemas de generación nuevos en Hugging Face y GitHub.
// 2) Los puntúa con criterio múltiple (recencia con decaimiento exponencial,
//    descargas en log, relevancia de pipeline) — ciencia de datos ligera.
// 3) Arma el plan de pruebas ejecutable (qué probar en Modal/Kaggle y cómo).
// 4) Mantiene catálogo de plataformas externas (Agnes, fal.ai, Replicate…):
//    si existe su API key en el entorno, quedan "listas_para_probar".
// Nunca rompe el bot: sin red escribe ok=false y sale 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTERNAS = [
  { nombre: 'Agnes AI (video)', tipo: 'plataforma video', env_key: 'AGNES_API_KEY', nota: 'Detectada como sistema en línea; requiere key para probar en vivo.' },
  { nombre: 'fal.ai MiniMax H3', tipo: 'API video', env_key: 'FAL_KEY', nota: 'H3 por API ($/s). Requiere key.' },
  { nombre: 'Replicate', tipo: 'API video/imagen', env_key: 'REPLICATE_API_TOKEN', nota: 'Catálogo amplio de modelos. Requiere token.' },
  { nombre: 'MiniMax Hailuo API', tipo: 'API video', env_key: 'MINIMAX_API_KEY', nota: 'Fabricante de H3. Requiere key.' },
  { nombre: 'Runway / Pika / Luma', tipo: 'plataformas video', env_key: 'RUNWAY_API_KEY', nota: 'Comparativa comercial. Requiere key.' },
];

async function j(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'HOLYai0wood-Prober/1.0' } });
    if (!r.ok) throw new Error(`${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function main() {
  const ahora = Date.now();
  const salida = { generado: new Date().toISOString(), ok: true, evaluados: [], plan_de_pruebas: [], externas: [], errores: [] };
  try {
    const queries = [
      'https://huggingface.co/api/models?search=MiniMax-H3&sort=lastModified&direction=-1&limit=12',
      'https://huggingface.co/api/models?pipeline_tag=text-to-video&sort=downloads&direction=-1&limit=12',
      'https://huggingface.co/api/models?pipeline_tag=image-to-video&sort=lastModified&direction=-1&limit=12',
    ];
    const vistos = new Map();
    for (const url of queries) {
      try {
        const d = await j(url);
        for (const m of (Array.isArray(d) ? d : [])) {
          if (!vistos.has(m.id)) vistos.set(m.id, m);
        }
      } catch (e) { salida.errores.push(`hf:${String(e?.message || e).slice(0, 60)}`); }
    }
    for (const m of vistos.values()) {
      const edadDias = m.lastModified ? (ahora - Date.parse(m.lastModified)) / 86400000 : 365;
      const recencia = Math.exp(-Math.max(0, edadDias) / 90);
      const traccion = Math.log10((m.downloads || 0) + 1) / 6;
      const pipeline = m.pipeline_tag || '';
      const relevancia = /(video|MiniMax|H3)/i.test(`${m.id} ${pipeline}`) ? 1 : 0.4;
      const score = +(0.5 * recencia + 0.3 * traccion + 0.2 * relevancia).toFixed(3);
      salida.evaluados.push({
        id: m.id, pipeline, descargas: m.downloads ?? null, likes: m.likes ?? null,
        actualizado: m.lastModified || null, score,
      });
    }
    salida.evaluados.sort((a, b) => b.score - a.score);
    salida.plan_de_pruebas = salida.evaluados.slice(0, 3).map((m, i) => ({
      orden: i + 1,
      accion: 'crear_guion_ab_y_probar_en_modal_a100',
      modelo: m.id, score: m.score,
      receta: '864x480 · 28-35 pasos · flow_shift=1 · img_cfg=3 · sin tiling VAE (preset ganador)',
      nota: 'El Director toma este plan cuando haya token Modal en el entorno; sin token queda registrado.',
    }));
  } catch (e) {
    salida.ok = false;
    salida.errores.push(String(e?.message || e).slice(0, 160));
  }
  salida.externas = EXTERNAS.map((x) => ({
    ...x,
    estado: process.env[x.env_key] ? 'lista_para_probar' : 'registrada_sin_key',
  }));
  if (salida.evaluados.length === 0) salida.ok = false;
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'modelos_candidatos.json'),
    JSON.stringify(salida, null, 2) + '\n');
  console.log(JSON.stringify({
    ok: salida.ok,
    evaluados: salida.evaluados.length,
    top: salida.evaluados[0]?.id || null,
    externas_listas: salida.externas.filter((x) => x.estado === 'lista_para_probar').map((x) => x.nombre),
    errores: salida.errores.slice(0, 3),
  }));
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, motivo: String(e?.message || e).slice(0, 160) }));
  process.exit(0);
});
