#!/usr/bin/env node
// HOLYai0wood Studio · Cerebro Vigía GPU
// Observa Kaggle hasta que se libere un slot T4 y lanza el render automáticamente.
// Uso: bash scripts/kaggle-env.sh node scripts/watchdog.mjs [--interval-sec 300] [--max-hours 12]
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KaggleApiClient, loadKaggleToken, maskToken } from '../src/kaggle.js';
import { GpuWatchdog } from '../src/watchdog.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, def = '') => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : def;
};
const flag = k => process.argv.includes(`--${k}`);

const token = loadKaggleToken();
const client = new KaggleApiClient({ token });
const stateFile = path.resolve(ROOT, arg('state', 'data/watchdog.json'));
const update = arg('update', 'andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2');
const onGpuCmd = arg('on-gpu', '');

if (!token) {
  console.log(JSON.stringify({ error: 'Falta KAGGLE_API_TOKEN (~/.kaggle/access_token)' }));
  process.exit(1);
}
console.log(`[vigía] token=${maskToken(token)} | kernel=${update} | estado=${stateFile}`);

const watchdog = new GpuWatchdog({
  kaggle: client, stateFile, existingRef: update,
  onGpu: onGpuCmd ? async () => {
    const r = spawnSync('bash', ['-lc', onGpuCmd], { cwd: ROOT, stdio: 'inherit' });
    if (r.status) throw new Error(`on-gpu falló con código ${r.status}`);
  } : null,
});

if (flag('once')) {
  const s = await watchdog.check({ launch: !flag('probe-only') });
  console.log(JSON.stringify(s, null, 2));
  process.exit(s.gpu_disponible ? 0 : 2);
}

const intervalMs = Math.max(30, Number(arg('interval-sec', '300'))) * 1000;
const maxHours = Math.max(0.1, Number(arg('max-hours', '12')));
const final = await watchdog.watchLoop({ intervalMs, maxHours });
console.log(JSON.stringify(final, null, 2));
process.exit(final.gpu_disponible ? 0 : 2);
