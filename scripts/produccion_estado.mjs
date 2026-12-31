#!/usr/bin/env node
// Bot de producción (CPU, GitHub Actions): actualiza data/produccion/estado.json
// y, si no hay ningún run Kaggle activo, despacha el siguiente guion de la cola.
// Uso: node scripts/produccion_estado.mjs [--write] [--dispatch-kaggle-if-free] [--branch=<rama>]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProduccionEstado } from '../src/produccion.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const tiene = (flag) => args.includes(flag);
const branchArg = args.find((a) => a.startsWith('--branch='))?.slice('--branch='.length);

function ramaActual() {
  if (branchArg) return branchArg;
  if (process.env.HOLY_BRANCH) return process.env.HOLY_BRANCH;
  const g = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  const nombre = (g.stdout || '').trim();
  return nombre && nombre !== 'HEAD' ? nombre : 'arena/d26a3883-holyai0wood';
}

function runsWorkflow(workflow, branch) {
  const r = spawnSync('gh', [
    'run', 'list', '--workflow', workflow, '--branch', branch, '--limit', '2',
    '--json', 'databaseId,status,conclusion,createdAt,updatedAt,url',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000, env: process.env });
  if (r.status !== 0) return [];
  try { return JSON.parse(r.stdout || '[]'); } catch { return []; }
}

function leerCola() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'produccion', 'cola.json'), 'utf8'));
  } catch {
    return { items: [] };
  }
}

function guardarCola(cola) {
  const dir = path.join(ROOT, 'data', 'produccion');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'cola.json'), JSON.stringify(cola, null, 2) + '\n');
}

const branch = ramaActual();
const runsModal = runsWorkflow('modal-render.yml', branch);
const runsKaggle = runsWorkflow('run-kaggle.yml', branch);

let despachado = null;
if (tiene('--dispatch-kaggle-if-free')) {
  const activo = runsKaggle.some((r) => ['in_progress', 'queued', 'waiting'].includes(r.status));
  const cola = leerCola();
  const siguiente = (cola.items || []).find((it) => it.estado === 'pendiente');
  if (!activo && siguiente) {
    const r = spawnSync('gh', [
      'workflow', 'run', 'run-kaggle.yml', '--ref', branch,
      '-f', `guion=${siguiente.guion}`, '-f', 'max_planos=1', '-f', 'timeout_s=3600',
    ], { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: process.env });
    if (r.status === 0) {
      siguiente.estado = 'despachado';
      siguiente.despachado_at = new Date().toISOString();
      siguiente.nota_despacho = 'Despachado por el bot de produccion (slot Kaggle libre).';
      guardarCola(cola);
      despachado = siguiente.id;
    } else {
      console.error(`[bot] no se pudo despachar ${siguiente.guion}: ${(r.stderr || '').split('\n')[0]}`);
    }
  }
}

const estado = buildProduccionEstado({ root: ROOT, runsModal, runsKaggle });
if (tiene('--write')) {
  const dir = path.join(ROOT, 'data', 'produccion');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'estado.json'), JSON.stringify(estado, null, 2) + '\n');
}

console.log(JSON.stringify({
  ok: true,
  rama: branch,
  modal: estado.runs.modal[0]?.estado || null,
  kaggle: estado.runs.kaggle[0]?.estado || null,
  pendientes: estado.bot.pendientes,
  siguiente: estado.bot.siguiente?.id || null,
  despachado,
}));
