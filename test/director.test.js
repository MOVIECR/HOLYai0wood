import assert from 'node:assert/strict';
import test from 'node:test';
import {
  construirPromptImagen,
  construirPromptVideo,
  promptSeguro,
  resumenDirector,
} from '../src/director.js';

test('director: el prompt seguro quita gatillos del filtro sin perder la idea', () => {
  const prompt = construirPromptImagen({
    personajes: ['dona'],
    accion: 'holding a kitchen knife, sexy and rotten zombie silhouettes outside',
  });
  assert.ok(!/sexy/i.test(prompt));
  assert.ok(!/rotten/i.test(prompt));
  assert.match(prompt, /glamorous mature Costa Rican soda owner/);
  assert.match(prompt, /ruined/);
  assert.match(prompt, /real skin pores/);
  assert.match(prompt, /Lizano/);
});

test('director: piso 2 de video permite acción fuerte y mete el diálogo hablado', () => {
  assert.match(promptSeguro('the horde is eating brains in fog'), /hunched over a fallen figure/);
  const video = construirPromptVideo({
    movimiento: 'slow push-in',
    accionFuerte: 'the horde swarms a fallen silhouette',
    dialogo: 'Pura vida. Maldita muerte.',
  });
  assert.match(video, /Spoken dialogue in Costa Rican Spanish/);
  assert.match(video, /Pura vida/);
});

test('director: la biblia bloquea los canónicos de cada personaje', () => {
  const resumen = resumenDirector();
  const rome = resumen.personajes.find((p) => p.nombre.includes('Rome'));
  assert.ok(rome.canonico.includes('kf15'));
  assert.ok(resumen.personajes.some((p) => p.nombre.includes('Doña María')));
  assert.ok(resumen.lecciones.some((l) => l.resultado === 'bloqueado'));
  assert.ok(resumen.reglas.some((r) => r.includes('verbatim')));
});
