#!/usr/bin/env node
// Probador de modelos autónomo v2 (sin intervención humana):
// 1) Descubre sistemas de generación nuevos en Hugging Face y GitHub.
// 2) Los puntúa (recencia exp-decay 90d + log descargas + relevancia).
// 3) Revisa los siblings del #1: si trae un .gguf FL2VA, ESCRIBE el guion
//    de prueba (guion_auto_*.json) con la receta ganadora → el bot lo
//    despacha solo en Modal cuando exista el token (marca anti-duplicado).
// 4) Catálogo de plataformas externas (Agnes, fal.ai, Replicate…): con su
//    key en el entorno quedan lista_para_probar; sin key, registradas.
// Nunca rompe el bot: sin red escribe ok=false y sale 0.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTERNAS = [
  { nombre: 'Agnes AI (video)', tipo: 'plataforma video', env_key: 'AGNES_API_KEY', nota: 'Sistema en línea detectado; requiere key para probar en vivo.' },
  { nombre: 'fal.ai MiniMax H3', tipo: 'API video', env_key: 'FAL_KEY', nota: 'H3 por API ($/s). Requiere key.' },
  { nombre: 'Replicate', tipo: 'API video/imagen', env_key: 'REPLICATE_API_TOKEN', nota: 'Catálogo amplio. Requiere token.' },
  { nombre: 'MiniMax Hailuo API', tipo: 'API video', env_key: 'MINIMAX_API_KEY', nota: 'Fabricante de H3. Requiere key.' },
  { nombre: 'Runway / Pika / Luma', tipo: 'plataformas video', env_key: 'RUNWAY_API_KEY', nota: 'Comparativa comercial. Requiere key.' },
];
const escribirAtomico = (ruta, contenido) => {
  const tmp = `${ruta}.tmp.${process.pid}`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, contenido); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, ruta);
};
// Idempotencia criptográfica: SHA-256(URL de descarga + archivo .gguf).
// El ledger tested_models.json es el espejo portable del Blackboard.
const hashModelo = (url, archivo) => crypto.createHash('sha256').update(`${url}\0${archivo}`).digest('hex');
const leerLedger = () => {
  try { const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'produccion', 'tested_models.json'), 'utf8')); return Array.isArray(d) ? d : []; }
  catch { return []; }
};
const leerPrevio = () => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'produccion', 'modelos_candidatos.json'), 'utf8')); } catch { return {}; }
};

async function j(url, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'HOLYai0wood-Prober/2.0' } });
    if (!r.ok) throw new Error(`${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function main() {
  const ahora = Date.now();
  const previo = leerPrevio();
  const ledger = leerLedger();
  const salida = {
    generado: new Date().toISOString(), ok: true, evaluados: [], plan_de_pruebas: [], externas: [], errores: [],
    ultima_prueba: previo.ultima_prueba || null,
    hashes_ya_probados: ledger.length,
  };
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
        for (const m of (Array.isArray(d) ? d : [])) if (!vistos.has(m.id)) vistos.set(m.id, m);
      } catch (e) { salida.errores.push(`hf:${String(e?.message || e).slice(0, 60)}`); }
    }
    for (const m of vistos.values()) {
      const edadDias = m.lastModified ? (ahora - Date.parse(m.lastModified)) / 86400000 : 365;
      const recencia = Math.exp(-Math.max(0, edadDias) / 90);
      const traccion = Math.log10((m.downloads || 0) + 1) / 6;
      const relevancia = /(video|MiniMax|H3)/i.test(`${m.id} ${m.pipeline_tag || ''}`) ? 1 : 0.4;
      salida.evaluados.push({
        id: m.id, pipeline: m.pipeline_tag || '', descargas: m.downloads ?? null, likes: m.likes ?? null,
        actualizado: m.lastModified || null, score: +(0.5 * recencia + 0.3 * traccion + 0.2 * relevancia).toFixed(3),
      });
    }
    salida.evaluados.sort((a, b) => b.score - a.score);
    salida.plan_de_pruebas = salida.evaluados.slice(0, 3).map((m, i) => ({
      orden: i + 1, accion: 'probar_en_modal_a100', modelo: m.id, score: m.score,
      receta: '864x480 · 28-35 pasos · flow_shift=1 · img_cfg=3 · sin tiling VAE (preset ganador)',
    }));
    // El #1: ¿trae .gguf FL2VA descargable? Entonces escribe el guion de prueba.
    const top = salida.evaluados[0];
    if (top) {
      try {
        const detalle = await j(`https://huggingface.co/api/models/${top.id}`);
        const gguf = (detalle.siblings || []).map((s) => s.rfilename).filter((f) => f.endsWith('.gguf'));
        const fl2va = gguf.find((f) => /fl2va/i.test(f)) || gguf.find((f) => /h3/i.test(f)) || null;
        const urlDescarga = fl2va ? `https://huggingface.co/${top.id}/resolve/main/${fl2va}` : '';
        const hashModeloTop = fl2va ? hashModelo(urlDescarga, fl2va) : null;
        if (fl2va && ledger.some((x) => x.hash === hashModeloTop)) {
          // Ya probado: abortar sin escribir guion ni gastar GPU (bloqueo por hash).
          salida.plan_de_pruebas[0].accion = 'omitida_ya_probada';
          salida.plan_de_pruebas[0].hash_modelo = hashModeloTop;
          salida.plan_de_pruebas[0].modelo_forzado = fl2va;
          salida.plan_de_pruebas[0].idempotencia = 'sha256_en_tested_models: abortada sin despachar';
        } else if (fl2va) {
          const tag = top.id.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toLowerCase();
          const guionNombre = `guion_auto_${tag}.json`;
          const guion = {
            proyecto_id: guionNombre.replace('.json', ''),
            telemetria_cerebro: { estado_sistema: 'optimo', herramientas_descubiertas: ['probar_modelos:2.0'], presupuesto_usado_usd: 0.0 },
            configuracion_hardware: {
              modelo_seleccionado: top.id, pasos_inferencia: 35, ancho: 864, alto: 480, semilla: 42,
              flow_shift: 1, img_cfg: 3.0, txt_cfg: 1.0, sin_tiling_vae: true, modelo_forzado: fl2va, hash_modelo: hashModeloTop,
            },
            escenas: [{
              plano_id: 99, duracion_segundos: 2.33,
              prompt_visual: 'Photorealistic extreme close-up on Rome face at the soda counter, dawn. Sweat beads, unshaven skin, red eyes holding steady, head barely moving. Slow push-in. Spoken dialogue in Costa Rican Spanish, dry male voice: "El que no corre, se queda en la soda."',
              dialogo_audio: { idioma: 'es', texto: 'El que no corre, se queda en la soda.', tono: 'seco_filosofico' },
              estado_markov: { iluminacion: 'amanecer', continuidad_sujeto: 'rome' },
              imagen: 'data/keyframes/kf15_retrato_hiperreal_864.jpg',
            }],
          };
          escribirAtomico(path.join(ROOT, guionNombre), JSON.stringify(guion, null, 2) + '\n');
          ledger.push({ hash: hashModeloTop, modelo_id: top.id, archivo: fl2va, url: urlDescarga, probado_en: new Date().toISOString(), resultado: 'guion_auto_generado', guion: guionNombre });
          salida.plan_de_pruebas[0].accion = 'despachar_modal';
          salida.plan_de_pruebas[0].guion = guionNombre;
          salida.plan_de_pruebas[0].modelo_forzado = fl2va;
          salida.plan_de_pruebas[0].hash_modelo = hashModeloTop;
        }
      } catch (e) { salida.errores.push(`siblings:${String(e?.message || e).slice(0, 60)}`); }
    }
  } catch (e) {
    salida.ok = false;
    salida.errores.push(String(e?.message || e).slice(0, 160));
  }
  salida.externas = EXTERNAS.map((x) => ({ ...x, estado: process.env[x.env_key] ? 'lista_para_probar' : 'registrada_sin_key' }));
  if (salida.evaluados.length === 0) salida.ok = false;
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  escribirAtomico(path.join(ROOT, 'data', 'produccion', 'modelos_candidatos.json'),
    JSON.stringify(salida, null, 2) + '\n');
  salida.hashes_ya_probados = ledger.length;
  escribirAtomico(path.join(ROOT, 'data', 'produccion', 'tested_models.json'),
    JSON.stringify(ledger, null, 2) + '\n');
  console.log(JSON.stringify({
    ok: salida.ok, evaluados: salida.evaluados.length, top: salida.evaluados[0]?.id || null,
    guion_auto: salida.plan_de_pruebas[0]?.guion || null,
    hashes_probados: ledger.length,
    externas_listas: salida.externas.filter((x) => x.estado === 'lista_para_probar').map((x) => x.nombre),
    errores: salida.errores.slice(0, 3),
  }));
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, motivo: String(e?.message || e).slice(0, 160) }));
  process.exit(0);
});
