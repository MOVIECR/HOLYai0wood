#!/usr/bin/env node
// HOLYai0wood · Herramienta CLI para Kaggle Public API ($0)
// Uso: node scripts/kaggle_api.mjs <whoami|list|push|status|output|run> [opciones]
// Token: ~/.kaggle/access_token o KAGGLE_API_TOKEN (nunca se imprime).

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  KaggleApiClient, KaggleApiError, extraerBloqueTelemetria, loadKaggleToken, maskToken, normalizeNotebook, pushPayload,
} from '../src/kaggle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      opts[key] = next && !next.startsWith('--') ? argv[++i] : true;
    } else opts._.push(a);
  }
  return opts;
}

function out(data) { console.log(JSON.stringify(data, null, 2)); }

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cmd = String(opts._[0] || 'help').toLowerCase();
  const token = loadKaggleToken();
  const baseUrl = opts.base || process.env.KAGGLE_API_BASE || 'https://api.kaggle.com';
  // Kaggle: por defecto el cuaderno Kaggle (no el de Colab, con rutas /content).
  const notebook = path.resolve(opts.notebook || path.join(ROOT, 'kaggle', 'holyai0wood_h3_t4.ipynb'));
  const suffix = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 12);
  const slug = opts.slug || `holyai0wood-t4-${suffix}`;
  const title = opts.title || `HOLYai0wood Studio · T4x2 · ${suffix}`;
  // `--update` sin valor (parseArgs lo deja en true) = kernel existente por defecto.
  const DEFAULT_KAGGLE_REF = 'andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2';
  const existingRef = opts.update === true ? DEFAULT_KAGGLE_REF
    : (typeof opts.update === 'string' ? opts.update : '');

  if (cmd === 'help' || cmd === '--help') {
    console.log(`HOLYai0wood Studio · Kaggle API Tool
  whoami                       Verifica token e infiere usuario
  list [--user U]              Lista kernels
  push --user U [--slug S]     Sube y ejecuta el notebook en T4x2
  status <usuario/slug>        Consulta estado del kernel
  output <usuario/slug>        Descarga telemetria y log
  run --update [usuario/slug]  Actualiza kernel existente (default: andreyrojas/…) + espera + descarga
  run --user U [--wait-min M]  Push + espera + descarga + calibracion
  --dry-run                    Imprime el payload exacto sin red
  --base URL                   Override de la API (tests locales)
Token: ${maskToken(token) || 'AUSENTE (~/.kaggle/access_token)'}`);
    return 0;
  }

  if (opts['dry-run']) {
    const targetSlug = existingRef || (opts.user ? `${opts.user}/${slug}` : slug);
    const payload = pushPayload({ slug: targetSlug, text: normalizeNotebook(notebook) });
    const textBytes = payload.text.length;
    out({ dry_run: true, endpoint: `${baseUrl}/v1/kernels.KernelsApiService/SaveKernel`,
      auth: `Bearer ${maskToken(token) || '<token>'}`,
      modo: existingRef ? 'update_existing' : 'push_new',
      kernel_ref: targetSlug,
      notebook: path.relative(ROOT, notebook),
      payload: { ...payload, text: `<${textBytes} bytes de notebook>` } });
    return 0;
  }

  const client = new KaggleApiClient({ baseUrl, token });
  if (cmd === 'whoami') {
    const user = await client.inferUsername();
    out({ token: maskToken(token), usuario: user || null, api_base: baseUrl });
    return 0;
  }
  if (cmd === 'list') {
    out(await client.kernelsList({ user: opts.user || '', search: opts.search || '', group: opts.mine ? 'my' : '' }));
    return 0;
  }
  if (cmd === 'push') {
    if (!opts.user) throw new KaggleApiError('Indica --user <tu_usuario_de_kaggle>');
    out(await client.kernelsPush({ slug: `${opts.user}/${slug}`, title, text: normalizeNotebook(notebook) }));
    return 0;
  }
  if (cmd === 'status') {
    if (!opts._[1]) throw new KaggleApiError('Indica status <usuario/slug>');
    out(await client.kernelsStatus(opts._[1]));
    return 0;
  }
  if (cmd === 'quota') {
    out(await client.request('/v1/kernels.KernelsApiService/GetAcceleratorQuotaStatistics', {}));
    return 0;
  }
  if (cmd === 'get') {
    if (!opts._[1]) throw new KaggleApiError('Indica get <usuario/slug>');
    out(await client.getKernel(opts._[1]));
    return 0;
  }
  if (cmd === 'output') {
    if (!opts._[1]) throw new KaggleApiError('Indica output <usuario/slug>');
    const ref = opts._[1];
    const dir = path.resolve(opts.out || path.join(ROOT, 'data', 'kaggle_real'));
    const data = await client.kernelsOutput(ref);
    fs.mkdirSync(dir, { recursive: true });
    if (data.log) fs.writeFileSync(path.join(dir, 'log.txt'), data.log, 'utf8');
    const files = [];
    for (const f of data.files || []) {
      if (!f?.url || !f?.file_name) continue;
      const name = path.basename(f.file_name);
      const bytes = await client.downloadOutput(f.url, { authenticated: f.url.startsWith(baseUrl) });
      fs.writeFileSync(path.join(dir, name), bytes);
      files.push(name);
    }
    const telPath = path.join(dir, 'guion_produccion.telemetria.jsonl');
    if (!fs.existsSync(telPath) && data.log) {
      const bloque = extraerBloqueTelemetria(data.log);
      if (bloque) {
        fs.writeFileSync(telPath, bloque.endsWith('\n') ? bloque : bloque + '\n', 'utf8');
        files.push('guion_produccion.telemetria.jsonl (rescatada del log)');
      }
    }
    out({ ref, files, log: data.log || '', dir });
    return 0;
  }
  if (cmd === 'run') {
    if (!opts.ref && !opts.user && !opts.update) {
      throw new KaggleApiError('Indica --user <tu_usuario_de_kaggle>, --ref <usuario/slug> o --update <usuario/slug>');
    }
    const dir = path.resolve(opts.out || path.join(ROOT, 'data', 'kaggle_real'));
    const env = {};
    if (opts.guion) env.HOLY_GUION = String(opts.guion);
    const maxPlanosOpt = opts['max-planos'];
    env.HOLY_MAX_PLANOS = (maxPlanosOpt === undefined || maxPlanosOpt === true || maxPlanosOpt === '') ? '1' : String(maxPlanosOpt);
    if (opts['timeout-s']) env.HOLY_SDCPP_TIMEOUT_S = String(opts['timeout-s']);
    const res = await client.runAndCollect({
      slug: opts.user ? `${opts.user}/${slug}` : '', title, notebookPath: notebook, outDir: dir,
      reuseRef: opts.ref || '',
      existingRef,
      env,
      slotWaitMs: Math.max(0, Number(opts['slot-wait-min']) || 0) * 60 * 1000,
      maxWaitMs: Math.max(1, Number(opts['wait-min']) || 90) * 60 * 1000,
      pollIntervalMs: Math.max(2, Number(opts['poll-sec']) || 30) * 1000,
      onProgress: p => console.error(`[kaggle] ${JSON.stringify(p)}`),
    });
    let calibracion = null;
    if (res.telemetryFound) {
      const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'receive_telemetry.py'),
        '--inputs', res.telemetryPath], { cwd: ROOT, encoding: 'utf8' });
      try { calibracion = JSON.parse(r.stdout); } catch { calibracion = { error: r.stderr.trim() }; }
    }
    out({ ...res, calibracion });
    return 0;
  }
  throw new KaggleApiError(`Comando desconocido: ${cmd}`);
}

main().catch(err => {
  console.error(JSON.stringify({ error: err.message, code: err.code || 'API_ERROR', status: err.status || null, telemetryPath: err.telemetryPath || null, telemetryFound: err.telemetryFound ?? null }));
  process.exit(1);
});
