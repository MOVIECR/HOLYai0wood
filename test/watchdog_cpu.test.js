import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KaggleApiClient } from '../src/kaggle.js';
import { GpuWatchdog } from '../src/watchdog.js';
import { listBackends, detectLocalCompute } from '../src/compute_registry.js';
import { buildCpuPlan, ESPECIALISTAS } from '../src/cpu_orchestrator.js';
import { calibrateRecords, parseTelemetryJsonl } from '../src/calibrate.js';
import { createServer } from '../src/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'KGAT_TEST_TOKEN_1234567890';

function listen(server) {
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));
}
function close(server) { return new Promise(r => server.close(r)); }

test('Cerebro Vigía detecta sesiones ocupadas y lanza cuando se libera GPU', async () => {
  let saves = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const send = d => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.url.includes('GetAcceleratorQuotaStatistics')) send({ quotaRefreshTime: '2027-01-02T00:00:00Z', gpuQuota: { timeUsed: '0s' } });
    else if (req.url.includes('GetKernel') && !req.url.includes('Session')) send({ metadata: { ref: 'u/demo', title: 'Demo' } });
    else if (req.url.includes('SaveKernel')) {
      saves++;
      if (saves === 1) { send({ error: 'Maximum batch GPU session count of 2 reached.' }); return; }
      send({ ref: '/code/u/demo' });
    } else if (req.url.includes('GetKernelSessionStatus')) send({ status: 'COMPLETE' });
    else if (req.url.includes('ListKernelSessionOutput')) send({ log: 'ok', files: [] });
    else send({});
  });
  const base = await listen(server);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-watch-'));
  try {
    const client = new KaggleApiClient({ baseUrl: base, token: TOKEN, timeoutMs: 5000 });
    const stateFile = path.join(dir, 'watchdog.json');
    const wd = new GpuWatchdog({ kaggle: client, stateFile, existingRef: 'u/demo' });
    const q = await wd.check({ launch: false });
    assert.equal(q.estado, 'sin_sesion_gpu');
    assert.equal(q.cuota.gpuQuota.timeUsed, '0s');
    const busy = await wd.check({ launch: true });
    assert.equal(busy.estado, 'sesiones_gpu_ocupadas');
    assert.equal(busy.gpu_disponible, false);
    const ok = await wd.check({ launch: true });
    assert.equal(ok.estado, 'gpu_ejecutada');
    assert.equal(ok.gpu_disponible, true);
    assert.equal(ok.lanzado, true);
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).lanzado, true);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Orquesta CPU sin GPU: benchmark real, 4 profesionales y gate 12 h honesto', () => {
  const backends = listBackends({});
  assert.ok(backends.some(b => b.id === 'colab_cpu_12h' && b.max_hours === 12 && b.cost_usd === 0));
  assert.ok(backends.some(b => b.id === 'kaggle_t4'));
  assert.ok(backends.some(b => b.id === 'hf_zerogpu' && b.token_configurado === false));
  assert.equal(detectLocalCompute().gpu_disponible, false);
  assert.equal(ESPECIALISTAS.length, 4);

  const r = spawnSync('python3', ['python/cpu_benchmark.py', '--out', 'data/cpu_benchmark.json'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const bench = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cpu_benchmark.json'), 'utf8'));
  assert.ok(bench.modo.startsWith('concept_frames_'));
  assert.equal(bench.inferencia_real, false);
  assert.ok(bench.ms_por_frame_medido > 0);
  assert.ok(bench.frames_viables_en_presupuesto > 0);

  const plan = buildCpuPlan({ benchmark: bench, horas: 12 });
  assert.equal(plan.cerebro, 'orquestador_cpu');
  assert.equal(plan.profesionales.length, 4);
  assert.equal(plan.etapas.length, 6);
  assert.equal(plan.decision.modo_entrega, 'storyboard_concept_frames_y_paquete_gpu');
  assert.equal(plan.presupuesto_usd, 0);
  assert.equal(plan.vigia_gpu.archivo, 'src/watchdog.js');
});

test('Telemetría CPU concept NO contamina calibración GPU', () => {
  const lines = [
    { plano_id: 1, status: 'ok_cpu_concept', estimado: { vram_peak_mb: 3263, ms_per_frame: 408 },
      medido: { vram_peak_mb: null, ms_per_frame: 42 }, inferencia_real: false, preview: false },
    { plano_id: 2, status: 'ok', estimado: { vram_peak_mb: 5674, ms_per_frame: 294 },
      medido: { vram_peak_mb: 6000, ms_per_frame: 300 }, preview: false },
  ].map(x => JSON.stringify(x)).join('\n');
  const { result, por_plano } = calibrateRecords(parseTelemetryJsonl(lines));
  assert.equal(result.calibrado, true);
  assert.equal(result.muestras, 1);
  assert.equal(result.vram_scale, 1.0575);
  assert.equal(por_plano[0].concept_cpu, true);
});

test('Studio /api/computo, /api/watchdog/probe y /api/cpu-orchestrate', async () => {
  const mock = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.includes('GetAcceleratorQuotaStatistics')) res.end(JSON.stringify({ gpuQuota: { timeUsed: '0s' } }));
    else res.end(JSON.stringify({}));
  });
  const base = await listen(mock);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-cpu-studio-'));
  const { server } = createServer({
    host: '127.0.0.1', port: 0, sdServerUrl: 'http://127.0.0.1:1',
    sdApiKey: '', modelDir: path.join(dataDir, 'models'), dataDir,
    allowedOrigins: [], timeoutMs: 5000,
  });
  const studio = await listen(server);
  try {
    const comp = await (await fetch(`${studio}/api/computo`)).json();
    assert.equal(comp.activo, 'colab_cpu_12h');
    assert.ok(comp.backends.some(b => b.id === 'colab_cpu_12h' && b.max_hours === 12));
    const wd = await (await fetch(`${studio}/api/watchdog/probe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: TOKEN, baseUrl: base }),
    })).json();
    assert.equal(wd.estado, 'sin_sesion_gpu');
    const cpu = await (await fetch(`${studio}/api/cpu-orchestrate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).json();
    assert.equal(cpu.cerebro, 'orquestador_cpu');
    assert.equal(cpu.benchmark.inferencia_real, false);
    assert.equal(cpu.presupuesto_usd, 0);
  } finally { await close(server); await close(mock); fs.rmSync(dataDir, { recursive: true, force: true }); }
});
