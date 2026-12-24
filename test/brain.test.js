import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  betaSample, embed, cosine, SpecialistAgent, SemanticRouter, EVENT_ROUTER,
  DualMemory, MarkovFatigueGuard, PageHinkley, QuotaSolver, GeneticEvolver,
  CognitiveBrain, extractEntities,
} from '../src/brain.js';
import { listProfiles, estimateFootprint, autoSelectModel, setCalibration } from '../src/profiles.js';

test('Beta/Thompson sampling and agent reinforcement update trust', () => {
  const rand = (() => { let i = 0; return () => (i++ % 100) / 101 + 0.005; })();
  const s = betaSample(8, 2, rand);
  assert.ok(s > 0 && s < 1);
  const agent = new SpecialistAgent({ name: 'A', role: 'test', alpha: 2, beta: 2 });
  assert.equal(agent.trustScore, 0.5);
  agent.reinforce(1);
  assert.equal(agent.trustScore, 3 / 5);
  agent.reinforce(0);
  assert.equal(agent.trustScore, 3 / 6);
});

test('semantic router classifies event intents with hashed embeddings', () => {
  assert.equal(EVENT_ROUTER.classify('shot approved quality good').intent, 'shot_approved');
  assert.equal(EVENT_ROUTER.classify('engine out of memory crash').intent, 'engine_error');
  assert.ok(cosine(embed('cinematic shot'), embed('cinematic shot')) > 0.99);
});

test('dual memory detects continuity conflicts and retrieves episodes', () => {
  const mem = new DualMemory();
  mem.upsertFacts({ personaje: 'Elena', vestuario: 'abrigo rojo' }, 0);
  assert.deepEqual(mem.checkContinuity({ personaje: 'Elena' }, 1), []);
  const conflicts = mem.checkContinuity({ vestuario: 'traje azul' }, 2);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].key, 'vestuario');
  mem.addEpisode({ kind: 'shot_planned', text: 'Elena camina bajo la lluvia', facts: { personaje: 'Elena' } });
  assert.ok(mem.retrieve('Elena lluvia', 1).length === 1);
  const restored = DualMemory.fromJSON(mem.toJSON());
  assert.equal(Object.keys(restored.facts).length, 2);
});

test('Markov guard blocks risky retries and Page-Hinkley flags drift', () => {
  const guard = new MarkovFatigueGuard();
  assert.equal(guard.isSafe(1, 72), true);
  assert.equal(guard.isSafe(6, 2), false);
  const ph = new PageHinkley({ threshold: 0.5 });
  let drifted = false;
  for (let i = 0; i < 30; i++) drifted = ph.update(0.05) || drifted;
  assert.equal(drifted, true);
});

test('QuotaSolver enforces $0 law and respects shot/minute caps', () => {
  const shots = [
    { id: 'a', estimatedMinutes: 4, value: 2, status: 'ready' },
    { id: 'b', estimatedMinutes: 8, value: 10, status: 'ready' },
    { id: 'c', estimatedMinutes: 3, value: 1, status: 'ready' },
  ];
  assert.throws(() => QuotaSolver.allocate(shots, { costUsd: 5 }), /costUsd must stay 0/);
  const plan = QuotaSolver.allocate(shots, { maxShots: 2, maxMinutes: 12 });
  assert.equal(plan.selected.length, 2);
  assert.ok(plan.totalMinutes <= 12);
  assert.equal(plan.costUsd, 0);
  assert.equal(plan.selected[0].id, 'b');
});

test('genetic evolver crosses and mutates prompts', () => {
  const child = GeneticEvolver.crossover(
    'Elena entra, dolly shot, luz dorada, ambient rain',
    'Marco corre, tracking shot, neón, synth pad'
  );
  assert.ok(child.length > 10);
  const mutated = GeneticEvolver.mutate(child, () => 0.1);
  assert.ok(mutated.startsWith(child));
  assert.ok(mutated.includes('continuous 24 fps motion'));
});

test('CognitiveBrain plans a film with MoA consensus, feedback and hourly tick', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'holyai0wood-brain-'));
  const file = path.join(dir, 'brain.json');
  try {
    const brain = new CognitiveBrain({ dataFile: file });
    const report = await brain.planFilm({
      id: 'film_test',
      shots: [
        'Elena camina por un callejón con abrigo rojo, dolly shot, luz dorada',
        'Elena entra al estudio con abrigo azul, primer plano, luz neón',
      ],
    });
    assert.equal(report.shots.length, 2);
    assert.equal(report.allocation.costUsd, 0);
    assert.ok(report.shots[0].consensus.squad.length >= 2);
    assert.ok(report.shots.some(s => s.conflicts.length > 0), 'continuity conflict detected');
    assert.deepEqual(extractEntities('Elena con abrigo rojo en la calle'), { personaje: 'Elena', vestuario: 'abrigo rojo', locacion: 'calle' });

    const routed = brain.consumeEvent({ type: 'shot_rejected', message: 'bad take glitch' });
    assert.equal(routed.intent, 'shot_rejected');
    assert.equal(routed.action, 'reinforce_negative');

    const fb = brain.feedback('shot_01', 1, report.shots[0]);
    assert.ok(fb.agents.length === 5);
    assert.equal(report.shots[0].status, 'approved');

    const tick = brain.hourlyTick(report.shots);
    assert.equal(tick.tick, 1);
    assert.equal(tick.costUsd, 0);

    const reloaded = new CognitiveBrain({ dataFile: file });
    assert.ok(reloaded.tickCount >= 1);
    assert.ok(reloaded.memory.episodes.length > 0);
    assert.ok(reloaded.status().agents.length === 5);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('deployment profiles include audited $0 hardware and memory footprints', () => {
  const { profiles, notes, models, accelerators, researchSeeds } = listProfiles();
  assert.ok(profiles.some(p => p.id === 'kaggle_t4'));
  assert.ok(profiles.some(p => p.id === 'local_low_vram'));
  assert.ok(models.some(m => m.id.includes('Q4_K_M') && m.weightsMb < 11500));
  assert.ok(accelerators.some(a => a.name.includes('SageAttention')));
  assert.ok(researchSeeds.length >= 5);
  assert.ok(notes.some(n => n.title.includes('Retícula')));
  const t4 = estimateFootprint('kaggle_t4', 'unsloth/MiniMax-H3-GGUF:Q4_K_M', { usarLightVae: true, pasos: 8 });
  assert.equal(t4.estado, 'optimo');
  assert.ok(t4.vramPeakMb <= t4.vramBudgetMb && t4.ramPeakMb <= t4.ramBudgetMb);
  assert.ok(t4.msPerFrame > 0);
  const low = estimateFootprint('local_low_vram', 'IHaBiS/MiniMax-H3-FITQ:FITQ-compact', { usarLightVae: true, pasos: 8 });
  assert.equal(low.estado, 'optimo');
  assert.ok(low.teOffloadMb > 0 && low.vramPeakMb <= low.vramBudgetMb);
  const zeroGpu = estimateFootprint('hf_zerogpu', 'unsloth/MiniMax-H3-GGUF:Q4_K_S');
  assert.equal(zeroGpu.vramBudgetMb, 40000);
  assert.equal(zeroGpu.estado, 'optimo');
  const ltxInt8 = estimateFootprint('kaggle_t4', 'Lightricks/LTX-2.5:distilled-int8');
  assert.equal(ltxInt8.computeCompatible, false);
  assert.equal(ltxInt8.estado, 'alerta_memoria');
  assert.ok(autoSelectModel('local_low_vram'));
  assert.ok(listProfiles().notebooks.length >= 3);
  assert.ok(listProfiles().uncertifiedCandidates.some(c => c.name.includes('MAGI-2')));
  try {
    const scaled = setCalibration({ vramScale: 1.2, ramScale: 1.1, msScale: 1.25 });
    assert.equal(scaled.vramScale, 1.2);
    const t4Cal = estimateFootprint('kaggle_t4', 'unsloth/MiniMax-H3-GGUF:Q4_K_M');
    assert.ok(t4Cal.vramPeakMb > t4.vramPeakMb && t4Cal.msPerFrame > t4.msPerFrame);
  } finally { setCalibration({ vramScale: 1, ramScale: 1, msScale: 1 }); }
});
