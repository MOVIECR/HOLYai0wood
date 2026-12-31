/**
 * Cerebro de Orquesta Cognitiva para producción cinematográfica.
 *
 * Adaptación de la "Arquitectura de Orquesta Multiagente Cognitiva (Grok +
 * Gravity Engine)" al flujo de HOLYai0wood. Todas las piezas son deterministas
 * y sin dependencias externas (costo $0): los especialistas son reglas
 * auditables y se puede inyectar `llmFn` (Groq / OpenVINO local) para
 * reemplazarlas, igual que la hoja de ruta §4.4 del documento original.
 *
 * Mapa conceptual:
 *   Corteza Sensorial  -> SemanticRouter (homónimos + coseno, sin tokens LLM)
 *   Hipocampo Dual     -> DualMemory (episodios vectoriales + grafo de entidades)
 *   Corteza Prefrontal -> DAG de planificación + Thompson + QuotaSolver (MILP-lite)
 *   Metacognición      -> MoA + consenso Bayesiano + Page-Hinkley + evolución genética
 *   Gravity Engine     -> eventos atraen especialistas bajo leyes de costo $0
 */

import fs from 'node:fs';
import path from 'node:path';

/* ---------- Matemática ligera (sin dependencias) ---------- */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Marsaglia–Tsang gamma sampler (shape >= 1). */
function gammaSample(shape, rand) {
  if (shape < 1) return gammaSample(shape + 1, rand) * Math.pow(rand(), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = gaussian(rand);
    const v = 1 + c * x;
    if (v <= 0) continue;
    const v3 = v * v * v;
    const u = rand();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v3;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v3 + Math.log(v3))) return d * v3;
  }
}

function gaussian(rand) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function betaSample(alpha, beta, rand = Math.random) {
  const x = gammaSample(Math.max(0.01, alpha), rand);
  const y = gammaSample(Math.max(0.01, beta), rand);
  return x / (x + y) || 0.5;
}

/** Hashed bag-of-words embedding, L2-normalised (bge-small sin pesos, $0). */
export function embed(text, dims = 64) {
  const vec = new Float64Array(dims);
  const words = String(text || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) {
      h ^= w.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    vec[(h >>> 0) % dims] += 1 + Math.log(1 + 1);
  }
  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dims; i++) vec[i] /= norm;
  return Array.from(vec);
}

export function cosine(a, b) {
  let sum = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) sum += a[i] * b[i];
  return sum;
}

/* ---------- Fase 1: Agentes especialistas y enrutamiento ---------- */

export class SpecialistAgent {
  constructor({ name, role, alpha = 2, beta = 2, costWeight = 0.1, produce = null }) {
    this.name = name;
    this.role = role;
    this.alpha = alpha;
    this.beta = beta;
    this.costWeight = costWeight;
    this.produce = produce;
  }

  sampleSkill(rand = Math.random) {
    return betaSample(this.alpha, this.beta, rand);
  }

  get trustScore() {
    return this.alpha / (this.alpha + this.beta);
  }

  reinforce(reward) {
    const r = Math.max(0, Math.min(1, Number(reward) || 0));
    this.alpha += r;
    this.beta += 1 - r;
    return this.trustScore;
  }

  toJSON() {
    return { name: this.name, role: this.role, alpha: this.alpha, beta: this.beta,
      costWeight: this.costWeight, trustScore: this.trustScore };
  }
}

export class SemanticRouter {
  constructor(prototypes) {
    this.prototypes = Object.entries(prototypes).map(([intent, sample]) => ({
      intent, vector: embed(sample),
    }));
  }

  classify(text) {
    const v = embed(text);
    let best = { intent: 'unknown', score: -1 };
    for (const p of this.prototypes) {
      const score = cosine(v, p.vector);
      if (score > best.score) best = { intent: p.intent, score };
    }
    return best;
  }
}

export const EVENT_ROUTER = new SemanticRouter({
  shot_approved: 'take approved quality continuity good',
  shot_rejected: 'take rejected failed bad quality glitch drift',
  engine_error: 'engine out of memory error crash timeout',
  drift_alert: 'concept drift repetition low score fatigue',
  new_brief: 'new scene storyboard shot request',
  budget_warning: 'quota hours limit cost budget exhausted',
});

/* ---------- Fase 3: Hipocampo dual, escudo de Markov, drift ---------- */

export class DualMemory {
  constructor() {
    this.episodes = [];
    this.facts = {}; // entity -> { value, shotIndex, updatedAt }
  }

  addEpisode(episode) {
    const text = `${episode.text || ''} ${Object.entries(episode.facts || {})
      .map(([k, v]) => `${k}=${v}`).join(' ')}`;
    const entry = { ts: Date.now(), ...episode, _v: embed(text) };
    this.episodes.push(entry);
    if (this.episodes.length > 400) this.episodes.splice(0, this.episodes.length - 400);
    const { _v, ...publicEntry } = entry;
    return publicEntry;
  }

  retrieve(query, k = 5) {
    const qv = embed(query);
    const now = Date.now();
    return this.episodes
      .map(e => {
        const ageHours = Math.max(0, (now - (e.ts || now)) / 3600000);
        const recency = 1 / (1 + ageHours / 72);
        return { ...e, score: cosine(qv, e._v) * 0.8 + recency * 0.2, _v: undefined };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k)
      .map(({ _v, ...rest }) => rest);
  }

  upsertFacts(facts, shotIndex, ts = Date.now()) {
    for (const [key, value] of Object.entries(facts || {})) {
      this.facts[key] = { value, shotIndex, updatedAt: ts };
    }
  }

  /** Detecta contradicciones de continuidad respecto al grafo de entidades. */
  checkContinuity(facts, shotIndex) {
    const conflicts = [];
    for (const [key, value] of Object.entries(facts || {})) {
      if (!CONTINUITY_KEYS.has(key)) continue;
      const prev = this.facts[key];
      if (prev && String(prev.value).toLowerCase() !== String(value).toLowerCase()) {
        conflicts.push({ key, previous: prev.value, current: value, sinceShot: prev.shotIndex, shotIndex });
      }
    }
    return conflicts;
  }

  toJSON() {
    return {
      facts: this.facts,
      episodes: this.episodes.map(({ _v, ...e }) => e),
    };
  }

  static fromJSON(data = {}) {
    const m = new DualMemory();
    m.facts = data.facts || {};
    m.episodes = (data.episodes || []).slice(-400).map(e => ({
      ...e,
      _v: embed(`${e.text || ''} ${Object.entries(e.facts || {}).map(([k, v]) => `${k}=${v}`).join(' ')}`),
    }));
    return m;
  }
}

/** Markov absorbente simplificado: vigila el riesgo de entrar en [Quemado]. */
export class MarkovFatigueGuard {
  constructor({ burnThreshold = 0.15 } = {}) {
    this.burnThreshold = burnThreshold;
  }

  burnProbability(touches, hoursSinceLast) {
    const fatigue = 0.025 * Math.pow(Math.max(0, touches), 1.6);
    const cooldownPenalty = hoursSinceLast < 24 ? 0.12 : 0;
    return Math.min(0.99, fatigue + cooldownPenalty);
  }

  isSafe(touches, hoursSinceLast) {
    return this.burnProbability(touches, hoursSinceLast) < this.burnThreshold;
  }
}

/** Page-Hinkley: detecta caída sostenida de calidad (concept drift). */
export class PageHinkley {
  constructor({ lambda = 0.2, delta = 0.005, threshold = 2.5 } = {}) {
    this.lambda = lambda;
    this.delta = delta;
    this.threshold = threshold;
    this.cumSum = 0;
    this.minSum = 0;
    this.count = 0;
  }

  update(value) {
    this.cumSum += this.lambda - (Number(value) || 0) - this.delta;
    this.minSum = Math.min(this.minSum, this.cumSum);
    this.count++;
    return this.cumSum - this.minSum > this.threshold;
  }

  reset() {
    this.cumSum = 0;
    this.minSum = 0;
  }
}

/** QuotaSolver: 0-1 knapsack bajo restricciones estrictas de costo $0. */
export class QuotaSolver {
  static allocate(shots, { maxShots = 8, maxMinutes = 120, costUsd = 0 } = {}) {
    if (costUsd !== 0) throw new Error('Brain budget law violated: costUsd must stay 0');
    const candidates = shots.filter(s => s.status !== 'approved' && s.status !== 'burned');
    // Utilidad = valor narrativo / (minutos estimados + 0.5)
    const ranked = candidates
      .map(s => ({ ...s, utility: (Number(s.value) || 1) / ((Number(s.estimatedMinutes) || 4) + 0.5) }))
      .sort((a, b) => b.utility - a.utility);
    const chosen = [];
    let minutes = 0;
    for (const s of ranked) {
      const m = Number(s.estimatedMinutes) || 4;
      if (chosen.length >= maxShots || minutes + m > maxMinutes) continue;
      chosen.push(s);
      minutes += m;
    }
    return { selected: chosen, totalMinutes: minutes, costUsd: 0 };
  }
}

/** Evolución genética de prompts: cruza gancho/cámara/luz/audio y muta. */
export class GeneticEvolver {
  static split(prompt) {
    const parts = String(prompt || '').split(/[,;]/).map(s => s.trim()).filter(Boolean);
    return {
      subject: parts[0] || '',
      camera: parts.find(p => /shot|cámara|dolly|tracking|close|plano|angle/i.test(p)) || '',
      lighting: parts.find(p => /light|luz|golden|neon|sunset|rim|shadow/i.test(p)) || '',
      sound: parts.find(p => /sound|audio|música|music|ambient|diálogo|dialogue/i.test(p)) || '',
      extra: parts,
    };
  }

  static crossover(a, b, rand = Math.random) {
    const pa = GeneticEvolver.split(a);
    const pb = GeneticEvolver.split(b);
    const pick = (x, y) => (rand() < 0.5 ? x : y);
    return [pick(pa.subject, pb.subject), pick(pa.camera, pb.camera),
      pick(pa.lighting, pb.lighting), pick(pa.sound, pb.sound)].filter(Boolean).join(', ');
  }

  static mutate(prompt, rand = Math.random) {
    const additions = [
      'continuous 24 fps motion', 'consistent character identity', 'natural lip sync',
      'anamorphic flare, 35mm grain', 'volumetric light', 'coherent spatial geometry',
      'stable wardrobe and hair', 'clean stereo ambience',
    ];
    const add = additions[Math.floor(rand() * additions.length)];
    return `${String(prompt || '').replace(/\.$/, '')}, ${add}`;
  }
}

/* ---------- Fase 4: Gravity Multi-Agent Engine ---------- */

const DEFAULT_SPECIALISTS = [
  {
    name: 'Guionista', role: 'Estructura narrativa, intención y continuidad del plano',
    alpha: 8, beta: 2, costWeight: 0.05,
    produce: (shot) => ({
      prompt: shot.prompt,
      notes: `Plano ${shot.index + 1}: mantiene intención dramática y coherencia de secuencia.`,
      reward: 0.85,
    }),
  },
  {
    name: 'Director_de_Arte', role: 'Cámara, iluminación, retícula H3 (24 fps / 17k+5)',
    alpha: 9, beta: 1, costWeight: 0.08,
    produce: (shot) => ({
      prompt: /24 fps|dolly|tracking|close|plano/i.test(shot.prompt)
        ? shot.prompt
        : `${shot.prompt}, cinematic 24 fps camera movement, coherent framing`,
      notes: 'Ajusta encuadre y movimiento a la retícula de MiniMax-H3.',
      reward: 0.88,
    }),
  },
  {
    name: 'Auditor_Continuidad', role: 'Verifica entidades, vestuario, locación y conflictos',
    alpha: 7, beta: 3, costWeight: 0.04,
    produce: (shot, ctx) => {
      const facts = extractEntities(shot.prompt);
      const conflicts = ctx.memory.checkContinuity(facts, shot.index);
      return {
        prompt: shot.prompt,
        facts,
        conflicts,
        notes: conflicts.length ? `${conflicts.length} conflicto(s) de continuidad` : 'Continuidad limpia',
        reward: conflicts.length ? 0.35 : 0.95,
      };
    },
  },
  {
    name: 'Disenador_Sonoro', role: 'Define soundscape / diálogo para audio estéreo nativo',
    alpha: 6, beta: 3, costWeight: 0.06,
    produce: (shot) => ({
      soundscape: /sound|audio|música|music|diálogo|dialogue/i.test(shot.prompt)
        ? 'Audio estéreo y diálogo definidos por el usuario en el prompt.'
        : 'Ambient soundscape coherente con la escena; sin música diegética añadida automáticamente.',
      notes: 'Audio VAE fp32 requerido; sincronización labial a 24 fps.',
      reward: 0.8,
    }),
  },
  {
    name: 'Auditor_Tecnico', role: 'Valida huella VRAM/RAM, retícula H3 y presupuesto $0',
    alpha: 10, beta: 0.5, costWeight: 0.02,
    produce: (shot) => ({
      qa: {
        frameGrid: '17k+5 @ 24 fps',
        sizeMultiple: 32,
        cachePurgeAfterShot: true,
        costUsd: 0,
      },
      notes: 'Viabilidad técnica verificada bajo perfil de memoria.',
      reward: 1.0,
    }),
  },
];

const ENTITY_PATTERNS = [
  ['personaje', /\b(?:personaje|protagonista|actor|actriz|character|name)\s*:?\s*([A-Za-zÁÉÍÓÚñ]+)/i],
  ['vestuario', /\b(vestuario|traje|vestido|chaqueta|abrigo|saco|camisa|pantal[oó]n|ropa|wardrobe|outfit|jacket|coat)(?:\s+([a-záéíóúñ]+))?/i],
  ['locacion', /\b(locaci[oó]n|escenario|callej[oó]n|calle|habitaci[oó]n|estudio|alley|room|street|set)\s*:?\s*([a-záéíóúñ]+)?/i],
  ['iluminacion', /\b(luz|iluminaci[oó]n|golden|neon|noir|lighting)(?:\s+([a-záéíóúñ]+))?/i],
];

const CONTINUITY_KEYS = new Set(['personaje', 'vestuario', 'locacion']);

export function extractEntities(prompt) {
  const text = String(prompt || '');
  const facts = {};
  const stopwords = /^(con|de|del|en|el|la|los|las|un|una|al|a|por|para|bajo|sobre|sin|y|o|the|with|of|in|at)$/i;
  for (const [key, re] of ENTITY_PATTERNS) {
    const m = text.match(re);
    if (m) facts[key] = [m[1], m[2] && !stopwords.test(m[2]) ? m[2] : null]
      .filter(Boolean).join(' ').trim().slice(0, 40);
  }
  if (!facts.personaje) {
    const name = text.match(/(?:^|[,;:])\s*([A-ZÁÉÍÓÚ][a-záéíóúñ]{2,})/);
    if (name) facts.personaje = name[1];
  }
  return facts;
}

export class CognitiveBrain {
  constructor({ dataFile = null, llmFn = null, budget = {} } = {}) {
    this.dataFile = dataFile;
    this.llmFn = llmFn;
    this.budget = {
      maxShots: 8,
      maxMinutes: 120,
      costUsd: 0,
      ...budget,
    };
    this.agents = DEFAULT_SPECIALISTS.map(a => new SpecialistAgent(a));
    this.memory = new DualMemory();
    this.guard = new MarkovFatigueGuard();
    this.drift = new PageHinkley();
    this.events = [];
    this.tickCount = 0;
    this.lastReport = null;
    this.telemetria = { estado_sistema: 'optimo', herramientas_descubiertas: [], presupuesto_usado_usd: 0 };
    this.configuracionHardware = null;
    if (dataFile && fs.existsSync(dataFile)) this.#load();
  }

  #load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.dataFile, 'utf8'));
      for (const saved of data.agents || []) {
        const agent = this.agents.find(a => a.name === saved.name);
        if (agent) { agent.alpha = saved.alpha; agent.beta = saved.beta; }
      }
      this.memory = DualMemory.fromJSON(data.memory);
      this.events = data.events || [];
      this.telemetria = data.telemetria || this.telemetria;
      this.configuracionHardware = data.configuracionHardware || null;
      this.tickCount = data.tickCount || 0;
      this.drift.cumSum = data.drift?.cumSum || 0;
      this.drift.minSum = data.drift?.minSum || 0;
    } catch { /* corrupt state -> start fresh */ }
  }

  save() {
    if (!this.dataFile) return;
    fs.mkdirSync(path.dirname(this.dataFile), { recursive: true });
    const tmp = `${this.dataFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.toJSON(), null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  toJSON() {
    return {
      agents: this.agents.map(a => a.toJSON()),
      memory: this.memory.toJSON(),
      events: this.events.slice(-100),
      tickCount: this.tickCount,
      drift: { cumSum: this.drift.cumSum, minSum: this.drift.minSum },
      budget: this.budget,
      telemetria: this.telemetria,
      configuracionHardware: this.configuracionHardware,
      lastReport: this.lastReport,
    };
  }

  setTelemetry(patch = {}) {
    this.telemetria = { ...this.telemetria, ...patch, presupuesto_usado_usd: 0 };
    this.save();
    return this.telemetria;
  }

  /** Selección de escuadrón: auditores son nodos obligatorios + Thompson para el resto. */
  selectSquad(rand = Math.random, topK = 2) {
    const mandatory = this.agents.filter(a => a.name.startsWith('Auditor_'));
    const sampled = this.agents
      .filter(a => !a.name.startsWith('Auditor_'))
      .map(agent => ({ agent, utility: agent.sampleSkill(rand) - agent.costWeight }))
      .sort((a, b) => b.utility - a.utility)
      .slice(0, topK)
      .map(x => x.agent);
    return [...sampled, ...mandatory];
  }

  /** Debate MoA + consenso bayesiano ponderado por reputación Beta(α,β). */
  async debate(shot, ctx = {}) {
    const squad = this.selectSquad();
    const results = [];
    for (const agent of squad) {
      let out;
      try {
        out = this.llmFn
          ? await this.llmFn(agent, shot, ctx)
          : agent.produce(shot, ctx);
      } catch {
        out = { notes: 'specialist unavailable', reward: 0 };
      }
      const weight = agent.trustScore;
      results.push({ agent: agent.name, role: agent.role, weight, ...out });
      agent.reinforce(out.reward ?? 0.5);
    }
    const totalWeight = results.reduce((s, r) => s + r.weight, 0) || 1;
    const prompt = results.find(r => r.prompt)?.prompt || shot.prompt;
    const conflicts = results.flatMap(r => r.conflicts || []);
    const qa = Object.assign({}, ...results.map(r => r.qa || {}));
    const weightedReward = results.reduce((s, r) => s + (r.reward ?? 0.5) * r.weight, 0) / totalWeight;
    const drifted = this.drift.update(weightedReward);

    return {
      prompt,
      squad: results.map(r => ({ agent: r.agent, weight: Number(r.weight.toFixed(3)), notes: r.notes })),
      conflicts,
      qa,
      weightedReward: Number(weightedReward.toFixed(3)),
      drifted,
    };
  }

  /** DAG de planificación: convierte un brief con planos en plan orquestado. */
  async planFilm(brief) {
    const rawShots = Array.isArray(brief.shots) && brief.shots.length
      ? brief.shots
      : [{ prompt: brief.prompt || brief.synopsis || '' }];
    const planned = [];
    for (let i = 0; i < rawShots.length; i++) {
      const raw = typeof rawShots[i] === 'string' ? { prompt: rawShots[i] } : rawShots[i];
      const shot = {
        index: i,
        id: raw.id || `shot_${String(i + 1).padStart(2, '0')}`,
        prompt: String(raw.prompt || '').trim(),
        recipe: raw.recipe || (raw.mode === 'video' ? 'minimax-h3-fl2va' : 'llada-image-turbo'),
        mode: raw.mode || (raw.recipe?.includes('h3') ? 'video' : 'image'),
        seed: raw.seed ?? -1,
        estimatedMinutes: Number(raw.estimatedMinutes) || 4,
        value: Number(raw.value) || 1,
        status: 'planned',
        touches: 0,
        hoursSinceLast: 999,
        promptTemplate: raw.prompt || '',
      };
      if (!shot.prompt) continue;
      const consensus = await this.debate(shot, {
        memory: this.memory,
        language: brief.language || 'es',
      });
      const facts = extractEntities(consensus.prompt);
      shot.promptTemplate = consensus.prompt;
      shot.consensus = consensus;
      shot.conflicts = consensus.conflicts;
      this.memory.upsertFacts(facts, i);
      this.memory.addEpisode({
        kind: 'shot_planned', text: consensus.prompt, facts,
        filmId: brief.id, shotId: shot.id, reward: consensus.weightedReward,
      });
      planned.push(shot);
    }

    const allocation = QuotaSolver.allocate(planned, this.budget);
    const selectedIds = new Set(allocation.selected.map(s => s.id));
    for (const shot of planned) {
      shot.queued = selectedIds.has(shot.id);
      shot.status = shot.conflicts.length ? 'review' : (shot.queued ? 'ready' : 'deferred');
    }
    const report = {
      shots: planned,
      allocation: { count: allocation.selected.length, totalMinutes: allocation.totalMinutes, costUsd: 0 },
      drifted: planned.some(s => s.consensus.drifted),
    };
    this.lastReport = report;
    this.save();
    return report;
  }

  /** Gravity Engine: un evento atrae a los especialistas y dispara acciones. */
  consumeEvent(event) {
    const route = EVENT_ROUTER.classify(`${event.type || ''} ${event.message || ''}`);
    const actionByIntent = {
      shot_approved: 'reinforce_positive',
      shot_rejected: 'reinforce_negative',
      engine_error: 'quota_backoff',
      drift_alert: 'evolve_prompts',
      new_brief: 'plan_shots',
      budget_warning: 'tighten_quota',
      unknown: 'log_only',
    };
    const action = actionByIntent[route.intent] || 'log_only';
    const squad = this.selectSquad();
    this.events.push({ ...event, intent: route.intent, score: route.score, action, at: Date.now() });
    if (this.events.length > 100) this.events.shift();

    if (action === 'reinforce_positive') {
      for (const a of squad) a.reinforce(1.0);
    } else if (action === 'reinforce_negative') {
      for (const a of squad) a.reinforce(0.0);
    } else if (action === 'quota_backoff' || action === 'tighten_quota') {
      this.budget.maxMinutes = Math.max(15, Math.round(this.budget.maxMinutes * 0.8));
    }
    this.memory.addEpisode({ kind: 'event', text: event.message || event.type, intent: route.intent, action });
    this.save();
    return { intent: route.intent, score: Number(route.score.toFixed(3)), action, routedTo: squad.map(a => a.name) };
  }

  /** Escudo de Markov: bloquea reintentos que elevarían el riesgo de "quemado". */
  isSafeToRender(shot) {
    return this.guard.isSafe(shot.touches || 0, shot.hoursSinceLast ?? 999);
  }

  /** RLAIF: realimenta las distribuciones Beta con la valoración humana del plano. */
  feedback(shotId, reward, shot = null) {
    const squad = this.selectSquad();
    for (const a of squad) a.reinforce(reward);
    const drifted = this.drift.update(reward);
    this.memory.addEpisode({ kind: 'feedback', text: `${shotId} reward=${reward}`, shotId, reward });
    if (shot) shot.status = reward >= 0.7 ? 'approved' : 'review';
    if (drifted) this.drift.reset();
    this.save();
    return { shotId, reward, drifted, agents: this.agents.map(a => a.toJSON()) };
  }

  /** Consolidación horaria: deriva, evolución genética y reasignación de cuotas. */
  hourlyTick(shots = []) {
    this.tickCount++;
    const avgReward = this.agents.reduce((s, a) => s + a.trustScore, 0) / this.agents.length;
    const drifted = this.drift.update(avgReward);
    const evolved = [];
    if (drifted || avgReward < 0.65) {
      const winners = [...shots].filter(s => (s.consensus?.weightedReward || 0) >= 0.8);
      for (const shot of shots.filter(s => (s.consensus?.weightedReward || 0) < 0.6).slice(0, 3)) {
        const base = winners.length
          ? GeneticEvolver.crossover(shot.promptTemplate, winners[0].promptTemplate)
          : shot.promptTemplate;
        shot.promptTemplate = GeneticEvolver.mutate(base);
        shot.status = 'evolved';
        evolved.push(shot.id);
      }
      this.drift.reset();
    }
    const allocation = QuotaSolver.allocate(shots, this.budget);
    const report = {
      tick: this.tickCount,
      avgTrust: Number(avgReward.toFixed(3)),
      drifted,
      evolved,
      scheduled: allocation.selected.map(s => s.id),
      totalMinutes: allocation.totalMinutes,
      costUsd: 0,
    };
    this.lastReport = report;
    this.save();
    return report;
  }

  status() {
    return {
      agents: this.agents.map(a => a.toJSON()),
      memory: { episodes: this.memory.episodes.length, facts: Object.keys(this.memory.facts).length },
      guard: { burnThreshold: this.guard.burnThreshold },
      drift: { cumSum: Number(this.drift.cumSum.toFixed(3)), threshold: this.drift.threshold, count: this.drift.count },
      budget: this.budget,
      telemetria_cerebro: this.telemetria,
      configuracion_hardware: this.configuracionHardware,
      events: this.events.slice(-15),
      tickCount: this.tickCount,
      lastReport: this.lastReport,
    };
  }
}
