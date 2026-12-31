#!/usr/bin/env node
// Aviso a Telegram del cerebro de producción (bot @BotFather del usuario).
// Credenciales SOLO por entorno: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
// (en GitHub Actions: Secrets del repo; nunca en el código ni en logs).
// Sin credenciales no falla: imprime {ok:false,...} y sale con 0 para que
// el workflow del bot siga sin enterarse.
// Uso: node scripts/telegram_notificar.mjs [--texto="..."] [--foto=ruta.jpg] [--video=ruta.mp4]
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

let ok = true;
const foto = argDe('--foto');
const video = argDe('--video');
try {
  if (foto && fs.existsSync(foto)) {
    const form = new FormData();
    form.append('chat_id', chatId);
    form.append('caption', texto.slice(0, 1024));
    form.append('photo', new Blob([fs.readFileSync(foto)], { type: 'image/jpeg' }), path.basename(foto));
    ok = await enviar('sendPhoto', form, true);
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
