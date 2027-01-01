#!/usr/bin/env node
// Aviso a Telegram del cerebro de producción (bot @BotFather del usuario).
// Credenciales SOLO por entorno: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
// (en GitHub Actions: Secrets del repo; nunca en el código ni en logs).
// Sin credenciales no falla: imprime {ok:false,...} y sale con 0 para que
// el workflow del bot siga sin enterarse.
// Uso: node scripts/telegram_notificar.mjs [--texto="..."] [--foto=ruta.jpg] [--video=ruta.mp4] [--documento=ruta.md]
// --modo=informe: itinerario vivo + documento reporte_tecnico.md + último
// video limpio, con deduplicación por hash (telegram_offset.json): si el
// informe normalizado no cambió, no spamea al dueño en cada tick de 5 min.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let token = process.env.TELEGRAM_BOT_TOKEN || '';
let chatId = process.env.TELEGRAM_CHAT_ID || '';
if (!token) {
  try {
    const local = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.holyai0wood-telegram.json'), 'utf8'));
    token = local.token || '';
    chatId = chatId || local.chat_id || '';
  } catch { /* sin credenciales locales */ }
}
if (!token || !chatId) {
  console.log(JSON.stringify({ ok: false, motivo: 'sin_credenciales_telegram' }));
  process.exit(0);
}

const argDe = (flag) => process.argv.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1);
let texto = argDe('--texto') || '';
if (!texto) {
  try {
    const e = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', 'produccion', 'estado.json'), 'utf8'));
    const m = e.runs?.modal?.[0];
    const k = e.runs?.kaggle?.[0];
    texto = [
      `🎬 ${e.obra} — parte de producción`,
      `Modal: ${m?.estado || '—'} (ETA ${m?.eta_restante_min?.join('–') || '—'} min, $${m?.costo_estimado_usd || 0} est.)`,
      `Kaggle: ${k?.estado || '—'}`,
      `Bot: ${e.bot?.pendientes ?? 0} en cola · siguiente: ${e.bot?.siguiente?.titulo || '—'}`,
    ].join('\n');
  } catch {
    texto = '🎬 HOLYai0wood: parte de producción sin datos locales.';
  }
}

async function enviar(endpoint, body, esForm) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${endpoint}`, {
    method: 'POST',
    headers: esForm ? undefined : { 'Content-Type': 'application/json' },
    body: esForm ? body : JSON.stringify(body),
  });
  return res.ok;
}

const leerJson = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), rel), 'utf8')); } catch { return fallback; }
};

if (argDe('--modo') === 'informe') {
  const reporteRel = 'data/produccion/reporte_tecnico.md';
  const reporte = fs.existsSync(reporteRel) ? fs.readFileSync(reporteRel, 'utf8') : '';
  const videoRel = ['data/demo/master_kf11_dona_maria.mp4', 'data/demo/pura_vida_corto.mp4', 'data/demo/ab2_kf15_fase2.mp4']
    .filter((f) => fs.existsSync(f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  // Hash sin la línea de título (lleva la fecha: cambiaría en cada tick).
  const hash = crypto.createHash('sha256')
    .update(reporte.split('\n').slice(1).join('\n')).update(videoRel || '').digest('hex');
  const offsetPath = path.join(process.cwd(), 'data', 'produccion', 'telegram_offset.json');
  const offset = leerJson('data/produccion/telegram_offset.json', {});
  if (offset.ultimo_informe_hash === hash && !process.argv.includes('--forzar')) {
    console.log(JSON.stringify({ ok: true, omitido: 'informe_sin_cambios', hash: hash.slice(0, 12) }));
    process.exit(0);
  }
  const hashGit = (spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout || '').trim();
  const enlaceVideo = videoRel
    ? `https://github.com/MOVIECR/HOLYai0wood/blob/${hashGit || 'arena/d26a3883-holyai0wood'}/${videoRel}`
    : 'https://moviecr.github.io/HOLYai0wood/';
  const estado = leerJson('data/produccion/estado.json', {});
  const meta = leerJson('data/produccion/meta_qa.json', null);
  const tend = leerJson('data/produccion/tendencias.json', null);
  const sug = leerJson('data/produccion/sugerencias.json', null);
  const bb = leerJson('data/produccion/blackboard_resumen.json', null);
  const m = estado.runs?.modal?.[0]; const k = estado.runs?.kaggle?.[0];
  const itinerario = [
    `🎬 HOLYai0wood — Informe + itinerario (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)`,
    `Modal #${m?.run_id || 's/d'}: ${m?.estado || 's/d'}${m?.conclusion ? ` (${m.conclusion})` : ''} · Kaggle: ${k?.estado || 's/d'}`,
    `Bot: ${estado.bot?.pendientes ?? 's/d'} en cola · siguiente: ${estado.bot?.siguiente?.titulo || 's/d'}`,
    meta ? `Meta-QA: ${meta.score}/100 · canary ok=${meta.canary?.ok} · CUSUM alerta=${meta.cusum?.alerta}` : null,
    tend?.top_tendencia ? `Tendencias: ${tend.top_tendencia} P=${tend.temas?.[tend.top_tendencia]?.prob_crecimiento_30d}` : null,
    sug?.thompson?.siguiente ? `Thompson: siguiente ${sug.thompson.siguiente.brazo}` : null,
    bb ? `Blackboard: tareas ${JSON.stringify(bb.tareas_por_estado || {})} · circuitos: ${(bb.circuitos_abiertos || []).join(', ') || 'ninguno'}` : null,
    `🎥 Video: ${enlaceVideo}`,
    `🌐 Web: https://moviecr.github.io/HOLYai0wood/`,
    `📋 Adjunto el informe técnico completo (12 cerebros).`,
  ].filter(Boolean).join('\n');
  let okMsg = false, okDoc = false, okVid = !videoRel;
  try { okMsg = await enviar('sendMessage', { chat_id: chatId, text: itinerario.slice(0, 4096) }, false); } catch { okMsg = false; }
  if (reporte) {
    try {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', itinerario.slice(0, 1024));
      form.append('document', new Blob([reporte], { type: 'text/markdown' }), 'reporte_tecnico.md');
      okDoc = await enviar('sendDocument', form, true);
    } catch { okDoc = false; }
  }
  if (videoRel) {
    try {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', `🎬 Último video limpio — ${videoRel}\n${enlaceVideo}`.slice(0, 1024));
      form.append('video', new Blob([fs.readFileSync(videoRel)], { type: 'video/mp4' }), path.basename(videoRel));
      okVid = await enviar('sendVideo', form, true);
    } catch { okVid = false; }
  }
  if (okDoc) {
    offset.ultimo_informe_hash = hash;
    offset.ultimo_informe_enlace = enlaceVideo;
    offset.actualizado = new Date().toISOString();
    const tmp = `${offsetPath}.tmp`;
    try {
      const fd = fs.openSync(tmp, 'w');
      try { fs.writeFileSync(fd, JSON.stringify(offset, null, 2) + '\n'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(tmp, offsetPath);
    } catch { /* el offset es solo anti-spam: si falla, se reenvia el proximo tick */ }
  }
  console.log(JSON.stringify({ ok: okMsg && okDoc, mensaje: okMsg, documento: okDoc, video: okVid, hash: hash.slice(0, 12) }));
  process.exit(okMsg && okDoc ? 0 : 1);
}

let ok = true;
const foto = argDe('--foto');
const video = argDe('--video');
const documento = argDe('--documento');
try {
  if (foto && fs.existsSync(foto)) {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', texto.slice(0, 1024));
    form.append('photo', new Blob([fs.readFileSync(foto)], { type: 'image/jpeg' }), path.basename(foto));
    ok = await enviar('sendPhoto', form, true);
  } else if (documento && fs.existsSync(documento)) {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', texto.slice(0, 1024));
    form.append('document', new Blob([fs.readFileSync(documento)], { type: 'text/markdown' }), path.basename(documento));
    ok = await enviar('sendDocument', form, true);
  } else if (video && fs.existsSync(video)) {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', texto.slice(0, 1024));
    form.append('video', new Blob([fs.readFileSync(video)], { type: 'video/mp4' }), path.basename(video));
    ok = await enviar('sendVideo', form, true);
  } else {
    ok = await enviar('sendMessage', { chat_id: chatId, text: texto.slice(0, 4096) }, false);
  }
} catch (err) {
  console.error(`[telegram] ${String(err).split('\n')[0]}`);
  ok = false;
}
console.log(JSON.stringify({ ok }));
process.exit(ok ? 0 : 1);
