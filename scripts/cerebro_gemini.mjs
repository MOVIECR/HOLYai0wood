#!/usr/bin/env node
// Cerebro Gemini (opcional, "al máximo" con discreción):
// si GEMINI_API_KEY existe en el entorno (GitHub Secret, nunca en el repo),
// le pasa al modelo el QC de video + sugerencias + cola y guarda su
// diagnóstico en data/produccion/cerebro_gemini.json para el panel/bot.
// Nunca rompe el pipeline: cualquier fallo -> exit 0 con motivo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return fallback; }
};
const escribir = (obj) => {
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'cerebro_gemini.json'),
    JSON.stringify(obj, null, 2) + '\n');
};

const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.log(JSON.stringify({ ok: false, motivo: 'sin_gemini_key' }));
  process.exit(0);
}

const qc = leer('data/produccion/qc_video.json', { videos: [] });
const sugerencias = leer('data/produccion/sugerencias.json', { sugerencias: [] });
const cola = leer('data/produccion/cola.json', { items: [] });
const modelo = process.env.GEMINI_MODEL || 'gemini-flash-latest';

const resumenVideos = (qc.videos || []).map((v) => ({
  archivo: v.archivo,
  ruido: v.ruido_promedio ?? v.ruido ?? null,
  movimiento: v.movimiento_promedio ?? v.movimiento ?? null,
  similitud_keyframe: v.similitud_keyframe?.diff_media ?? null,
  problemas: v.problemas || [],
})).slice(0, 8);

const prompt = [
  'Sos el cerebro director de la película IA "PURA VIDA, MALDITA MUERTE" (zombis en Costa Rica, Rome protagónico).',
  'Motor de video: MiniMax H3 FL2VA (gguf) en Modal A100 / Kaggle T4. El problema histórico es textura arenosa/ruido en piel y deriva respecto al keyframe.',
  'Datos actuales del QC automático de video:',
  JSON.stringify(resumenVideos),
  'Sugerencia automática previa del Director:',
  JSON.stringify((sugerencias.sugerencias || []).slice(0, 2)),
  'Cola Kaggle (siguientes planos):',
  JSON.stringify((cola.items || []).slice(0, 5).map((i) => i.id)),
  'Respondé SOLO un JSON válido, sin markdown, con claves:',
  '{"diagnostico":"2-3 líneas, causa probable del ruido/formula ganadora","siguiente_experimento":"parámetros concretos a probar (modelo gguf, resolución, pasos, cfg, flow_shift, tiling)","riesgo":"qué puede salir mal y cómo detectarlo"}',
  'Español directo, como director de cine técnico. Nada de texto fuera del JSON.',
].join('\n');

async function main() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90000);
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 900 },
        }),
      });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      escribir({ ok: false, generado: new Date().toISOString(), modelo, motivo: `http_${r.status}`, detalle: String(data?.error?.message || '').slice(0, 300) });
      console.log(JSON.stringify({ ok: false, motivo: `http_${r.status}` }));
      return;
    }
    const texto = (data?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '').join('').trim()
      .replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let parsed = null;
    try { parsed = JSON.parse(texto); } catch { parsed = null; }
    escribir({
      ok: true,
      generado: new Date().toISOString(),
      modelo,
      diagnostico: parsed?.diagnostico || texto.slice(0, 1200),
      siguiente_experimento: parsed?.siguiente_experimento || null,
      riesgo: parsed?.riesgo || null,
    });
    console.log(JSON.stringify({ ok: true, modelo, diagnostico: (parsed?.diagnostico || texto).slice(0, 160) }));
  } catch (e) {
    escribir({ ok: false, generado: new Date().toISOString(), modelo, motivo: String(e?.message || e).slice(0, 300) });
    console.log(JSON.stringify({ ok: false, motivo: String(e?.message || e).slice(0, 120) }));
  } finally {
    clearTimeout(timer);
  }
}

main();
