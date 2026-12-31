import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KaggleApiClient, KaggleApiError, loadKaggleToken, maskToken, normalizeNotebook, pushPayload, extraerBloqueTelemetria } from '../src/kaggle.js';
import { createServer } from '../src/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'KGAT_TEST_TOKEN_1234567890';

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}
function close(server) { return new Promise(resolve => server.close(resolve)); }

function mockKaggleApi({ onRequest = () => {}, status429Once = false } = {}) {
  const seen = [];
  let status429used = false;
  const telemetry = JSON.stringify({
    plano_id: 1, status: 'ok', estimado: { vram_peak_mb: 5674, ram_peak_mb: 11790, ms_per_frame: 294 },
    medido: { vram_peak_mb: 6000, ram_peak_mb: 12000, ms_per_frame: 300 }, preview: false,
  }) + '\n';
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    onRequest(seen[seen.length - 1]);
    const send = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.url === '/v1/security.OAuthService/IntrospectToken' && req.method === 'POST') {
      send({ active: true, username: 'teacher_user', user_id: 12345, exp: 0 });
    } else if (req.url === '/v1/kernels.KernelsApiService/ListKernels' && req.method === 'POST') {
      send({ kernels: [{ ref: 'teacher_user/holyai0wood-h3-t4-demo' }] });
    } else if (req.url === '/v1/kernels.KernelsApiService/SaveKernel' && req.method === 'POST') {
      send({ ref: `/code/${body.slug}`, url: `https://www.kaggle.com/code/${body.slug}`, version_number: 1 });
    } else if (req.url === '/v1/kernels.KernelsApiService/GetKernelSessionStatus' && req.method === 'POST') {
      if (status429Once && !status429used) {
        status429used = true;
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
        res.end(JSON.stringify({ message: 'rate limited' }));
        return;
      }
      send({ status: 'COMPLETE' });
    } else if (req.url === '/v1/kernels.KernelsApiService/ListKernelSessionOutput' && req.method === 'POST') {
      send({ log: 'ROOT=ok\n== 5 · RENDER MEDIDO ==', files: [
        { file_name: 'guion_produccion.telemetria.jsonl', url: '/output/guion_produccion.telemetria.jsonl' },
        { file_name: 'log.txt', url: '/output/log.txt' },
      ] });
    } else if (req.url === '/output/guion_produccion.telemetria.jsonl' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(telemetry);
    } else if (req.url === '/output/log.txt' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('log-real');
    } else send({ message: 'Not Found' }, 404);
  });
  return { server, seen, telemetry };
}

test('KaggleApiClient habla el protocolo POST oficial y recoge telemetria real', async () => {
  const mock = mockKaggleApi();
  const base = await listen(mock.server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-kaggle-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    assert.equal(client.hasToken, true);
    assert.equal(maskToken(TOKEN), 'KGAT_…7890');
    assert.equal(await client.inferUsername(), 'teacher_user');

    const res = await client.runAndCollect({
      slug: 'teacher_user/holyai0wood-h3-t4-demo',
      notebookPath: path.join(ROOT, 'colab', 'HOLYai0wood_H3_T4.ipynb'),
      outDir: dir, pollIntervalMs: 10,
    });
    assert.equal(res.status, 'COMPLETE');
    assert.equal(res.telemetryFound, true);
    assert.ok(res.files.includes('guion_produccion.telemetria.jsonl'));
    assert.equal(fs.readFileSync(res.telemetryPath, 'utf8'), mock.telemetry);
    assert.match(fs.readFileSync(path.join(dir, 'log.txt'), 'utf8'), /RENDER MEDIDO/);

    const post = mock.seen.filter(x => x.method === 'POST');
    assert.deepEqual(post.map(x => x.url), [
      '/v1/security.OAuthService/IntrospectToken', '/v1/kernels.KernelsApiService/SaveKernel', '/v1/kernels.KernelsApiService/GetKernelSessionStatus', '/v1/kernels.KernelsApiService/ListKernelSessionOutput',
    ]);
    assert.ok(post.every(x => x.auth === `Bearer ${TOKEN}`));
    assert.equal(post[0].body.token, TOKEN);
    const pushed = post.find(x => x.url === '/v1/kernels.KernelsApiService/SaveKernel').body;
    assert.equal(pushed.machine_shape, 'NvidiaTeslaT4');
    assert.equal(pushed.enable_gpu, true);
    assert.equal(pushed.enable_internet, true);
    assert.equal(pushed.kernel_type, 'notebook');
    assert.equal(pushed.kernel_execution_type, 'SAVE_AND_RUN_ALL');
    const nb = JSON.parse(pushed.text);
    assert.ok(nb.cells.every(c => typeof c.source === 'string'));
    assert.ok(nb.cells.every(c => c.outputs === undefined || c.outputs.length === 0));
  } finally { await close(mock.server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runAndCollect con reuseRef no crea sesion GPU nueva', async () => {
  const mock = mockKaggleApi();
  const base = await listen(mock.server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-reuse-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    const res = await client.runAndCollect({ reuseRef: '/code/teacher_user/demo', outDir: dir, pollIntervalMs: 10 });
    assert.equal(res.ref, 'teacher_user/demo');
    assert.equal(res.status, 'COMPLETE');
    assert.equal(res.telemetryFound, true);
    assert.ok(!mock.seen.some(x => x.url.includes('SaveKernel')));
  } finally { await close(mock.server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runAndCollect en ERROR adjunta la cola del log del kernel al mensaje', async () => {
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const send = data => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url.includes('GetKernelSessionStatus')) send({ status: 'ERROR' }); // sin failure_message, como en vivo
    else if (req.url.includes('ListKernelSessionOutput')) send({ log: 'Traceback: FileNotFoundError: sd-server no encontrado\n' + '[NbConvertApp] Writing __results__.html\n'.repeat(40), files: [] });
    else send({});
  });
  const base = await listen(server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-errlog-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    await assert.rejects(
      () => client.runAndCollect({ reuseRef: '/code/teacher_user/demo', outDir: dir, pollIntervalMs: 10 }),
      err => /Kaggle kernel ERROR/.test(err.message) && /sd-server no encontrado/.test(err.message),
    );
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runAndCollect en ERROR cosecha telemetria y log antes de lanzar', async () => {
  const rec = { plano_id: 1, status: 'error', preview: false, medido: { vram_peak_mb: 12605, ms_per_frame: null } };
  const log = 'salida\n=== CALIBRACION_JSONL_INICIO (copia todo hasta FIN) ===\n' + JSON.stringify(rec) + '\n=== CALIBRACION_JSONL_FIN ===\nRuntimeError: boom';
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const send = data => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url.includes('GetKernelSessionStatus')) send({ status: 'ERROR' });
    else if (req.url.includes('ListKernelSessionOutput')) send({ log, files: [] });
    else send({});
  });
  const base = await listen(server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-errharvest-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    await assert.rejects(
      () => client.runAndCollect({ reuseRef: '/code/teacher_user/demo', outDir: dir, pollIntervalMs: 10 }),
      err => err.code === 'KERNEL' && err.telemetryFound === true && /Kaggle kernel ERROR/.test(err.message),
    );
    const tel = fs.readFileSync(path.join(dir, 'guion_produccion.telemetria.jsonl'), 'utf8');
    assert.equal(JSON.parse(tel.trim()).medido.vram_peak_mb, 12605);
    assert.ok(fs.existsSync(path.join(dir, 'log.txt')));
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rescate de telemetria desde el bloque CALIBRACION_JSONL del log', async () => {
  const rec = { plano_id: 1, status: 'ok', inferencia_real: true, preview: false };
  const log = 'salida previa\n=== CALIBRACION_JSONL_INICIO (copia todo hasta FIN) ===\n'
    + JSON.stringify(rec) + '\n=== CALIBRACION_JSONL_FIN ===\nLISTO';
  assert.equal(extraerBloqueTelemetria(log), JSON.stringify(rec));
  assert.equal(extraerBloqueTelemetria('sin bloque'), '');

  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const send = data => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url.includes('GetKernelSessionStatus')) send({ status: 'COMPLETE' });
    else if (req.url.includes('ListKernelSessionOutput')) send({ log, files: [] });
    else send({});
  });
  const base = await listen(server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-rescue-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    const res = await client.runAndCollect({ reuseRef: '/code/teacher_user/demo', outDir: dir, pollIntervalMs: 10 });
    assert.equal(res.status, 'COMPLETE');
    assert.equal(res.telemetryFound, true);
    const contenido = fs.readFileSync(res.telemetryPath, 'utf8');
    assert.equal(JSON.parse(contenido.trim()).plano_id, 1);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runAndCollect espera slot GPU cuando Kaggle devuelve maximo de sesiones', async () => {
  let saves = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const send = d => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.url.includes('SaveKernel')) {
      saves++;
      if (saves === 1) { send({ error: 'Maximum batch GPU session count of 2 reached.' }); return; }
      send({ ref: `/code/${body.slug}`, version_number: 2 });
    } else if (req.url.includes('GetKernelSessionStatus')) send({ status: 'COMPLETE' });
    else if (req.url.includes('ListKernelSessionOutput')) send({
      log: 'ok', files: [{ file_name: 'guion_produccion.telemetria.jsonl', url: 'http://127.0.0.1:1/x' }],
    });
    else send({});
  });
  const base = await listen(server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-slot-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    await assert.rejects(() => client.runAndCollect({
      slug: 'teacher_user/demo', notebookPath: path.join(ROOT, 'colab', 'HOLYai0wood_H3_T4.ipynb'),
      outDir: dir, slotWaitMs: 1000, slotPollMs: 10, pollIntervalMs: 10,
    }), /ECONNRESET|fetch failed/);
    assert.equal(saves, 2);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('runAndCollect con existingRef actualiza mismo notebook sin crear uno nuevo', async () => {
  const pushes = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const send = d => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.url.includes('GetKernelSessionStatus')) send({ status: 'COMPLETE' });
    else if (req.url.endsWith('/GetKernel')) send({ metadata: { ref: 'teacher_user/demo', title: 'Demo existente' } });
    else if (req.url.includes('SaveKernel')) {
      pushes.push(body);
      if (pushes.length === 1) { send({ error: 'Maximum batch GPU session count of 2 reached.' }); return; }
      send({ ref: `/code/${body.slug}` });
    }
    else send({ log: 'ok', files: [] });
  });
  const base = await listen(server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-upd-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    const res = await client.runAndCollect({
      existingRef: 'teacher_user/demo',
      notebookPath: path.join(ROOT, 'colab', 'HOLYai0wood_H3_T4.ipynb'),
      outDir: dir, slotWaitMs: 1000, slotPollMs: 10, pollIntervalMs: 10,
    });
    assert.equal(res.ref, 'teacher_user/demo');
    assert.equal(pushes.length, 2);
    assert.ok(pushes.every(p => p.slug === 'teacher_user/demo' && p.new_title === 'Demo existente'));
    assert.ok(pushes.every(p => p.kernel_execution_type === 'SAVE_AND_RUN_ALL'));
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('KaggleApiClient reintenta 429 y no filtra el token en errores 401', async () => {
  const mock = mockKaggleApi({ status429Once: true });
  const base = await listen(mock.server);
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    const s = await client.kernelsStatus('teacher_user/demo');
    assert.equal(s.status, 'COMPLETE');
    assert.equal(mock.seen.filter(x => x.url === '/v1/kernels.KernelsApiService/GetKernelSessionStatus').length, 2);
  } finally { await close(mock.server); }

  const denied = http.createServer((req, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Invalid token' }));
  });
  const base2 = await listen(denied);
  try {
    const client = new KaggleApiClient({ baseUrl: base2, token: TOKEN, maxRetries: 0 });
    await assert.rejects(() => client.kernelsList(), err =>
      err instanceof KaggleApiError && err.code === 'AUTH' && !err.message.includes(TOKEN));
  } finally { await close(denied); }
});

test('CLI --dry-run y loadKaggleToken sin red', () => {
  const f = path.join(os.tmpdir(), `holy-token-${process.pid}.txt`);
  fs.writeFileSync(f, TOKEN + '\n', { mode: 0o600 });
  try { assert.equal(loadKaggleToken(f), TOKEN); } finally { fs.rmSync(f); }
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'kaggle_api.mjs'), 'push', '--user', 'demo',
    '--slug', 'holyai0wood-h3-t4-demo', '--dry-run'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.dry_run, true);
  assert.equal(out.endpoint, 'https://api.kaggle.com/v1/kernels.KernelsApiService/SaveKernel');
  assert.equal(out.payload.slug, 'demo/holyai0wood-h3-t4-demo');
  assert.equal(out.payload.machine_shape, 'NvidiaTeslaT4');
  assert.ok(!out.auth.includes(TOKEN));
  assert.deepEqual(pushPayload({ slug: 'u/k', text: '{}' }).kernel_type, 'notebook');
  assert.equal(typeof normalizeNotebook(path.join(ROOT, 'colab', 'HOLYai0wood_H3_T4.ipynb')), 'string');
});

test('Studio /api/kaggle/* recoge output y aplica calibracion', async () => {
  const mock = mockKaggleApi();
  const base = await listen(mock.server);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-studio-kaggle-'));
  const { server } = createServer({
    host: '127.0.0.1', port: 0, sdServerUrl: 'http://127.0.0.1:1',
    sdApiKey: '', modelDir: path.join(dataDir, 'models'), dataDir,
    allowedOrigins: [], timeoutMs: 5000,
  });
  const studioBase = await listen(server);
  const post = (p, body) => fetch(`${studioBase}${p}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, token: TOKEN, baseUrl: base }),
  });
  try {
    const st = await (await fetch(`${studioBase}/api/kaggle/token`)).json();
    assert.equal(typeof st.token_present, 'boolean');
    const pushed = await (await post('/api/kaggle/push', { user: 'teacher_user', slug: 'holyai0wood-h3-t4-demo' })).json();
    assert.equal(pushed.ref, 'teacher_user/holyai0wood-h3-t4-demo');
    const status = await (await post('/api/kaggle/status', { ref: pushed.ref })).json();
    assert.equal(status.status, 'COMPLETE');
    const collected = await (await post('/api/kaggle/collect', { ref: pushed.ref })).json();
    assert.ok(collected.files.includes('guion_produccion.telemetria.jsonl'));
    assert.equal(collected.calibracion.calibrado, true);
    assert.equal(collected.calibracion.muestras, 1);
    assert.equal(collected.calibracion.vram_scale, 1.0575);
    assert.equal((await (await fetch(`${studioBase}/api/calibracion`)).json()).muestras, 1);
  } finally { await close(server); await close(mock.server); fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('normalizeNotebook inyecta entorno HOLY_* al inicio de la celda de codigo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-envnb-'));
  try {
    const nbPath = path.join(dir, 'nb.ipynb');
    fs.writeFileSync(nbPath, JSON.stringify({
      cells: [{ cell_type: 'code', source: ['print(1)'], outputs: [{ x: 1 }], metadata: {} }],
      metadata: {}, nbformat: 4, nbformat_minor: 5,
    }));
    const salida = JSON.parse(normalizeNotebook(nbPath, { HOLY_GUION: 'guion_pura_vida.json', HOLY_MAX_PLANOS: '0' }));
    const fuente = salida.cells[0].source;
    assert.ok(fuente.startsWith('import os as _os'));
    assert.ok(fuente.includes('_os.environ["HOLY_GUION"] = "guion_pura_vida.json"'));
    assert.ok(fuente.includes('_os.environ["HOLY_MAX_PLANOS"] = "0"'));
    assert.ok(fuente.includes('print(1)'));
    assert.deepEqual(salida.cells[0].outputs, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('extraerBloqueTelemetria desenvuelve el log JSON de la API de Kaggle', () => {
  const rec = { plano_id: 9, status: 'ok', preview: false };
  const plano = 'salida\n=== CALIBRACION_JSONL_INICIO (copia todo hasta FIN) ===\n'
    + JSON.stringify(rec) + '\n=== CALIBRACION_JSONL_FIN ===\nLISTO';
  const logApi = JSON.stringify([{ stream_name: 'stdout', data: plano }]);
  assert.equal(extraerBloqueTelemetria(logApi), JSON.stringify(rec));
});
