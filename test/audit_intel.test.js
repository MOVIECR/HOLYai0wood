import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAuditLog, diagnoseAudit, measureAll } from '../src/audit_intel.js';
import { createServer } from '../src/server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Log literal pegado por el usuario tras ejecutar la celda T4 en Colab (12/2026).
const LOG_COLAB_T4 = `== A · AUDITORIA REAL DE HARDWARE (antes de asignar cualquier bloque) ==
$ nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader
Tesla T4, 15360 MiB, 580.82.07
$ free -h
total        used        free      shared  buff/cache   available
Mem:            12Gi       1.0Gi       8.9Gi       2.6Mi       3.1Gi        11Gi
Swap:             0B          0B          0B
$ df -h .
Filesystem      Size  Used Avail Use% Mounted on
overlay         113G   86M  113G   1% /
$ nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits
GPU=Tesla T4, 15360 | VRAM=15360 MB | RAM=12975 MB | DISCO_LIBRE=115238 MB
PERFIL AUTODETECTADO: local_low_vram
== 1 · REPO Y DEPENDENCIAS ==
$ git clone --branch arena/d26a3883-holyai0wood --single-branch https://github.com/MOVIECR/HOLYai0wood.git /content/HOLYai0wood
== 2 · CONTRATO + AUDITORIA DE HUELLA ANTES DE DESCARGAR PESOS ==
modelo automatico: unsloth/MiniMax-H3-GGUF:Q2_K
estimado: VRAM 3375/4096 MB | RAM 7511/16000 MB | 202 ms/frame | estado=optimo
PLANOS=6 FRAMES=1356 | estimado VRAM/RAM=3375/7511 MB | 202 ms/frame | ~4.57 min | estado=optimo | costo=$0.00
== 3 · DESCARGAR PESOS EXACTOS DEL CHECKPOINT AUDITADO ==
repo: unsloth/MiniMax-H3-GGUF | quant: Q2_K | archivos: ['minimax_h3_fl2va_pruned-Q2_K.gguf']
minimax_h3_fl2va_pruned-Q2_K.gguf: 6.72GB / 6.72GB, 195MB/s
pesos locales: /root/.cache/huggingface/hub/models--unsloth--MiniMax-H3-GGUF/snapshots/babc040eff0084465460ead58fdb8ec44296f8dd/minimax_h3_fl2va_pruned-Q2_K.gguf
== 4 · COMPILAR sd.cpp CUDA Y LEVANTAR sd-server :8368 ==
$ bash -lc command -v cmake && command -v nvcc
$ bash -lc git clone --depth 1 https://github.com/leejet/stable-diffusion.cpp.git /content/sdcpp && cmake -B /content/sdcpp/build -DSD_CUDA=ON && cmake --build /content/sdcpp/build -j
build sd.cpp rc: 1 Cloning into '/content/sdcpp'...
CMake Error: The source directory "/content/HOLYai0wood" does not appear to contain CMakeLists.txt.
Specify --help for usage, or press the help button on the CMake GUI.
== 5 · RENDER MEDIDO (estimado vs medido por plano) ==
SIN RENDER GPU REAL: no se fabrican metricas medidas.
== 6 · TELEMETRIA Y CALIBRACION ==
LISTO · pega el bloque CALIBRACION_JSONL en el chat`;

test('parseAuditLog mide TODO el hardware, contrato, descarga y error CMake literal', () => {
  const p = parseAuditLog(LOG_COLAB_T4);
  assert.equal(p.hardware.gpu_nombre, 'Tesla T4');
  assert.equal(p.hardware.driver_version, '580.82.07');
  assert.equal(p.hardware.vram_mb, 15360);
  assert.equal(p.hardware.ram_mb, 12975);
  assert.equal(p.hardware.ram_available, '11Gi');
  assert.equal(p.hardware.disco_libre_mb, 115238);
  assert.equal(p.hardware.perfil_autodetectado, 'local_low_vram');
  assert.equal(p.contrato.modelo_automatico, 'unsloth/MiniMax-H3-GGUF:Q2_K');
  assert.equal(p.contrato.vram_estimada_mb, 3375);
  assert.equal(p.contrato.ram_estimada_mb, 7511);
  assert.equal(p.contrato.ram_budget_mb, 16000);
  assert.equal(p.contrato.ms_por_frame_estimado, 202);
  assert.equal(p.contrato.planos, 6);
  assert.equal(p.contrato.frames, 1356);
  assert.equal(p.contrato.minutos_estimados, 4.57);
  assert.equal(p.contrato.costo_usd, 0);
  assert.equal(p.descarga.quant, 'Q2_K');
  assert.equal(p.descarga.tamano_descargado.valor, 6.72);
  assert.equal(p.descarga.velocidad.valor, 195);
  assert.equal(p.compilacion.rc, 1);
  assert.equal(p.compilacion.source_dir_erroneo, '/content/HOLYai0wood');
  assert.equal(p.render.sin_render_real, true);
  assert.equal(p.render.inferencia_real, false);
  assert.equal(p.render.ligandos, true);
  assert.ok(p.errores.some(e => e.includes('CMake Error')));
});

test('diagnoseAudit deduce la causa raíz y la mejora aplicable con evidencia', () => {
  const p = parseAuditLog(LOG_COLAB_T4);
  const d = diagnoseAudit(p);
  const cmake = d.find(x => x.id === 'cmake_source_dir_faltante');
  assert.ok(cmake, 'detecta falta de -S en cmake');
  assert.equal(cmake.impact_score, 10);
  assert.match(cmake.accion, /cmake -S \/content\/sdcpp -B \/content\/sdcpp\/build/);
  assert.match(cmake.causa, /cwd/);
  assert.ok(d.some(x => x.id === 'render_gpu_no_ejecutado'));
  assert.ok(d.some(x => x.id === 'pesos_reales_descargados'));
});

test('diagnoseAudit detecta clone rc=128 a /content/sdcpp ya existente', () => {
  const log = `GPU=Tesla T4, 15360 | VRAM=15360 MB | RAM=12975 MB | DISCO_LIBRE=108414 MB
PERFIL AUTODETECTADO: local_low_vram
$ bash -lc git clone --depth 1 https://github.com/leejet/stable-diffusion.cpp.git /content/sdcpp && cmake -B /content/sdcpp/build -DSD_CUDA=ON && cmake --build /content/sdcpp/build -j
build sd.cpp rc: 128 fatal: destination path '/content/sdcpp' already exists and is not an empty directory.
SIN RENDER GPU REAL: no se fabrican metricas medidas.`;
  const p = parseAuditLog(log);
  assert.equal(p.hardware.disco_libre_mb, 108414);
  assert.equal(p.compilacion.rc, 128);
  const d = diagnoseAudit(p);
  assert.ok(d.some(x => x.id === 'sdcpp_clone_destino_existente' && x.impact_score === 10));
  const cell = fs.readFileSync(path.join(ROOT, 'colab', 'REPARAR_Y_RENDER_T4.py'), 'utf8');
  assert.match(cell, /shutil\.rmtree\(build, ignore_errors=True\)/);
  assert.match(cell, /cmake -S /);
  assert.match(cell, /local_files_only=False|glob\.glob|hf_hub_download/);
});

test('diagnoseAudit detecta sesión Colab sin acelerador (nvidia-smi ausente)', () => {
  const log = `HOLYai0wood CELDA v3.1 · cmake -S · ultra gore color
$ git clone --branch arena/d26a3883-holyai0wood --single-branch https://github.com/MOVIECR/HOLYai0wood.git /content/HOLYai0wood
$ nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits
---------------------------------------------------------------------------
FileNotFoundError                         Traceback (most recent call last)
FileNotFoundError: [Errno 2] No such file or directory: 'nvidia-smi'`;
  const d = diagnoseAudit(parseAuditLog(log));
  const g = d.find(x => x.id === 'colab_sin_acelerador_gpu');
  assert.ok(g, 'detecta falta de GPU');
  assert.equal(g.impact_score, 10);
  assert.match(g.accion, /T4 GPU/);
  const cell = fs.readFileSync(path.join(ROOT, 'colab', 'CELL_COPY_PASTE_T4.py'), 'utf8');
  assert.match(cell, /SIN GPU EN ESTA SESION DE COLAB/);
  assert.match(cell, /v4\.0/);
  assert.match(cell, /--diffusion-model/);
  assert.match(cell, /cuda12\.zip/, 'binario precompilado sin compilar');
  assert.match(cell, /--params-backend/, '25,6 GB de pesos con 12,7 GB RAM');
});

test('diagnoseAudit detecta submodulos ggml/CUTLASS faltantes tras clone --depth 1', () => {
  const log = `HOLYai0wood CELDA v3.1 · cmake -S · ultra gore color
PLANOS=6 FRAMES=1356 | estimado VRAM/RAM=3375/7511 MB | 202 ms/frame | optimo
Warning: You are sending unauthenticated requests to the HF Hub.
minimax_h3_fl2va_pruned-Q2_K.gguf: 6.72GB / 6.72GB, 119MB/s
$ git clone --depth 1 https://github.com/leejet/stable-diffusion.cpp.git /content/sdcpp
$ bash -lc cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON && cmake --build /content/sdcpp/build -j2
build sd.cpp rc: 1 -- Use CUDA as backend stable-diffusion
CMake Error at cmake/ggml.cmake:5 (add_subdirectory):
  The source directory /content/sdcpp/ggml does not contain a CMakeLists.txt file.
CMake Error at cmake/cutlass.cmake:14 (message):
  CUTLASS headers not found at /content/sdcpp/thirdparty/cutlass.`;
  const d = diagnoseAudit(parseAuditLog(log));
  const sm = d.find(x => x.id === 'sdcpp_submodulos_faltantes');
  assert.ok(sm, 'detecta submodulos faltantes');
  assert.equal(sm.impact_score, 10);
  assert.match(sm.accion, /submodule update --init --recursive --depth 1 ggml/);
  assert.match(sm.accion, /-DSD_CUDA_CUTLASS_PATH=/);
  const cell = fs.readFileSync(path.join(ROOT, 'colab', 'CELL_COPY_PASTE_T4.py'), 'utf8');
  assert.match(cell, /v4\.0/);
  assert.match(cell, /--diffusion-model/);
  assert.match(cell, /cuda12\.zip/, 'binario precompilado sin compilar');
  assert.match(cell, /--params-backend/, '25,6 GB de pesos con 12,7 GB RAM');
  assert.match(cell, /-DSD_SERVER_BUILD_FRONTEND=OFF/);
});

test('diagnoseAudit detecta contexto MiniMax-H3 incompleto (falta LLM o VAE)', () => {
  const log = `HOLYai0wood CELDA v3.3 · cmake -S · submodulos ggml · ultra gore color
$ /content/sdcpp/build/bin/sd-server -m minimax_h3_fl2va_pruned-Q2_K.gguf ...
E   Startup model validation failed: Unknown
sd-server listo: False`;
  const d = diagnoseAudit(parseAuditLog(log));
  const h3 = d.find(x => x.id === 'minimax_h3_componentes_faltantes');
  assert.ok(h3, 'detecta 4 componentes requeridos');
  assert.equal(h3.impact_score, 10);
  assert.match(h3.accion, /qwen3vl_32b_minimax_h3-Q2_K_M\.gguf/);
});

test('parseAuditLog conserva build sd.cpp rc: 0 (cero no es null) y diagnostica sd-server sin arrancar', () => {
  const log = `HOLYai0wood CELDA v3.3 · cmake -S · submodulos ggml · ultra gore color
build sd.cpp rc: 0 ED=false]" at line 788 of /content/sdcpp/src/core/cuda/sage_kernels.cuh
$ curl -s -m 1 http://127.0.0.1:8368/sdcpp/v1/capabilities
sd-server listo: False | pid: 42746
AssertionError: revisa /content/sd_server.log`;
  const p = parseAuditLog(log);
  assert.equal(p.compilacion.rc, 0);
  const d = diagnoseAudit(p).find(x => x.id === 'sd_server_no_arranca');
  assert.ok(d, 'detecta build OK pero servidor caído');
  assert.equal(d.impact_score, 10);
  assert.match(d.accion, /--params-backend disk/);
});

test('diagnoseAudit distingue cuota GPU agotada de Colab (externo, no bug del cuaderno)', () => {
  const log = `Cannot connect to GPU backend
You cannot currently connect to a GPU due to usage limits in Colab.
Learn more: https://research.google.com/colaboratory/faq.html#usage-limits`;
  const d = diagnoseAudit(parseAuditLog(log));
  const q = d.find(x => x.id === 'colab_cuota_gpu_agotada');
  assert.ok(q, 'detecta límite de cuota');
  assert.equal(q.impact_score, 10);
  assert.match(q.accion, /Kaggle T4x2/);
  assert.doesNotMatch(q.accion, /recompilar/);
});

test('measureAll mide entorno real, corto a todo color ultra gore y contrato de 6 planos', () => {
  const m = measureAll();
  assert.ok(m.entorno_local.nucleos >= 1);
  assert.ok(m.entorno_local.ram_total_mb > 0);
  assert.ok(m.entorno_local.disco_libre_mb > 0);
  assert.equal(m.entorno_local.gpu_local, false);
  assert.equal(m.corto.existe, true);
  assert.equal(m.corto.blanco_y_negro, false);
  assert.equal(m.corto.ultra_gore, true);
  assert.equal(m.corto.estilo, 'ultra_gore_color');
  assert.ok(m.corto.bytes > 1000000);
  assert.equal(m.contrato.planos, 6);
  assert.equal(m.evidencia.calibrado, true); // calibracion REAL de Kaggle (10 muestras)
  assert.ok(m.evidencia.muestras_calibracion >= 10);
  assert.equal(m.evidencia.cpu_telemetry_inferencia_real, 0);
});

test('La celda GPU corregida incluye cmake -S y el contrato excluye blanco y negro', () => {
  const cell = fs.readFileSync(path.join(ROOT, 'kaggle', 'ONE_CELL.py'), 'utf8');
  assert.match(cell, /cmake -S /);
  assert.doesNotMatch(cell, /&& cmake -B \{build\}\/build/);
  assert.match(cell, /ultra gore a todo color/);
  assert.match(cell, /sin blanco y negro/);
  const nb = JSON.parse(fs.readFileSync(path.join(ROOT, 'colab', 'HOLYai0wood_H3_T4.ipynb'), 'utf8'));
  assert.equal(nb.cells[1].source.join(''), cell);
});

test('Studio expone vídeo con Range, diff del guion y auditoría dry-run sin contaminar calibración', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holyai0wood-audit-'));
  const instance = createServer({
    port: 0, host: '127.0.0.1', dataDir,
    sdServerUrl: 'http://127.0.0.1:1', sdApiKey: '', modelDir: path.join(dataDir, 'models'),
  });
  await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${instance.server.address().port}`;
  try {
    const r = await fetch(`${base}/api/demo/video`, { headers: { Range: 'bytes=0-1023' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-type'), 'video/mp4');
    assert.equal((await r.arrayBuffer()).byteLength, 1024);

    const diff = await (await fetch(`${base}/api/demo/script-diff`)).json();
    assert.equal(diff.planos, 6);
    assert.equal(diff.blanco_y_negro, false);
    assert.equal(diff.ultra_gore, true);
    assert.ok(diff.cambios.some(c => c.campo.includes('cmake')));
    assert.ok(diff.cambios.some(c => c.ahora.includes('ultra gore')));

    const calibAntes = fs.readFileSync(path.join(ROOT, 'data', 'calibracion.json'), 'utf8');
    const audit = await (await fetch(`${base}/api/cognitive/audit`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ log: LOG_COLAB_T4, dry_run: true }),
    })).json();
    assert.equal(audit.dry_run, true);
    assert.ok(audit.diagnosticos.some(d => d.id === 'cmake_source_dir_faltante'));
    assert.equal(audit.mediciones.evidencia.calibrado, true);
    // el dry-run no contamina la calibracion real: el archivo queda intacto
    assert.equal(fs.readFileSync(path.join(ROOT, 'data', 'calibracion.json'), 'utf8'), calibAntes);

    const repair = await (await fetch(`${base}/api/cognitive/repair-cell`)).json();
    assert.match(repair.celda, /cmake -S /);
    assert.ok(repair.corrige.length >= 2);
    assert.equal(repair.notebook, 'colab/HOLYai0wood_H3_T4.ipynb');

    const cog = await (await fetch(`${base}/api/cognitive`)).json();
    assert.ok(cog.mediciones.corto.ultra_gore);
    assert.ok(Array.isArray(cog.memoria_top));
  } finally {
    instance.server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
