import assert from 'node:assert/strict';
import test from 'node:test';
import { ejecutarComando, normalizarComando, procesarUpdates } from '../src/telegram.js';

const ctxFake = {
  estado: async () => ({
    generado_en: '2026-12-31T18:00:00Z',
    runs: {
      modal: [{ estado: 'in_progress', transcurrido_min: 12, eta_restante_min: [0, 16], costo_estimado_usd: 0.5 }],
      kaggle: [{ estado: 'in_progress', transcurrido_min: 30, eta_restante_min: [15, 90], costo_estimado_usd: 0 }],
    },
    bot: { pendientes: 3, siguiente: { titulo: 'La dueña de la soda', guion: 'guion_kf11_kaggle.json' } },
    keyframes: { total: 15 },
    director: { qcVideo: { videos: [{ archivo: 'data/modal_real/shot_01.mp4', problemas: ['ruido_alto'] }] } },
    costos: { nota: 'Kaggle $0; Modal contra crédito Starter.' },
  }),
  qc: async () => ({
    videos: [{
      archivo: 'data/modal_real/shot_01.mp4',
      ruido_residuo_medio: 5.2,
      movimiento: 12.4,
      similitud_keyframe: { diff_media: 24.9 },
      problemas: ['ruido_alto'],
      recomendaciones: ['Probar flow_shift=1 + img_cfg>=2.'],
    }],
  }),
  siguiente: async () => ({ titulo: 'La dueña de la soda', guion: 'guion_kf11_kaggle.json' }),
  acciones: {
    refresh: async () => 'refrescado',
    publicar: async () => 'publicado',
    despacharKaggle: async () => 'despachado',
  },
};

test('telegram: normaliza comandos con sufijo de bot y mayúsculas', () => {
  assert.equal(normalizarComando('/ESTADO@HolyaiwoodAiestudio_bot ahora'), '/estado');
  assert.equal(normalizarComando('hola'), '');
});

test('telegram: /estado y /qc responden con el parte en vivo', async () => {
  const estado = await ejecutarComando('/estado', ctxFake);
  assert.match(estado, /Modal A100: in_progress/);
  assert.match(estado, /siguiente: La dueña de la soda/);
  const qc = await ejecutarComando('/qc', ctxFake);
  assert.match(qc, /ruido_alto/);
  assert.match(qc, /flow_shift=1/);
});

test('telegram: solo responde al chat autorizado e ignora al resto', async () => {
  const respuestas = [];
  const responder = async (chat, texto) => { respuestas.push({ chat, texto }); };
  const updates = [
    { update_id: 10, message: { text: '/ayuda', chat: { id: 999 } } },
    { update_id: 11, message: { text: '/ayuda', chat: { id: 42 } } },
  ];
  const offset = await procesarUpdates(updates, { chatIdAutorizado: '42', responder, ctx: ctxFake });
  assert.equal(respuestas.length, 1);
  assert.equal(respuestas[0].chat, 42);
  assert.match(respuestas[0].texto, /\/despachar_kaggle/);
  assert.equal(offset, 12);
});
