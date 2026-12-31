import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  PROYECTO, MEMORIA_TSV, BIBLIA, addMemory, readMemory, topMemory, scoreMemory,
  createReputations, trustScore, reinforce, sampleBeta, PageHinkley,
  scoutImprovements, formatIteration, runIteration,
} from '../src/cognitive_brain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Biblia y contrato: guion_produccion.json fijado como primer guion', () => {
  assert.equal(PROYECTO.obra, 'Romero en ruinas');
  const biblia = fs.readFileSync(BIBLIA, 'utf8');
  assert.match(biblia, /guion_produccion\.json/);
  assert.match(biblia, /inferencia_real/);
  assert.match(biblia, /\$0/);
});

test('Memoria TSV persiste, deduplica y ordena por impacto', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'holy-mem-')), 'memoria.tsv');
  const r1 = addMemory({ contexto: 'gpu', regla: 'A => B', impact_score: 7, file });
  const r2 = addMemory({ contexto: 'gpu', regla: 'A => B', impact_score: 7, file });
  addMemory({ contexto: 'gpu', regla: 'C => D | inyectado\nmalicioso', impact_score: 9, file });
  assert.equal(r1.added, true);
  assert.equal(r2.added, false);
  assert.equal(readMemory(file).length, 2);
  assert.equal(topMemory(1, file)[0].impact_score, 9);
  assert.equal(scoreMemory('gpu', file), 16);
  assert.ok(!fs.readFileSync(file, 'utf8').includes('\nmalicioso'));
});

test('Thompson Sampling y RLAIF actualizan reputaciones', () => {
  const reps = createReputations();
  const antes = trustScore(reps.auditor_tecnico);
  const r = reinforce(reps, 'auditor_tecnico', 1);
  assert.ok(r.trust > antes);
  for (let i = 0; i < 50; i++) {
    const s = sampleBeta(reps.colab_t4);
    assert.ok(s >= 0 && s <= 1);
  }
});

test('Page-Hinkley detecta drift en series de mediciones', () => {
  const ph = new PageHinkley({ delta: 0.5, lambda: 5, threshold: 6 });
  let alarm = false;
  for (let i = 0; i < 40; i++) alarm = ph.update(3).alarm || alarm;
  assert.equal(alarm, true);
});

test('Scouting lee evidencia real y no inventa calibración', () => {
  const out = scoutImprovements();
  assert.equal(out.proyecto.obra, 'Romero en ruinas');
  assert.ok(!out.mejoras.some(m => m.id === 'calibracion_gpu_pendiente')); // ya medida en Kaggle: no repetir
  assert.match(out.human_needed, /Ninguna acción física pendiente/);
  assert.ok(out.learned.length > 0);
});

test('Formato [ITERATION_ID] cumple el protocolo X-RAY', () => {
  const block = formatIteration('ITER_TEST_001', {
    learned: ['evidencia'], applied: ['accion'], next_auto_step: 'siguiente',
    memory_commit: ['tsv'], human_needed: 'ninguna',
  });
  assert.ok(block.startsWith('[ITER_TEST_001]\n'));
  for (const k of ['- LEARNED ', '- APPLIED ', '- NEXT_AUTO_STEP ', '- MEMORY_COMMIT (TSV) ', '- HUMAN_NEEDED ']) {
    assert.ok(block.includes(k), `falta ${k}`);
  }
});

test('runIteration escribe estado JSON y memoria TSV', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-iter-'));
  const mem = path.join(dir, 'memoria.tsv'), out = path.join(dir, 'state.json');
  const res = runIteration({ id: 'ITER_HOLY_TEST', file: mem, outFile: out });
  assert.equal(res.iteration_id, 'ITER_HOLY_TEST');
  assert.ok(fs.existsSync(mem));
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).iteration_id, 'ITER_HOLY_TEST');
  assert.ok(res.block.includes('[ITER_HOLY_TEST]'));
});

test('CLI --iter, --memoria y --biblia responden sin tocar estado global', () => {
  const cli = path.join(ROOT, 'scripts', 'cognitive_brain.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-cli-'));
  const tsv = path.join(dir, 'memoria.tsv');
  const out = path.join(dir, 'state.json');
  const graph = path.join(dir, 'grafo.json');
  const a = spawnSync(process.execPath, [cli, '--iter', '--tsv', tsv, '--out', out, '--graph-out', graph],
    { cwd: ROOT, encoding: 'utf8' });
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /^\[ITER_HOLY_/);
  assert.match(a.stdout, /- HUMAN_NEEDED/);
  assert.ok(fs.existsSync(graph));
  assert.ok(fs.existsSync(out));
  const m = spawnSync(process.execPath, [cli, '--memoria', '--tsv', tsv], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(m.status, 0);
  assert.ok(JSON.parse(m.stdout).total >= 1);
  const b = spawnSync(process.execPath, [cli, '--biblia'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(b.status, 0);
  assert.match(b.stdout, /Romero en ruinas/);
});
