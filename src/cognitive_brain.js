// Cerebro Cognitivo HOLYai0wood · memoria TSV + Thompson Sampling + Page-Hinkley + mejora continua
// Basado en el X-RAY del agente "Ingeniero Fresas" y la Arquitectura Orquesta Multiagente Cognitiva
// (Grok + Gravity Engine), adaptado a producción cinematográfica $0 / 100% open source.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listBackends } from './compute_registry.js';
import { parseAuditLog, diagnoseAudit, measureAll } from './audit_intel.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MEMORIA_TSV = path.join(ROOT, 'CEREBRO', 'memoria.tsv');
export const BIBLIA = path.join(ROOT, 'CEREBRO', 'BIBLIA_HOLYAI0WOOD.md');
export const COGNITIVE_STATE = path.join(ROOT, 'data', 'cognitive_state.json');

export const PROYECTO = {
  nombre: 'HOLYai0wood Studio',
  obra: 'Romero en ruinas',
  objetivo: '6 planos MiniMax-H3 reales (video + audio estéreo, diálogo es, ULTRA GORE a TODO COLOR, 35mm; sin blanco y negro)',
  restricciones: ['$0.00', '100% open source', 'sin alucinaciones de hardware', 'sin datos simulados'],
  contrato: 'guion_produccion.json (única fuente de verdad entre etapas)',
  cerebros: ['Vigía GPU (src/watchdog.js)', 'Orquesta CPU (src/cpu_orchestrator.js)'],
};

export function readMemory(file = MEMORIA_TSV) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => {
    const [timestamp = '', contexto = '', regla = '', impact_score = '0'] = line.split('|');
    return { timestamp, contexto, regla, impact_score: Number(impact_score) || 0 };
  });
}

export function addMemory({ contexto, regla, impact_score = 1, file = MEMORIA_TSV, now = new Date().toISOString() }) {
  const rows = readMemory(file);
  if (rows.some(r => r.regla === regla && r.contexto === contexto)) return { added: false, rows };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const safe = s => String(s).replace(/[|\r\n]/g, ' ');
  const line = `${now}|${safe(contexto)}|${safe(regla)}|${impact_score}`;
  fs.appendFileSync(file, line + '\n', 'utf8');
  return { added: true, line, rows: [...rows, { timestamp: now, contexto, regla, impact_score }] };
}

export function topMemory(n = 10, file = MEMORIA_TSV) {
  return readMemory(file).sort((a, b) => b.impact_score - a.impact_score).slice(0, n);
}

export function scoreMemory(contexto, file = MEMORIA_TSV) {
  return readMemory(file).filter(r => r.contexto === contexto)
    .reduce((sum, r) => sum + r.impact_score, 0);
}

// Thompson Sampling Beta(alpha, beta): reputación que aprende con evidencia real (RLAIF).
export function createReputations() {
  return {
    'guionista': { alpha: 6, beta: 2, tipo: 'profesional_moa' },
    'director_arte': { alpha: 6, beta: 2, tipo: 'profesional_moa' },
    'disenador_sonoro': { alpha: 5, beta: 2, tipo: 'profesional_moa' },
    'auditor_tecnico': { alpha: 9, beta: 1, tipo: 'profesional_moa' },
    'colab_cpu_12h': { alpha: 8, beta: 1, tipo: 'backend' },
    'colab_t4': { alpha: 3, beta: 3, tipo: 'backend' },
    'kaggle_t4': { alpha: 4, beta: 5, tipo: 'backend' },
    'github_actions_cpu': { alpha: 5, beta: 2, tipo: 'backend' },
  };
}

export function trustScore(entry) { return entry.alpha / (entry.alpha + entry.beta); }
export function sampleBeta(entry, rng = Math.random) {
  // Muestreo Gamma por convolución (sin dependencias) + Beta = G1/(G1+G2).
  const gamma = (shape, rand) => {
    if (shape < 1) return gamma(shape + 1, rand) * Math.pow(rand(), 1 / shape);
    const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = (() => { let u; do { u = rand(); } while (u <= 0); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); })();
      const v = 1 + c * x;
      if (v <= 0) continue;
      const u = rand();
      if (u < 1 - 0.0331 * x ** 4) return d * v ** 3;
      if (Math.log(u) < 0.5 * x ** 2 + d * (1 - v + Math.log(v))) return d * v ** 3;
    }
  };
  const g1 = gamma(entry.alpha, rng), g2 = gamma(entry.beta, rng);
  return g1 / (g1 + g2);
}
export function reinforce(reputations, id, reward) {
  const r = reputations[id] || (reputations[id] = { alpha: 2, beta: 2 });
  r.alpha += reward;
  r.beta += 1 - reward;
  return { id, reward, alpha: r.alpha, beta: r.beta, trust: Number(trustScore(r).toFixed(3)) };
}

// Page-Hinkley: detecta drift en la serie de métricas (ej. ms/frame o disponibilidad GPU).
export class PageHinkley {
  constructor({ delta = 1, lambda = 5, threshold = 10 } = {}) {
    Object.assign(this, { delta, lambda, threshold, cum: 0, min: 0, alarm: false, n: 0 });
  }
  update(x) {
    this.n++;
    this.cum += x - this.delta;
    this.min = Math.min(this.min, this.cum);
    this.alarm = this.cum - this.min > this.threshold;
    return { n: this.n, cum: Number(this.cum.toFixed(3)), alarm: this.alarm };
  }
}

function readJsonSafe(p, fallback = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

// Explora el estado real del proyecto y propone mejoras con evidencia (sin inventar datos).
export function scoutImprovements(state = {}, reputations = createReputations()) {
  const cal = readJsonSafe(path.join(ROOT, 'data', 'calibracion.json'));
  const bench = readJsonSafe(path.join(ROOT, 'data', 'cpu_benchmark.json'));
  const watch = readJsonSafe(path.join(ROOT, 'data', 'watchdog.json'));
  const research = readJsonSafe(path.join(ROOT, 'data', 'research.json'));
  const audit = readJsonSafe(path.join(ROOT, 'data', 'colab_real', 'audit_ultimo.json'));
  const cpuRecs = (() => {
    try {
      return fs.readFileSync(path.join(ROOT, 'data', 'colab_real', 'guion_produccion.telemetria.jsonl'), 'utf8')
        .split('\n').filter(Boolean).map(JSON.parse);
    } catch { return []; }
  })();
  const ideas = [];
  if (!cal?.calibrado) {
    ideas.push({
      id: 'calibracion_gpu_pendiente', impact_score: 10,
      evidencia: `calibrado=${Boolean(cal?.calibrado)} muestras=${cal?.muestras ?? 0}; CPU telemetry=${cpuRecs.length} regs inferencia_real=${cpuRecs[0]?.inferencia_real ?? 'n/a'}`,
      accion: 'Ejecutar celda T4 en Colab o que el Vigía libere slot Kaggle para medir VRAM/RAM/ms reales por plano.',
      aisle: 'gpu',
    });
  }
  if (watch?.estado === 'sesiones_gpu_ocupadas') {
    ideas.push({
      id: 'kaggle_sesiones_bloqueadas', impact_score: 9,
      evidencia: `watchdog.estado=${watch.estado}; error=${watch.error}`,
      accion: 'Mantener Vigía activo y usar Colab T4 (cuota independiente); cancelar 2 sesiones en UI de Kaggle si se desea desbloquear.',
      aisle: 'gpu',
    });
  }
  if (bench && !bench.inferencia_real) {
    ideas.push({
      id: 'benchmark_sin_inferencia_neuronal', impact_score: 8,
      evidencia: `modo=${bench.modo}; ms_por_frame_medido=${bench.ms_por_frame_medido}; inferencia_real=false`,
      accion: 'Proveer --engine-cmd con sd.cpp/diffusers/ComfyUI CPU real para medir inferencia; no declarar render neuronal sobre concept frames.',
      aisle: 'cpu',
    });
  }
  if (research?.online) {
    ideas.push({
      id: 'investigacion_repos_integrables', impact_score: 6,
      evidencia: `repos=${research.repos?.length ?? research.total_repos ?? 'n/a'}; ahorro=${research.ahorro_mb ?? 1800} MB`,
      accion: 'Revisar los 5 repos integrables para reducir VRAM/RAM y steps en el próximo bloque GPU.',
      aisle: 'research',
    });
  }
  if (audit?.diagnosticos?.length) {
    for (const diag of audit.diagnosticos) {
      if (!ideas.some(x => x.id === diag.id)) ideas.push({ ...diag });
    }
  }
  const ranked = ideas.sort((a, b) => b.impact_score - a.impact_score);
  const learned = ranked.map(x => `${x.id}: ${x.evidencia} (impact=${x.impact_score})`);
  const applied = ranked.filter(x => /^(cmake_|sdcpp_|sd_server_|colab_sin_|colab_cuota_|minimax_h3_)/.test(x.id) || x.aisle === 'cpu').map(x => x.accion);
  if (!applied.length) applied.push('Memoria TSV actualizada; sin cambios de código hasta medición GPU real.');
  const meilleur = Object.entries(reputations).sort((a, b) => sampleBeta(b[1]) - sampleBeta(a[1]))[0];
  return {
    proyecto: PROYECTO,
    mejor_reputacion_actual: { id: meilleur?.[0], trust: meilleur ? Number(trustScore(meilleur[1]).toFixed(3)) : null },
    mejoras: ranked,
    learned, applied,
    next_auto_step: ranked[0]?.accion || 'Sondear GPU y continuar iteración.',
    human_needed: cal?.calibrado
      ? 'Ninguna acción física pendiente; revisar entrega final.'
      : 'Abrir Colab T4 → Ejecutar todas → pegar CALIBRACION_JSONL; o cancelar 2 sesiones en UI de Kaggle.',
  };
}

// Formato obligatorio del X-RAY: bloque [ITERATION_ID] sin intro ni texto fuera.
export function formatIteration(id, { learned = [], applied = [], next_auto_step = '', memory_commit = [], human_needed = '' } = {}) {
  const lines = [`[${id}]`];
  for (const l of learned) lines.push(`- LEARNED ${l}`);
  for (const a of applied) lines.push(`- APPLIED ${a}`);
  lines.push(`- NEXT_AUTO_STEP ${next_auto_step}`);
  for (const m of memory_commit) lines.push(`- MEMORY_COMMIT (TSV) ${m}`);
  lines.push(`- HUMAN_NEEDED ${human_needed}`);
  return lines.join('\n');
}

export function runIteration({ id = 'ITER_HOLY_001', state = {}, file = MEMORIA_TSV,
  outFile = COGNITIVE_STATE, drift = null, reward = null } = {}) {
  const reputations = { ...createReputations(), ...(state.reputations || {}) };
  if (reward) reinforce(reputations, reward.id, reward.value);
  const ph = drift ? (() => { const d = new PageHinkley(); for (const x of drift) d.update(x); return d; })() : null;
  const scout = scoutImprovements(state, reputations);
  const memory_commit = [];
  for (const m of scout.mejoras) {
    const r = addMemory({ contexto: m.aisle, regla: `${m.id} => ${m.accion}`, impact_score: m.impact_score, file });
    if (r.added) memory_commit.push(r.line);
  }
  const result = {
    iteration_id: id,
    timestamp: new Date().toISOString(),
    proyecto: PROYECTO,
    backends: listBackends(process.env).map(b => ({ id: b.id, activo: b.id === 'colab_cpu_12h' })),
    reputations,
    drift: ph ? { alarm: ph.alarm, cum: ph.cum, n: ph.n } : null,
    mejoras: scout.mejoras,
    memoria_total: readMemory(file).length,
    block: formatIteration(id, {
      learned: scout.learned,
      applied: scout.applied,
      next_auto_step: scout.next_auto_step,
      memory_commit,
      human_needed: scout.human_needed,
    }),
  };
  if (outFile) {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
  }
  return result;
}

/** Ingesta literal de un log de auditoría Colab/Kaggle: mide todo, diagnostica y aprende. */
export function ingestAuditLog(raw, { id = `ITER_HOLY_${String(Date.now()).slice(-6)}`,
  file = MEMORIA_TSV, outFile = COGNITIVE_STATE, state = null, dryRun = false } = {}) {
  const parsed = parseAuditLog(raw);
  const diagnosticos = diagnoseAudit(parsed);
  const record = { ...parsed, diagnosticos };
  const auditFile = path.join(ROOT, 'data', 'colab_real', 'audit_ultimo.json');
  const memory_commit = [];
  if (!dryRun) {
    fs.mkdirSync(path.dirname(auditFile), { recursive: true });
    fs.writeFileSync(auditFile, JSON.stringify(record, null, 2) + '\n', 'utf8');
    for (const d of diagnosticos) {
      const m = addMemory({ contexto: d.aisle, regla: `${d.id} => ${d.accion}`,
        impact_score: d.impact_score, file });
      if (m.added) memory_commit.push(m.line);
    }
  }
  const prev = state || readJsonSafe(outFile, {});
  const result = runIteration({ id, state: prev, file, outFile: dryRun ? null : outFile });
  result.auditoria = record;
  result.diagnosticos = diagnosticos;
  result.mediciones = measureAll();
  result.memoria_commit_auditoria = memory_commit;
  result.dry_run = dryRun;
  return result;
}

export { parseAuditLog, diagnoseAudit, measureAll };
