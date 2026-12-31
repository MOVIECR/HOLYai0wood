import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enriquecerGuion, resumenOrquesta, loudnormDosPasadas, FOTO, AUDIO } from '../scripts/cerebro_cine.mjs';

test('foto: soda al amanecer usa lente 50 y luz de puerta', () => {
  const e = enriquecerGuion('Dona Maria en la soda al amanecer, mostrador con vapor', 'dona_maria');
  assert.equal(e.foto.clave, 'soda_amanecer');
  assert.equal(e.foto.lente_mm, 50);
});

test('audio: dona_maria manda con su voz', () => {
  const e = enriquecerGuion('soda counter dawn', 'dona_maria');
  assert.equal(e.audio.voz.tono, 'autoridad con humor negro');
  assert.equal(e.audio.mezcla.loudness_integrado.includes('-16 LUFS'), true);
});

test('foto: la horda gana sobre otros terminos', () => {
  const e = enriquecerGuion('la horda se alimenta en la carretera', 'rome');
  assert.equal(e.foto.clave, 'horda');
  assert.equal(e.foto.lente_mm, 24);
});

test('orquesta completa: departamentos declarados', () => {
  const r = resumenOrquesta();
  assert.ok(r.departamentos_foto.includes('retrato_rome'));
  assert.deepEqual(Object.keys(FOTO).sort(), [...r.departamentos_foto].sort());
  assert.ok(AUDIO.ambientes.soda.capas.length >= 3);
});

test('blueprint: temp_k explícito por escena para el Pre-Flight Contract', () => {
  assert.equal(FOTO.retrato_rome.temp_k, 3200);
  assert.equal(FOTO.carretera_niebla.temp_k, 5600);
  const e = enriquecerGuion('Dona Maria en la soda', 'dona_maria');
  assert.equal(e.foto.temp_k, 3400);
});

test('blueprint DSP: loudnorm EBU R128 dos pasadas + sidechain -6 dB', () => {
  const malo = loudnormDosPasadas({ input_i: -20 });
  assert.equal(malo.ok, false);
  const bueno = loudnormDosPasadas({ input_i: -20.5, input_tp: -1.2, input_lra: 9.0, input_thresh: -31.0, target_offset: 0.3 });
  assert.equal(bueno.ok, true);
  assert.match(bueno.pasada2, /loudnorm=I=-16:TP=-1\.0:LRA=11/);
  assert.match(bueno.pasada2, /measured_I=-20\.5/);
  assert.match(bueno.pasada2, /linear=true/);
  assert.equal(AUDIO.mezcla.sidechain.atenuacion_db, -6);
  assert.equal(resumenOrquesta().sidechain_atenuacion_db, -6);
});
