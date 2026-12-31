#!/usr/bin/env node
// Cerebro Vigía autocognitivo: aprender -> mejorar -> memorizar -> iterar.
import fs from 'node:fs';
import path from 'node:path';
import {
  PROYECTO, MEMORIA_TSV, BIBLIA, COGNITIVE_STATE,
  readMemory, topMemory, addMemory, createReputations, trustScore,
  reinforce, PageHinkley, scoutImprovements, formatIteration, runIteration,
  ingestAuditLog,
} from '../src/cognitive_brain.js';
import { measureAll } from '../src/audit_intel.js';
import { listBackends } from '../src/compute_registry.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const val = (name, def = null) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const GRAPH = val('--graph-out', path.join(ROOT, 'CEREBRO', 'grafo.json'));
const TSV = val('--tsv', MEMORIA_TSV);
const STATE = val('--out', COGNITIVE_STATE);

function buildGraph() {
  const rows = readMemory(TSV);
  const nodes = new Map();
  const edges = [];
  for (const r of rows) {
    const src = r.contexto || 'proyecto';
    const dst = r.regla.split(' => ')[0].replace(/[^a-zA-Z0-9_áéíóúñ-]/g, '_').slice(0, 60) || 'hecho';
    nodes.set(src, (nodes.get(src) || 0) + 1);
    nodes.set(dst, (nodes.get(dst) || 0) + 1);
    edges.push({ from: src, to: dst, peso: r.impact_score, timestamp: r.timestamp });
  }
  const g = {
    proyecto: PROYECTO.nombre,
    obra: PROYECTO.obra,
    guion_inicial: 'guion_produccion.json',
    nodos: [...nodes.entries()].map(([id, visitas]) => ({ id, visitas })),
    aristas: edges,
    actualizado: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(GRAPH), { recursive: true });
  fs.writeFileSync(GRAPH, JSON.stringify(g, null, 2) + '\n', 'utf8');
  return g;
}

if (flag('--biblia')) {
  console.log(fs.readFileSync(BIBLIA, 'utf8'));
  process.exit(0);
}
if (flag('--memoria')) {
  const rows = topMemory(Number(val('--top', 50)), TSV);
  console.log(JSON.stringify({ total: readMemory(TSV).length, top: rows }, null, 2));
  process.exit(0);
}
if (flag('--backends')) {
  console.log(JSON.stringify(listBackends(process.env), null, 2));
  process.exit(0);
}
if (flag('--scout')) {
  console.log(JSON.stringify(scoutImprovements(), null, 2));
  process.exit(0);
}
if (flag('--graph')) {
  console.log(JSON.stringify(buildGraph(), null, 2));
  process.exit(0);
}
if (flag('--drift')) {
  const ph = new PageHinkley();
  for (const x of String(val('--drift', '')).split(',').map(Number).filter(Number.isFinite)) {
    console.log(JSON.stringify(ph.update(x)));
  }
  process.exit(0);
}
if (flag('--measure')) {
  console.log(JSON.stringify(measureAll(), null, 2));
  process.exit(0);
}
if (flag('--audit')) {
  const file = val('--audit');
  const raw = file === 'stdin' || !fs.existsSync(file)
    ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
  const res = ingestAuditLog(raw, {
    id: val('--id', `ITER_HOLY_${String(Date.now()).slice(-6)}`),
    file: TSV, outFile: STATE,
  });
  console.log(res.block);
  console.log('\n--- AUDITORIA MEDIDA ---');
  console.log(JSON.stringify({ hardware: res.auditoria.hardware, contrato: res.auditoria.contrato,
    compilacion: res.auditoria.compilacion, render: res.auditoria.render,
    diagnosticos: res.diagnosticos.map(d => ({ id: d.id, impact_score: d.impact_score, causa: d.causa })) }, null, 2));
  process.exit(0);
}

const id = val('--id', `ITER_HOLY_${String(Date.now()).slice(-6)}`);
let state = {};
try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
const rewardArg = val('--reward');
const reward = rewardArg ? { id: rewardArg.split(':')[0], value: Number(rewardArg.split(':')[1]) } : null;
const result = runIteration({
  id, state, file: TSV, outFile: STATE,
  reward: reward && Number.isFinite(reward.value) ? reward : null,
});
buildGraph();
console.log(result.block);
console.log('\n--- EVIDENCIA / MÉTRICAS ---');
console.log(JSON.stringify({
  iteration_id: result.iteration_id,
  backends: result.backends,
  mejor_reputacion_actual: result.mejor_reputacion_actual,
  memoria_total: result.memoria_total,
  mejoras: result.mejoras,
  grafo: GRAPH,
  memoria: TSV,
  estado: STATE,
}, null, 2));
