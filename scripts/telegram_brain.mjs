#!/usr/bin/env node
// Cerebro Telegram en GitHub Actions / local:
//   node scripts/telegram_brain.mjs --once   (un sondeo corto; lo usa el bot horario)
//   node scripts/telegram_brain.mjs --poll   (escucha continua; uso local/Studio)
// Sin credenciales (entorno o ~/.holyai0wood-telegram.json) sale con 0 sin
// romper nada. Solo responde al chat autorizado configurado.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ejecutarComando, leerCredencialesTelegram, procesarUpdates, telegramApi } from '../src/telegram.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const esPoll = args.includes('--poll');
const branch = process.env.HOLY_BRANCH
  || (spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim()
  || 'arena/d26a3883-holyai0wood';

const leerJson = (rel) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return null; }
};

function correrNodo(script, extra = []) {
  return spawnSync(process.execPath, [path.join(ROOT, script), ...extra], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000, env: process.env,
  });
}

function correrGh(argsGh) {
  return spawnSync('gh', argsGh, { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: process.env });
}

async function refrescar() {
  correrNodo('scripts/produccion_estado.mjs', ['--write']);
  spawnSync('python3', [path.join(ROOT, 'scripts/qc_video.py')], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000, env: { ...process.env, PYTHONPATH: process.env.PYTHONPATH || '' },
  });
  const e = leerJson('data/produccion/estado.json');
  const vs = e?.director?.qcVideo?.videos || [];
  return [
    '🔄 Refrescado: estado + QC de video.',
    lineaModal(e),
    ...vs.map((v) => `• ${v.archivo}: ${v.problemas?.length ? v.problemas.join(', ') : 'sin problemas'}`),
  ].filter(Boolean).join('\n');
}

function lineaModal(e) {
  const m = e?.runs?.modal?.[0];
  if (!m) return 'Modal: sin runs';
  return `Modal: ${m.estado}${m.transcurrido_min != null ? ` · ${m.transcurrido_min} min` : ''}${m.eta_restante_min ? ` · ETA ${m.eta_restante_min[0]}–${m.eta_restante_min[1]} min` : ''}`;
}

const ctx = {
  estado: async () => leerJson('data/produccion/estado.json'),
  qc: async () => leerJson('data/produccion/qc_video.json'),
  siguiente: async () => leerJson('data/produccion/estado.json')?.bot?.siguiente || null,
  acciones: {
    refresh: refrescar,
    publicar: async () => {
      const r = correrGh(['workflow', 'run', 'publicar-sitio.yml', '--ref', branch, '-f', 'motivo=telegram']);
      return r.status === 0
        ? '🌐 Publicación lanzada (GitHub Pages). Si es la primera vez, habilita Pages en Settings → Pages → GitHub Actions.'
        : `⚠️ No pude publicar: ${(r.stderr || 'gh sin acceso').split('\n')[0]}`;
    },
    despacharKaggle: async () => {
      const r = correrNodo('scripts/produccion_estado.mjs', ['--write', '--dispatch-kaggle-if-free']);
      let despachado = null;
      try { despachado = JSON.parse((r.stdout || '').trim().split('\n').pop()).despachado; } catch { /* sin salida */ }
      return despachado
        ? `🤖 Bot corrido: despaché a Kaggle → ${despachado}. Te aviso cuando salga el video.`
        : '🤖 Bot corrido: no despaché nada (slot Kaggle ocupado o cola al día). Usa /estado para ver la cola.';
    },
  },
};
// Referencia para que el linter no marque ejecutarComando como sin uso en modo import.
void ejecutarComando;

async function main() {
  const creds = leerCredencialesTelegram();
  if (!creds.token || !creds.chatId) {
    console.log(JSON.stringify({ ok: false, motivo: 'sin_credenciales_telegram' }));
    return;
  }
  const offsetFile = path.join(ROOT, 'data', 'produccion', 'telegram_offset.json');
  let offset = 0;
  try { offset = JSON.parse(fs.readFileSync(offsetFile, 'utf8')).offset || 0; } catch { /* primera vez */ }
  const responder = (chat, texto) => telegramApi(creds.token, 'sendMessage', {
    chat_id: chat, text: String(texto).slice(0, 4000),
  });

  do {
    try {
      const res = await telegramApi(creds.token, 'getUpdates', {
        offset, timeout: esPoll ? 25 : 5, allowed_updates: ['message'],
      });
      const updates = res.result || [];
      if (updates.length) {
        offset = await procesarUpdates(updates, { chatIdAutorizado: creds.chatId, responder, ctx });
        fs.mkdirSync(path.dirname(offsetFile), { recursive: true });
        fs.writeFileSync(offsetFile, JSON.stringify({ offset }) + '\n');
        console.log(JSON.stringify({ ok: true, procesados: updates.length, offset }));
      }
    } catch (err) {
      console.error(`[telegram_brain] ${String(err.message || err).split('\n')[0]}`);
      if (!esPoll) return; // en el bot horario nunca se rompe el tick por Telegram
      await new Promise((r) => setTimeout(r, 5000));
    }
  } while (esPoll);
}

main().catch((err) => {
  console.error(`[telegram_brain] ${String(err.message || err).split('\n')[0]}`);
  process.exit(esPoll ? 1 : 0);
});
