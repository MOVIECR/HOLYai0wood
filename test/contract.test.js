import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContractTemplate, buildGroqMessages, localScreenplay, parseGroqJson, validateContract } from '../src/contract.js';
import { GroqScreenwriter } from '../src/groq.js';
import { ResearchWindow } from '../src/research.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BRIEF = {
  title: 'Romero en ruinas',
  genre: 'zombis gore, blanco y negro con rojo saturado',
  synopsis: 'Un grupo de supervivientes defiende una iglesia. La noche cae sobre la ciudad.',
  tone: 'tenso',
  language: 'es',
  numScenes: 3,
  clipSeconds: 10,
  perfil: 'kaggle_t4',
};

test('guion_produccion.json cumple el contrato exacto y la retícula H3', () => {
  const contract = localScreenplay(BRIEF);
  assert.equal(contract.proyecto_id, 'romero_en_ruinas');
  assert.deepEqual(Object.keys(contract).sort(), ['configuracion_hardware', 'escenas', 'proyecto_id', 'telemetria_cerebro']);
  assert.deepEqual(Object.keys(contract.telemetria_cerebro).sort(), ['estado_sistema', 'herramientas_descubiertas', 'presupuesto_usado_usd']);
  assert.deepEqual(Object.keys(contract.configuracion_hardware).sort(), ['modelo_seleccionado', 'pasos_inferencia', 'perfil', 'usar_light_vae']);
  assert.equal(contract.escenas.length, 3);
  assert.equal(contract.telemetria_cerebro.presupuesto_usado_usd, 0);
  for (const scene of contract.escenas) {
    assert.deepEqual(Object.keys(scene).sort(), ['dialogo_audio', 'duracion_segundos', 'estado_markov', 'plano_id', 'prompt_visual']);
    assert.deepEqual(Object.keys(scene.dialogo_audio).sort(), ['idioma', 'texto', 'tono']);
    assert.deepEqual(Object.keys(scene.estado_markov).sort(), ['continuidad_sujeto', 'iluminacion']);
    assert.ok(scene.duracion_segundos <= 15);
    assert.equal(Number((scene.duracion_segundos * 24).toFixed(0)) % 17, 5);
    assert.equal(scene.estado_markov.continuidad_sujeto, 'sujeto_principal');
  }
  const audit = validateContract(contract);
  assert.equal(audit.valid, true);
  assert.equal(audit.warnings.length, 0);
  assert.equal(audit.metrics.estado, 'optimo');
  assert.ok(audit.metrics.vramPeakMb <= audit.metrics.vramBudgetMb);
  assert.ok(audit.metrics.ramPeakMb <= audit.metrics.ramBudgetMb);
  assert.ok(audit.metrics.msPerFrame > 0);
  assert.equal(audit.metrics.presupuesto_usado_usd, 0);
});

test('auditoría modela offload te=cpu y bloquea perfiles inviables o presupuesto no nulo', () => {
  const low = localScreenplay({ ...BRIEF, perfil: 'local_low_vram' });
  const lowAudit = validateContract(low);
  assert.equal(lowAudit.valid, true);
  assert.equal(lowAudit.metrics.estado, 'optimo');
  assert.ok(lowAudit.metrics.teOffloadMb > 0);
  assert.ok(lowAudit.metrics.vramPeakMb <= lowAudit.metrics.vramBudgetMb);
  assert.ok(lowAudit.metrics.ramPeakMb <= lowAudit.metrics.ramBudgetMb);

  // Sin offload, Q4_K_M no cabe en 4 GB VRAM
  const tooBig = localScreenplay({ ...BRIEF, perfil: 'local_low_vram', modelo: 'unsloth/MiniMax-H3-GGUF:Q4_K_M' });
  const bigAudit = validateContract(tooBig);
  assert.equal(bigAudit.metrics.estado, 'alerta_memoria');
  assert.ok(bigAudit.warnings.some(w => w.includes('Pico estimado')));

  // LTX-2.5 INT8 no es compatible con T4 (Turing)
  const int8 = localScreenplay({ ...BRIEF, modelo: 'Lightricks/LTX-2.5:distilled-int8' });
  const int8Audit = validateContract(int8);
  assert.equal(int8Audit.metrics.computeCompatible, false);
  assert.ok(int8Audit.warnings.some(w => w.includes('GPU incompatible')));

  const bad = localScreenplay(BRIEF);
  bad.telemetria_cerebro.presupuesto_usado_usd = 0.01;
  bad.escenas[0].duracion_segundos = 25;
  const rejected = validateContract(bad);
  assert.equal(rejected.valid, false);
  assert.ok(rejected.errors.some(e => e.includes('presupuesto_usado_usd')));
  assert.ok(rejected.errors.some(e => e.includes('duracion_segundos')));
});

test('GroqScreenwriter usa la API gratuita y valida el contrato devuelto', async () => {
  const contract = localScreenplay(BRIEF);
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    return {
      ok: true, status: 200, headers: { get: () => null },
      text: async () => JSON.stringify({
        choices: [{ message: { content: '```json\n' + JSON.stringify(contract) + '\n```' } }],
        usage: { total_tokens: 640 },
      }),
    };
  };
  const writer = new GroqScreenwriter({ apiKey: 'gsk_test', model: 'llama-3.1-8b-instant', fetchImpl });
  const res = await writer.generate(BRIEF);
  assert.equal(res.source, 'groq');
  assert.equal(res.audit.valid, true);
  assert.equal(res.contract.telemetria_cerebro.presupuesto_usado_usd, 0);
  assert.ok(res.contract.telemetria_cerebro.herramientas_descubiertas.includes('groq:llama-3.1-8b-instant'));
  assert.equal(calls.length, 1);
  assert.ok(calls[0].body.messages[0].content.includes('Guionista'));
  assert.equal(calls[0].body.response_format.type, 'json_object');
});

test('GroqScreenwriter maneja 429 con reintento y cae al guionista local a $0', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    return { ok: false, status: 429, headers: { get: () => '0' }, text: async () => 'rate limit' };
  };
  const writer = new GroqScreenwriter({ apiKey: 'gsk_test', fetchImpl });
  const res = await writer.generate(BRIEF, { maxRetries: 1 });
  assert.equal(res.source, 'local');
  assert.equal(res.rateLimited, true);
  assert.equal(res.error.includes('429'), true);
  assert.equal(res.audit.valid, true);
  assert.equal(n, 2);
  assert.ok(res.contract.telemetria_cerebro.herramientas_descubiertas.includes('fallback:guionista_local'));
});

test('ResearchWindow audita repos y reporta ahorro VRAM sin costo', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({ items: [
      { full_name: 'DeepBeepMeep/MiniMax-H3', html_url: 'https://github.com/DeepBeepMeep/MiniMax-H3',
        description: 'MiniMax-H3 LightVAE Lite low ram', pushed_at: '2026-12-01T00:00:00Z', stargazers_count: 120 },
      { full_name: 'lightx2v/Minimax-h3-Turbo', html_url: 'https://github.com/lightx2v/Minimax-h3-Turbo',
        description: '4/8-step Turbo LoRA', pushed_at: '2026-12-02T00:00:00Z', stargazers_count: 340 },
    ] }),
  });
  const window = new ResearchWindow({ fetchImpl, seeds: [] });
  const scan = await window.scan({ force: true });
  assert.equal(scan.online, true);
  assert.equal(scan.count, 2);
  assert.ok(scan.integrables >= 2);
  assert.ok(scan.metrics.estimatedVramSavedMb > 0);
  assert.equal(scan.metrics.presupuesto_usado_usd, 0);
  assert.equal(scan.estado, 'actualizando_repos');
  assert.equal(scan.recommended[0].integrar, true);
});

test('ResearchWindow persiste caché en disco y reporta cambios entre escaneos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'research_'));
  const cacheFile = path.join(dir, 'research.json');
  let payload = { items: [{ full_name: 'org/lowvram-turbo', html_url: 'https://github.com/org/lowvram-turbo',
    description: 'LightVAE Lite Turbo 8-step', pushed_at: '2026-12-20T00:00:00Z', stargazers_count: 10 }] };
  const fetchImpl = async () => ({ ok: true, json: async () => payload });
  try {
    const w = new ResearchWindow({ fetchImpl, cacheFile, curlEnabled: false, seeds: [] });
    const first = await w.scan({ force: true });
    assert.equal(first.cached, false);
    assert.deepEqual(first.changes.nuevos, ['org/lowvram-turbo']);
    assert.ok(fs.existsSync(cacheFile));

    payload = { items: [
      ...payload.items,
      { full_name: 'org/sageattention-kj', html_url: 'https://github.com/org/sageattention-kj',
        description: 'SageAttention 2 Spectrum', pushed_at: '2026-12-22T00:00:00Z', stargazers_count: 5 },
    ] };
    const second = await w.scan({ force: true });
    assert.deepEqual(second.changes.nuevos, ['org/sageattention-kj']);
    assert.equal(second.estado, 'actualizando_repos');
    assert.equal(second.cached, false);

    const cached = await w.scan({ force: false });
    assert.equal(cached.cached, true);
    assert.equal(new ResearchWindow({ cacheFile, curlEnabled: false, seeds: [] }).status().count, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('parseGroqJson y buildGroqMessages rechazan entradas inválidas', () => {
  assert.deepEqual(parseGroqJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => parseGroqJson('sin json'), /objeto JSON/);
  assert.equal(buildGroqMessages(BRIEF).length, 2);
  assert.equal(buildContractTemplate(BRIEF).configuracion_hardware.perfil, 'kaggle_t4');
});
