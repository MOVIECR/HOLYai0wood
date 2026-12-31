import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SdEngine, EngineError } from '../src/engine.js';
import { renderConceptFrame, scanModelDir } from '../src/catalog.js';

function mockFetch(handler) {
  return async (url, init = {}) => {
    const path = new URL(String(url)).pathname;
    const res = await handler(path, init);
    return {
      ok: (res.status ?? 200) >= 200 && (res.status ?? 200) < 300,
      status: res.status ?? 200,
      text: async () => (typeof res.body === 'string' ? res.body : JSON.stringify(res.body ?? {})),
    };
  };
}

test('buildNativeRequest maps studio parameters to sdcpp img_gen schema', () => {
  const engine = new SdEngine();
  const body = engine.buildNativeRequest({
    mode: 'image',
    prompt: 'a cat',
    negativePrompt: 'blurry',
    width: 832,
    height: 480,
    steps: 28,
    cfg: 7.5,
    seed: 42,
    batchCount: 2,
    sampler: 'euler_a',
    scheduler: 'karras',
    initImage: 'data:image/png;base64,AAAA',
    strength: 0.6,
  });
  assert.equal(body.prompt, 'a cat');
  assert.equal(body.negative_prompt, 'blurry');
  assert.equal(body.width, 832);
  assert.equal(body.height, 480);
  assert.equal(body.batch_count, 2);
  assert.equal(body.seed, 42);
  assert.equal(body.strength, 0.6);
  assert.equal(body.init_image, 'data:image/png;base64,AAAA');
  assert.equal(body.sample_params.sample_method, 'euler_a');
  assert.equal(body.sample_params.scheduler, 'karras');
  assert.equal(body.sample_params.sample_steps, 28);
  assert.equal(body.sample_params.guidance.txt_cfg, 7.5);
  assert.equal(body.output_format, 'png');
});

test('buildNativeRequest maps video parameters and omits batch_count', () => {
  const body = new SdEngine().buildNativeRequest({
    mode: 'video', prompt: 'rain', videoFrames: 49, fps: 24, steps: 12,
  });
  assert.equal('batch_count' in body, false);
  assert.equal(body.video_frames, 49);
  assert.equal(body.fps, 24);
  assert.equal(body.output_format, 'webm');
});

test('buildNativeRequest maps H3 FL2VA and LLaDA edit conditioning inputs', () => {
  const engine = new SdEngine();
  const fl2va = engine.buildNativeRequest({
    kind: 'vid_gen', mode: 'video', prompt: 'a dolly shot',
    width: 1344, height: 768, videoFrames: 56, fps: 24,
    flowShift: 12, initImage: 'data:image/png;base64,AAAA', endImage: 'data:image/png;base64,BBBB',
  });
  assert.equal(fl2va.init_image, 'data:image/png;base64,AAAA');
  assert.equal(fl2va.end_image, 'data:image/png;base64,BBBB');
  assert.equal(fl2va.sample_params.flow_shift, 12);
  assert.equal('strength' in fl2va, false);

  const edit = engine.buildNativeRequest({
    kind: 'img_gen', mode: 'edit', prompt: "change the sign to 'sd.cpp'",
    steps: 4, cfg: 1, refImages: ['data:image/png;base64,CCCC'],
  });
  assert.deepEqual(edit.ref_images, ['data:image/png;base64,CCCC']);
  assert.equal('init_image' in edit, false);
  assert.equal(edit.sample_params.sample_steps, 4);
  assert.equal(edit.sample_params.guidance.txt_cfg, 1);

  const h3image = engine.buildNativeRequest({
    kind: 'img_gen', mode: 'edit', prompt: 'edit', customSigmas: [1, 0.5, 0],
  });
  assert.deepEqual(h3image.sample_params.custom_sigmas, [1, 0.5, 0]);
});

test('buildSdapiRequest chooses img2img when init image is present', () => {
  const engine = new SdEngine();
  const txt = engine.buildSdapiRequest({ prompt: 'hello', batchCount: 3, cfg: 9 });
  assert.equal(txt.path, '/sdapi/v1/txt2img');
  assert.equal(txt.body.batch_size, 3);
  assert.equal(txt.body.cfg_scale, 9);

  const img = engine.buildSdapiRequest({ prompt: 'hello', initImage: 'AAAA', strength: 0.4 });
  assert.equal(img.path, '/sdapi/v1/img2img');
  assert.deepEqual(img.body.init_images, ['AAAA']);
  assert.equal(img.body.denoising_strength, 0.4);
});

test('decodeMedia handles native images, video payloads and sdapi images', () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  const native = SdEngine.decodeMedia({ images: [{ index: 0, b64_json: png }] }, 'sdcpp');
  assert.equal(native.length, 1);
  assert.equal(native[0].ext, 'png');
  assert.equal(native[0].buffer.subarray(1, 4).toString(), 'PNG');

  const video = SdEngine.decodeMedia({ b64_json: 'AAAA', mime_type: 'video/webm' }, 'sdcpp');
  assert.equal(video[0].ext, 'webm');

  const sdapi = SdEngine.decodeMedia({ images: [`data:image/jpeg;base64,${png}`] }, 'sdapi');
  assert.equal(sdapi[0].mimeType, 'image/jpeg');
  assert.equal(sdapi[0].ext, 'jpg');
});

test('probe discovers native capabilities and falls back to sdapi', async () => {
  const native = new SdEngine({
    fetchImpl: mockFetch(async path => {
      if (path === '/sdcpp/v1/capabilities') return { body: { supported_modes: ['img_gen'], samplers: ['euler_a'] } };
      if (path === '/sdapi/v1/samplers') return { body: [{ name: 'euler_a' }] };
      return { body: [] };
    }),
  });
  const result = await native.probe();
  assert.equal(result.native, true);
  assert.equal(result.capabilities.supported_modes[0], 'img_gen');
  assert.equal(result.discovery.samplers.length, 1);

  const legacy = new SdEngine({
    fetchImpl: mockFetch(async path => {
      if (path === '/sdcpp/v1/capabilities') return { status: 404, body: {} };
      if (path === '/sdapi/v1/options') return { body: { samples_format: 'png' } };
      return { body: [] };
    }),
  });
  const fallback = await legacy.probe();
  assert.equal(fallback.native, false);
  assert.equal(fallback.reachable, true);

  const offline = new SdEngine({ fetchImpl: mockFetch(() => { throw new Error('ECONNREFUSED'); }) });
  await assert.rejects(() => offline.probe(), EngineError);
});

test('renderConceptFrame is deterministic and includes label', () => {
  const spec = { prompt: 'neo-noir rain', seed: 1234, width: 640, height: 360, mode: 'image' };
  const a = renderConceptFrame(spec).buffer.toString('utf8');
  const b = renderConceptFrame(spec).buffer.toString('utf8');
  assert.equal(a, b);
  assert.match(a, /CONCEPT PREVIEW/);
  assert.match(a, /SEED 1234/);
  assert.notEqual(a, renderConceptFrame({ ...spec, seed: 9999 }).buffer.toString('utf8'));
});

test('scanModelDir lists supported weight files by category', () => {
  const dir = path.join(os.tmpdir(), `holyai0wood-scan-${Date.now()}`);
  fs.mkdirSync(`${dir}/checkpoints`, { recursive: true });
  fs.writeFileSync(`${dir}/checkpoints/demo.safetensors`, '');
  fs.writeFileSync(`${dir}/checkpoints/readme.txt`, '');
  try {
    assert.deepEqual(scanModelDir(dir), { checkpoints: ['demo.safetensors'] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
