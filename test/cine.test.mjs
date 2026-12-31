import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enriquecerGuion, resumenOrquesta, FOTO, AUDIO } from '../scripts/cerebro_cine.mjs';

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
