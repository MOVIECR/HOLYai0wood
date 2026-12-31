import test from 'node:test';
import assert from 'node:assert/strict';
import { listRecipes, recipeById, applyRecipe, alignMultiple, alignH3Frames, HARDWARE_PROFILES, SOURCES } from '../src/recipes.js';

test('recipe catalog covers MiniMax-H3 and LLaDA-Image with component slots', () => {
  const ids = listRecipes().map(r => r.id);
  for (const id of [
    'minimax-h3-fl2va', 'minimax-h3-ref2va', 'minimax-h3-image',
    'llada-image-turbo', 'llada-image', 'default',
  ]) assert.ok(ids.includes(id), `missing recipe ${id}`);
  for (const r of listRecipes().filter(r => r.family !== 'Generic')) {
    assert.ok(r.components.length >= 3, `${r.id} has component slots`);
    assert.ok(r.docsUrl, `${r.id} has docs link`);
  }
  assert.ok(HARDWARE_PROFILES.length >= 2);
  assert.ok(SOURCES.some(s => s.url.includes('awesome-minimax-H3')));
  assert.ok(SOURCES.some(s => s.url.includes('minimax-h3-16gb')));
  assert.ok(SOURCES.some(s => s.url.includes('llada_image.md#image-editing')));
});

test('alignment helpers respect 32-pixel and 17k+5 frame grids', () => {
  assert.equal(alignMultiple(1000, 32), 1024);
  assert.equal(alignMultiple(1024, 16), 1024);
  assert.equal(alignH3Frames(5), 5);
  assert.equal(alignH3Frames(6), 22);
  assert.equal(alignH3Frames(56), 56);
  assert.equal(alignH3Frames(57), 73);
});

test('MiniMax-H3 FL2VA recipe enforces video constraints', () => {
  const spec = applyRecipe({
    recipe: 'minimax-h3-fl2va', mode: 'video', prompt: 'dolly shot',
    width: 1000, height: 500, steps: 20, cfg: 1, videoFrames: 30, fps: 30,
  });
  assert.equal(spec.kind, 'vid_gen');
  assert.equal(spec.width, 1024);
  assert.equal(spec.height, 512);
  assert.equal(spec.videoFrames, 39); // 5 + 17*2
  assert.equal(spec.fps, 24);
  assert.equal(spec.flowShift, 12);
  assert.equal(spec.sampler, 'euler');
});

test('LLaDA-Image Turbo edit recipe enforces 32-divisible editing size', () => {
  const spec = applyRecipe({
    recipe: 'llada-image-turbo', mode: 'edit', prompt: 'change the sign',
    width: 1000, height: 1000, steps: 4, cfg: 1,
  });
  assert.equal(spec.kind, 'img_gen');
  assert.equal(spec.width, 1024);
  assert.equal(spec.height, 1024);
  assert.equal(spec.scheduler, 'llada_image');
});

test('MiniMax-H3 Image recipe applies custom sigma schedule', () => {
  const spec = applyRecipe({ recipe: 'minimax-h3-image', mode: 'edit', prompt: 'edit', width: 1024, height: 1024 });
  assert.equal(spec.steps, 6);
  assert.equal(spec.cfg, 1);
  assert.equal(spec.customSigmas.length, 7);
  assert.equal(recipeById('minimax-h3-image').inputs.refImages, true);
});

test('unknown recipe falls back to generic mode inference', () => {
  const spec = applyRecipe({ recipe: 'does-not-exist', mode: 'video', prompt: 'x', width: 768, height: 432 });
  assert.equal(spec.kind, 'vid_gen');
  assert.equal(spec.width, 768);
});
