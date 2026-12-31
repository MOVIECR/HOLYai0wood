import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  TRABAS, trabaPorId, elegirPlan, sondarRed, diagnosticar, investigarGithub,
  informeCierre, registrarHallazgos, CEREBRO_WORKAROUND,
} from '../src/workaround_brain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('catálogo de trabas: cada una con Plan A, B y C y herramientas reales del repo', () => {
  assert.ok(TRABAS.length >= 5);
  const ids = TRABAS.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of TRABAS) {
    assert.deepEqual(t.planes.map(p => p.letra), ['A', 'B', 'C'], t.id);
    for (const p of t.planes) {
      assert.ok(p.nombre && p.herramienta && p.accion, `${t.id}/${p.letra}`);
    }
  }
  assert.equal(CEREBRO_WORKAROUND.autonomia, 'acotada');
  assert.ok(CEREBRO_WORKAROUND.limites.some(l => l.includes('presupuesto_usado_usd = 0')));
});

test('libre albedrío acotado: elige A con salida, B con relevo gh, C sin nada', () => {
  const t = trabaPorId('egress_sandbox_bloqueado');
  assert.equal(elegirPlan(t, { egressKaggleOk: true, ghDisponible: true }).letra, 'A');
  assert.equal(elegirPlan(t, { egressKaggleOk: false, ghDisponible: true }).letra, 'B');
  assert.equal(elegirPlan(t, { egressKaggleOk: false, ghDisponible: false }).letra, 'C');
  assert.equal(elegirPlan(null, {}), null);
});

test('diagnóstico con sondas mock: kaggle caído + gh disponible → traba activa con Plan B', async () => {
  const fetchMock = async url => {
    if (String(url).includes('github')) return { ok: true, status: 200 };
    const err = new TypeError('fetch failed');
    err.cause = { code: 'ECONNRESET' };
    throw err;
  };
  const sondas = await sondarRed({ fetchImpl: fetchMock });
  assert.ok(sondas.find(s => s.host === 'api.github.com').ok);
  const kaggle = sondas.find(s => s.host === 'api.kaggle.com');
  assert.equal(kaggle.ok, false);
  assert.match(kaggle.error, /ECONNRESET/);

  const d = diagnosticar({ sondas, ghDisponible: true, sesionesKaggle: 0, cuotaColab: 'agotada' });
  const egress = d.hallazgos.find(h => h.traba_id === 'egress_sandbox_bloqueado');
  assert.equal(egress.estado, 'activa');
  assert.equal(egress.plan_elegido.letra, 'B');
  assert.equal(d.hallazgos.find(h => h.traba_id === 'kaggle_sesiones_gpu_ocupadas').estado, 'sin_sintoma');
  assert.equal(d.hallazgos.find(h => h.traba_id === 'colab_cuota_gpu_agotada').estado, 'activa');
});

test('informe de cierre: secciones APARECIO/APLICAMOS/QUEDA con evidencia y plan', () => {
  const t = trabaPorId('egress_sandbox_bloqueado');
  const informe = informeCierre({
    hallazgos: [{
      traba_id: t.id, titulo: t.titulo, estado: 'activa',
      evidencia: 'api.kaggle.com=FALLA ECONNRESET', plan_elegido: t.planes[1],
    }],
    aplicado: ['Plan B lanzado: run 123'],
    fecha: '2026-12-28T00:00:00.000Z',
  });
  assert.match(informe, /APARECIÓ \(1 trabas activas\)/);
  assert.match(informe, /egress_sandbox_bloqueado/);
  assert.match(informe, /APLICAMOS \(1\)/);
  assert.match(informe, /Plan B lanzado/);
  assert.match(informe, /QUEDA:/);
  assert.match(informe, /gh workflow run run-kaggle\.yml/);
});

test('investigación GitHub: parsea issues y captura errores sin lanzar', async () => {
  const ok = await investigarGithub({
    fetchImpl: async () => ({
      json: async () => ({
        total_count: 7,
        items: [{ title: 'Add cancel endpoint', html_url: 'https://github.com/x/y/issues/1', state: 'open' }],
      }),
    }),
    consultas: [{ q: 'repo:Kaggle/kaggle-cli cancel', etiqueta: 'test' }],
  });
  assert.equal(ok[0].total, 7);
  assert.equal(ok[0].items[0].titulo, 'Add cancel endpoint');

  const mal = await investigarGithub({
    fetchImpl: async () => { throw new Error('socket hang up'); },
    consultas: [{ q: 'x', etiqueta: 'test' }],
    curlImpl: () => null,
  });
  assert.equal(mal[0].total, null);
  assert.ok(mal[0].error);

  // Workaround TLS: si fetch falla por certificado, curl rescata la consulta.
  const certErr = new TypeError('fetch failed');
  certErr.cause = { code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' };
  const viaCurl = await investigarGithub({
    fetchImpl: async () => { throw certErr; },
    consultas: [{ q: 'y', etiqueta: 'test' }],
    curlImpl: () => ({ total_count: 3, items: [{ title: 'T', html_url: 'https://github.com/a/b/issues/2', state: 'closed' }] }),
  });
  assert.equal(viaCurl[0].total, 3);
  assert.equal(viaCurl[0].via, 'curl (fallback TLS)');
});

test('memoria: registra la traba activa una sola vez (deduplicado TSV)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-wb-'));
  const file = path.join(dir, 'memoria.tsv');
  const t = trabaPorId('egress_sandbox_bloqueado');
  const hallazgos = [{
    traba_id: t.id, estado: 'activa', evidencia: 'x', plan_elegido: t.planes[1],
  }];
  const r1 = registrarHallazgos(hallazgos, { file });
  assert.equal(r1[0].added, true);
  const r2 = registrarHallazgos(hallazgos, { file });
  assert.equal(r2[0].added, false);
  const contenido = fs.readFileSync(file, 'utf8');
  assert.match(contenido, /workaround\|egress_sandbox_bloqueado => Plan B/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CLI --help del Cerebro Workaround responde sin red', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'workaround_brain.mjs'), '--help'],
    { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Cerebro Workaround/);
  assert.match(r.stdout, /--launch/);
});
