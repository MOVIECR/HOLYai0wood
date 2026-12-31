// Cerebro por Telegram de HOLYai0wood: el usuario comanda la producción
// desde su teléfono (/estado, /qc, /siguiente, /refresh, /publicar,
// /despachar_kaggle) y el bot responde solo a su chat autorizado.
// Credenciales SOLO desde entorno o ~/.holyai0wood-telegram.json (600),
// nunca en el repo ni en logs. Este módulo es puro: el polling lo pone
// el servidor del Studio (en vivo) o scripts/telegram_brain.mjs (Actions).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function leerCredencialesTelegram() {
  let token = process.env.TELEGRAM_BOT_TOKEN || '';
  let chatId = process.env.TELEGRAM_CHAT_ID || '';
  if (!token) {
    try {
      const local = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.holyai0wood-telegram.json'), 'utf8'));
      token = token || local.token || '';
      chatId = chatId || local.chat_id || '';
    } catch { /* sin credenciales locales */ }
  }
  return { token, chatId: String(chatId || '') };
}

export async function telegramApi(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Telegram ${method} HTTP ${res.status}`);
  return data;
}

export function normalizarComando(texto) {
  const m = String(texto || '').trim().toLowerCase().match(/^\/([a-z_]+)(@\w+)?\b/);
  return m ? `/${m[1]}` : '';
}

export const AYUDA_TELEGRAM = [
  '🎬 Cerebro HOLYai0wood — comandos desde tu teléfono:',
  '/estado — qué está pasando ahora (Modal, Kaggle, bot, costos)',
  '/qc — veredicto del cerebro sobre cada video (ruido/textura)',
  '/siguiente — próximo plano en la cola de Kaggle',
  '/refresh — recalcula estado + QC de video y reporta',
  '/publicar — lanza la publicación web (GitHub Pages)',
  '/despachar_kaggle — corre el bot para despachar Kaggle si hay slot',
  '/ayuda — esta lista',
].join('\n');

function lineaRun(nombre, run) {
  if (!run) return `${nombre}: sin runs recientes`;
  const eta = run.eta_restante_min ? ` · ETA ${run.eta_restante_min[0]}–${run.eta_restante_min[1]} min` : '';
  const costo = run.costo_estimado_usd > 0 ? ` · $${run.costo_estimado_usd.toFixed(4)} est.` : '';
  const tiempo = run.transcurrido_min != null ? ` · ${run.transcurrido_min} min` : '';
  return `${nombre}: ${run.estado}${run.conclusion ? ` (${run.conclusion})` : ''}${tiempo}${eta}${costo}`;
}

export async function ejecutarComando(texto, ctx) {
  const cmd = normalizarComando(texto);
  try {
    switch (cmd) {
      case '/start':
      case '/ayuda':
      case '/help':
        return AYUDA_TELEGRAM;
      case '/estado': {
        const e = await ctx.estado();
        if (!e) return '🎬 Sin estado disponible todavía. Prueba /refresh en un momento.';
        const videos = e.director?.qcVideo?.videos || [];
        return [
          `🎬 Pura vida, maldita muerte — parte en vivo (${e.generado_en || ''})`,
          lineaRun('Modal A100', e.runs?.modal?.[0]),
          lineaRun('Kaggle', e.runs?.kaggle?.[0]),
          `Bot: ${e.bot?.pendientes ?? 0} en cola · siguiente: ${e.bot?.siguiente?.titulo || '—'}`,
          `Keyframes: ${e.keyframes?.total ?? '—'} · Videos con QC: ${videos.length}${videos[0] ? ` · último problema: ${videos[0].problemas?.join(', ') || 'ninguno'}` : ''}`,
          `💵 ${e.costos?.nota || ''}`,
        ].join('\n');
      }
      case '/qc':
      case '/videos': {
        const qc = await ctx.qc();
        const vs = qc?.videos || [];
        if (!vs.length) return '🎬 Aún no hay videos analizados. Corre /refresh.';
        return [
          '🎬 QC del cerebro por video:',
          ...vs.map((v) => `• ${v.archivo}\n  ruido ${v.ruido_residuo_medio} · movimiento ${v.movimiento} · similitud keyframe ${v.similitud_keyframe?.diff_media ?? '—'}\n  → ${v.problemas?.length ? v.problemas.join(', ') : 'sin problemas'}${v.recomendaciones?.[0] ? `\n  Fix: ${v.recomendaciones[0]}` : ''}`),
        ].join('\n');
      }
      case '/siguiente': {
        const s = await ctx.siguiente();
        return s ? `🤖 Siguiente en cola Kaggle: ${s.titulo} (${s.guion})` : '🤖 Cola Kaggle al día.';
      }
      case '/refresh':
        return await ctx.acciones.refresh();
      case '/publicar':
        return await ctx.acciones.publicar();
      case '/despachar_kaggle':
        return await ctx.acciones.despacharKaggle();
      default:
        return `🤖 Comando no reconocido.\n${AYUDA_TELEGRAM}`;
    }
  } catch (err) {
    return `⚠️ Error ejecutando ${cmd || 'el comando'}: ${String(err.message || err).slice(0, 300)}`;
  }
}

export async function procesarUpdates(updates, { chatIdAutorizado, responder, ctx }) {
  let offset = 0;
  for (const u of updates || []) {
    offset = (u.update_id ?? offset) + 1;
    const msg = u.message;
    if (!msg?.text) continue;
    // Solo el chat del dueño: el resto se ignora en silencio.
    if (!chatIdAutorizado || String(msg.chat?.id) !== String(chatIdAutorizado)) continue;
    const reply = await ejecutarComando(msg.text, ctx);
    await responder(msg.chat.id, reply);
  }
  return offset;
}
