import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../src/server.js';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

async function close(server) {
  await new Promise(resolve => server.close(resolve));
}

async function studio(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holyai0wood-test-'));
  const config = {
    host: '127.0.0.1', port: 0, sdServerUrl: 'http://127.0.0.1:1',
    sdApiKey: '', modelDir: path.join(dataDir, 'models'), dataDir,
    allowedOrigins: [], timeoutMs: 5000, ...overrides,
  };
  const instance = createServer(config);
  const base = await listen(instance.server);
  return {
    base, dataDir, instance,
    async close() { await close(instance.server); fs.rmSync(dataDir, { recursive: true, force: true }); },
  };
}

async function sseEvents(url, stopOn = ['result', 'failed']) {
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const events = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const eventLine = block.split('\n').find(l => l.startsWith('event: '));
      const dataLine = block.split('\n').find(l => l.startsWith('data: '));
      if (eventLine && dataLine) {
        const event = eventLine.slice(7);
        events.push({ event, data: JSON.parse(dataLine.slice(6)) });
        if (stopOn.includes(event)) {
          await reader.cancel();
          return events;
        }
      }
    }
  }
  return events;
}

test('studio serves UI, health and model discovery', async () => {
  const s = await studio();
  try {
    const page = await fetch(`${s.base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /HOLYai0wood/);

    const health = await (await fetch(`${s.base}/api/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.engine.reachable, false);
    assert.equal(health.previewMode, true);

    const models = await (await fetch(`${s.base}/api/models`)).json();
    assert.equal(models.reachable, false);
    assert.deepEqual(models.server.samplers.slice(0, 2), ['euler_a', 'euler']);
  } finally { await s.close(); }
});

test('offline concept preview produces a saved SVG take and supports deletion', async () => {
  const s = await studio();
  try {
    const created = await (await fetch(`${s.base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'golden hour desert', seed: 7, width: 640, height: 360, steps: 4 }),
    })).json();
    assert.ok(['queued', 'generating'].includes(created.status));

    const events = await sseEvents(`${s.base}/api/jobs/${created.id}/events`, ['result']);
    const result = events.find(e => e.event === 'result');
    assert.ok(result, 'expected a result event');
    assert.equal(result.data.status, 'completed');
    assert.equal(result.data.preview, true);
    assert.ok(events.some(e => e.event === 'progress'));

    const file = result.data.take.files[0];
    assert.equal(file.mimeType, 'image/svg+xml');
    const media = await fetch(`${s.base}${file.url}`);
    assert.equal(media.status, 200);
    assert.match(await media.text(), /CONCEPT PREVIEW/);

    const gallery = await (await fetch(`${s.base}/api/gallery`)).json();
    assert.equal(gallery.takes.length, 1);
    assert.equal(gallery.takes[0].prompt, 'golden hour desert');

    const del = await fetch(`${s.base}/api/gallery/${result.data.take.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);
    assert.equal((await (await fetch(`${s.base}/api/gallery`)).json()).takes.length, 0);
  } finally { await s.close(); }
});

test('native sdcpp flow streams progress and stores generated PNG', async () => {
  let polls = 0;
  let capturedBody = null;
  const mock = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (u.pathname === '/sdcpp/v1/capabilities') {
      return send(200, { supported_modes: ['img_gen'], samplers: ['euler_a'] });
    }
    if (u.pathname === '/sdcpp/v1/img_gen' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      capturedBody = JSON.parse(Buffer.concat(chunks).toString());
      return send(202, { id: 'job_mock_1', kind: 'img_gen', status: 'queued', poll_url: '/sdcpp/v1/jobs/job_mock_1' });
    }
    if (u.pathname === '/sdcpp/v1/jobs/job_mock_1') {
      polls++;
      if (polls === 1) {
        return send(200, {
          id: 'job_mock_1', status: 'generating',
          progress: { stage: 'sampling', completed: 5, total: 10, unit: 'steps' },
          preview: { b64_json: PNG_B64 },
        });
      }
      return send(200, {
        id: 'job_mock_1', status: 'completed',
        progress: { stage: 'encoding', completed: 1, total: 1, unit: 'images' },
        result: { images: [{ index: 0, b64_json: PNG_B64 }] },
      });
    }
    send(404, { error: 'not found' });
  });
  const mockBase = await listen(mock);
  const s = await studio({ sdServerUrl: mockBase });
  try {
    const health = await (await fetch(`${s.base}/api/health`)).json();
    assert.equal(health.engine.reachable, true);
    assert.equal(health.engine.native, true);

    const created = await (await fetch(`${s.base}/api/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'a cat on a chair', steps: 10, cfg: 7, seed: 99 }),
    })).json();
    assert.ok(['queued', 'generating'].includes(created.status));

    const events = await sseEvents(`${s.base}/api/jobs/${created.id}/events`, ['result']);
    assert.ok(capturedBody);
    assert.equal(capturedBody.prompt, 'a cat on a chair');
    assert.equal(capturedBody.sample_params.sample_steps, 10);
    assert.ok(events.some(e => e.event === 'progress' && e.data.progress.stage === 'sampling'));
    const result = events.find(e => e.event === 'result');
    assert.equal(result.data.preview, false);
    assert.equal(result.data.engineApi, 'sdcpp');
    assert.equal(result.data.take.engine, 'sdcpp');
    assert.equal(result.data.take.files[0].mimeType, 'image/png');

    const bytes = Buffer.from(await (await fetch(`${s.base}${result.data.take.files[0].url}`)).arrayBuffer());
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  } finally { await s.close(); await close(mock); }
});

test('studio exposes recipe catalog and hardware guidance', async () => {
  const s = await studio();
  try {
    const data = await (await fetch(`${s.base}/api/recipes`)).json();
    assert.ok(data.recipes.find(r => r.id === 'minimax-h3-fl2va'));
    assert.ok(data.recipes.find(r => r.id === 'llada-image-turbo'));
    assert.ok(data.hardwareProfiles.some(p => p.id === 'h3-16gb'));
    assert.ok(data.sources.some(x => x.url.includes('awesome-minimax-H3')));
  } finally { await s.close(); }
});

test('MiniMax-H3 FL2VA recipe submits aligned vid_gen request and stores video', async () => {
  let submitted = null;
  const mock = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/sdcpp/v1/capabilities') return send(200, { supported_modes: ['img_gen', 'vid_gen'] });
    if (u.pathname === '/sdcpp/v1/vid_gen' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      submitted = JSON.parse(Buffer.concat(chunks).toString());
      return send(202, { id: 'job_h3', kind: 'vid_gen', status: 'queued' });
    }
    if (u.pathname === '/sdcpp/v1/jobs/job_h3') {
      return send(200, {
        id: 'job_h3', status: 'completed',
        result: { b64_json: 'AAAA', mime_type: 'video/webm', fps: 24, frame_count: 56 },
      });
    }
    send(404, {});
  });
  const mockBase = await listen(mock);
  const s = await studio({ sdServerUrl: mockBase });
  try {
    const created = await (await fetch(`${s.base}/api/jobs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipe: 'minimax-h3-fl2va', mode: 'video', prompt: 'tracking shot',
        width: 1000, height: 500, videoFrames: 30, fps: 60, steps: 20, cfg: 1,
        initImage: 'data:image/png;base64,AAAA', endImage: 'data:image/png;base64,BBBB',
      }),
    })).json();
    const events = await sseEvents(`${s.base}/api/jobs/${created.id}/events`, ['result']);
    assert.ok(submitted);
    assert.equal(submitted.width, 1024);
    assert.equal(submitted.height, 512);
    assert.equal(submitted.video_frames, 39);
    assert.equal(submitted.fps, 24);
    assert.equal(submitted.sample_params.flow_shift, 12);
    assert.equal(submitted.end_image, 'data:image/png;base64,BBBB');
    const result = events.find(e => e.event === 'result');
    assert.equal(result.data.recipe, 'minimax-h3-fl2va');
    assert.equal(result.data.take.files[0].mimeType, 'video/webm');
    assert.equal(result.data.take.mode, 'video');
  } finally { await s.close(); await close(mock); }
});

test('cognitive brain, deployment profiles and film pipeline endpoints work', async () => {
  const s = await studio();
  try {
    const brain = await (await fetch(`${s.base}/api/brain`)).json();
    assert.equal(brain.agents.length, 5);
    assert.equal(brain.budget.costUsd, 0);

    const profiles = await (await fetch(`${s.base}/api/profiles`)).json();
    assert.ok(profiles.profiles.length >= 3);
    assert.ok(profiles.models.some(m => m.id.includes('Q4_K_M')));
    assert.ok(profiles.researchSeeds.length >= 5);

    const created = await (await fetch(`${s.base}/api/films`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Prueba de continuidad', language: 'es', maxShots: 2,
        shots: [
          'Elena camina por un callejón con abrigo rojo, luz dorada | llada-image-turbo',
          'Elena entra a la sala con abrigo azul, luz neón | llada-image-turbo',
        ],
      }),
    })).json();
    assert.equal(created.shots.length, 2);
    assert.ok(created.shots.some(sh => sh.conflicts.length > 0));
    assert.equal(created.allocation.costUsd, 0);

    const routed = await (await fetch(`${s.base}/api/brain/event`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'drift_alert', message: 'calidad baja' }),
    })).json();
    assert.equal(routed.action, 'evolve_prompts');

    const fb = await (await fetch(`${s.base}/api/films/${created.id}/feedback`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shotId: 'shot_01', reward: 1 }),
    })).json();
    assert.equal(fb.shotId, 'shot_01');

    const tick = await (await fetch(`${s.base}/api/brain/tick`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filmId: created.id }),
    })).json();
    assert.equal(tick.costUsd, 0);

    const rendered = await (await fetch(`${s.base}/api/films/${created.id}/render`, { method: 'POST' })).json();
    assert.equal(rendered.status, 'rendering');
    for (let i = 0; i < 80; i++) {
      const cur = await (await fetch(`${s.base}/api/films/${created.id}`)).json();
      if (!cur.rendering) {
        assert.ok(cur.shots.every(sh => sh.status === 'completed'));
        assert.equal(cur.status, 'completed');
        assert.ok(cur.manifest.manifestPath.endsWith('manifest.json'));
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
  } finally { await s.close(); }
});

test('Groq -> guion_produccion.json -> Cerebro -> render endpoints work at $0', async () => {
  const s = await studio();
  try {
    const brief = {
      title: 'Romero en ruinas', genre: 'zombis gore', synopsis: 'Supervivientes en una iglesia.',
      numScenes: 2, clipSeconds: 10, perfil: 'kaggle_t4',
    };
    const tpl = await (await fetch(`${s.base}/api/contract/template`)).json();
    assert.ok(tpl.groqModels.includes('llama-3.3-70b-versatile'));
    assert.ok(tpl.perfiles.includes('kaggle_t4'));

    const guion = await (await fetch(`${s.base}/api/guion`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ brief }),
    })).json();
    assert.equal(guion.source, 'local');
    assert.equal(guion.audit.valid, true);
    assert.equal(guion.contract.escenas.length, 2);
    assert.equal(guion.contract.telemetria_cerebro.presupuesto_usado_usd, 0);

    const audit = await (await fetch(`${s.base}/api/contract/validate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contract: guion.contract }),
    })).json();
    assert.equal(audit.valid, true);
    assert.ok(audit.metrics.vramPeakMb > 0 && audit.metrics.msPerFrame > 0);

    const research = await (await fetch(`${s.base}/api/research`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: true }) })).json();
    assert.ok(research.count >= 1);
    assert.equal(research.metrics.presupuesto_usado_usd, 0);

    const orchestrated = await (await fetch(`${s.base}/api/films/from-contract`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contract: guion.contract, render: false }),
    })).json();
    assert.equal(orchestrated.film.shots.length, 2);
    assert.equal(orchestrated.audit.valid, true);
    assert.equal(orchestrated.audit.metrics.presupuesto_usado_usd, 0);

    const rendered = await (await fetch(`${s.base}/api/films/${orchestrated.film.id}/render`, { method: 'POST' })).json();
    assert.equal(rendered.status, 'rendering');
    for (let i = 0; i < 80; i++) {
      const f = await (await fetch(`${s.base}/api/films/${orchestrated.film.id}`)).json();
      if (f.status === 'completed' || f.status === 'error') break;
      await new Promise(r => setTimeout(r, 50));
    }
    const final = await (await fetch(`${s.base}/api/films/${orchestrated.film.id}`)).json();
    assert.equal(final.status, 'completed');
    const tel = final.shots[0].telemetry;
    assert.ok(tel);
    assert.ok(tel.estimado.vramPeakMb > 0 && tel.estimado.msPerFrame > 0);
    assert.ok(tel.medido.msPerFrame > 0);
    assert.equal(tel.presupuestoUsd, 0);
    assert.equal(tel.cachePurged, true);
    assert.ok(final.manifest.telemetriaPath.includes('telemetria.jsonl'));

    const auditModels = await (await fetch(`${s.base}/api/models/audit?perfil=local_low_vram`)).json();
    assert.ok(auditModels.viables.includes('IHaBiS/MiniMax-H3-FITQ:FITQ-compact'));
    assert.ok(!auditModels.viables.includes('unsloth/MiniMax-H3-GGUF:Q4_K_M'));

    const exported = await (await fetch(`${s.base}/api/films/${orchestrated.film.id}/export`)).json();
    assert.equal(exported.downloads.length, 3);
    const dl = await fetch(`${s.base}${exported.downloads[2].url}`);
    assert.equal(dl.status, 200);
    assert.ok((await dl.text()).includes('estimado'));

    const sse = await fetch(`${s.base}/api/films/${orchestrated.film.id}/events`);
    assert.equal(sse.status, 200);
    assert.ok(sse.headers.get('content-type').includes('text/event-stream'));
    const sseText = await sse.text();
    assert.ok(sseText.includes('event: film'));

    const cal = await (await fetch(`${s.base}/api/calibracion`)).json();
    assert.equal(cal.calibrado, false);

    const brain = await (await fetch(`${s.base}/api/brain`)).json();
    assert.equal(brain.telemetria_cerebro.presupuesto_usado_usd, 0);
    assert.ok(brain.investigacion.count >= 1);
    assert.equal(brain.configuracion_hardware.perfil, 'kaggle_t4');
  } finally { await s.close(); }
});

test('job cancellation is forwarded to sd-server', async () => {
  let cancelCalled = false;
  const mock = http.createServer((req, res) => {
    const send = body => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.url === '/sdcpp/v1/capabilities') return send({ supported_modes: ['img_gen'] });
    if (req.url === '/sdcpp/v1/img_gen') {
      res.writeHead(202, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 'job_cancel_me', status: 'queued' }));
    }
    if (req.url === '/sdcpp/v1/jobs/job_cancel_me/cancel') { cancelCalled = true; return send({ status: 'cancel_requested' }); }
    if (req.url === '/sdcpp/v1/jobs/job_cancel_me') return send({ id: 'job_cancel_me', status: 'generating', progress: { stage: 'sampling' } });
    res.writeHead(404); res.end('{}');
  });
  const mockBase = await listen(mock);
  const s = await studio({ sdServerUrl: mockBase });
  try {
    const created = await (await fetch(`${s.base}/api/jobs`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'cancel test', allowPreview: false }),
    })).json();
    // Wait until the native job has been submitted before cancelling.
    for (let i = 0; i < 40 && !s.instance.jobs.jobs.get(created.id)?._nativeJobId; i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    const res = await fetch(`${s.base}/api/jobs/${created.id}/cancel`, { method: 'POST' });
    assert.equal(res.status, 200);
    for (let i = 0; i < 40 && !cancelCalled; i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(cancelCalled, true);
    for (let i = 0; i < 40 && s.instance.jobs.get(created.id)?.status !== 'cancelled'; i++) {
      await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(s.instance.jobs.get(created.id)?.status, 'cancelled');
  } finally { await s.close(); await close(mock); }
});

test('POST /api/calibracion/import calibra con telemetria real y rechaza sintetica', async () => {
  const s = await studio();
  try {
    const sintetica = JSON.stringify({
      plano_id: 1, status: 'ok', estimado: { vram_peak_mb: 5674, ms_per_frame: 294 },
      medido: { vram_peak_mb: null, ms_per_frame: 2 }, preview: false,
    });
    const r1 = await fetch(`${s.base}/api/calibracion/import`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonl: sintetica }),
    });
    assert.equal(r1.status, 422);
    assert.equal(fs.existsSync(path.join(s.dataDir, 'calibracion.json')), false);

    const real = [
      { plano_id: 1, status: 'ok', estimado: { vram_peak_mb: 5674, ram_peak_mb: 11790, ms_per_frame: 294 },
        medido: { vram_peak_mb: 6000, ram_peak_mb: 12000, ms_per_frame: 300 }, preview: false },
      { plano_id: 2, status: 'ok', estimado: { vram_peak_mb: 5674, ram_peak_mb: 11790, ms_per_frame: 294 },
        medido: { vram_peak_mb: 6500, ram_peak_mb: 12400, ms_per_frame: 320 }, preview: false },
    ].map(x => JSON.stringify(x)).join('\n');
    const r2 = await fetch(`${s.base}/api/calibracion/import`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-ndjson' }, body: real,
    });
    assert.equal(r2.status, 200);
    const body = await r2.json();
    assert.equal(body.calibrado, true);
    assert.equal(body.muestras, 2);
    assert.equal(body.vram_scale, 1.1015);
    assert.equal(body.ms_scale, 1.0544);
    assert.equal(body.presupuesto_usado_usd, 0);
    const guardado = JSON.parse(fs.readFileSync(path.join(s.dataDir, 'calibracion.json'), 'utf8'));
    assert.equal(guardado.vram_scale, body.vram_scale);
    assert.equal(guardado.ms_scale, body.ms_scale);
    assert.equal(guardado.calibrado, true);
    const r3 = await fetch(`${s.base}/api/calibracion`);
    assert.equal((await r3.json()).muestras, 2);
  } finally { await s.close(); }
});

test('Modal: el token se guarda solo en el servidor (600) y nunca se devuelve', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-home-'));
  const prevHome = process.env.HOME;
  const prevNoGh = process.env.HOLY_NO_GH_SECRETS;
  process.env.HOME = home;
  process.env.HOLY_NO_GH_SECRETS = '1';
  const s = await studio();
  try {
    const antes = await (await fetch(`${s.base}/api/modal/status`)).json();
    assert.equal(antes.configurado, false);
    assert.ok(!JSON.stringify(antes).includes('ak-'));
    const res = await fetch(`${s.base}/api/modal/credentials`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tokenId: 'ak-fake123', tokenSecret: 'as-fake456' }),
    });
    const cuerpo = await res.text();
    assert.equal(res.status, 200);
    assert.ok(!cuerpo.includes('as-fake456'));
    assert.ok(!cuerpo.includes('ak-fake123'));
    const archivo = path.join(home, '.modal.toml');
    assert.ok(fs.existsSync(archivo));
    assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
    const despues = await (await fetch(`${s.base}/api/modal/status`)).json();
    assert.equal(despues.configurado, true);
    assert.ok(!JSON.stringify(despues).includes('fake'));
    const malo = await fetch(`${s.base}/api/modal/credentials`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tokenId: 'sin-prefijo', tokenSecret: 'as-fake456' }),
    });
    assert.equal(malo.status, 400);
  } finally {
    await s.close();
    if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
    if (prevNoGh === undefined) delete process.env.HOLY_NO_GH_SECRETS; else process.env.HOLY_NO_GH_SECRETS = prevNoGh;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
