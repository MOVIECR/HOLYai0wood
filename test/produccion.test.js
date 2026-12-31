import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildProduccionEstado } from '../src/produccion.js';

test('produccion: inventaria keyframes, estima ETA/costo y publica cast+bot', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holy-prod-'));
  try {
    fs.mkdirSync(path.join(root, 'data', 'keyframes'), { recursive: true });
    fs.mkdirSync(path.join(root, 'data', 'demo'), { recursive: true });
    fs.mkdirSync(path.join(root, 'data', 'produccion'), { recursive: true });
    fs.writeFileSync(path.join(root, 'data', 'keyframes', 'kf01_soda_rome_1344.jpg'), 'fake-jpg');
    fs.writeFileSync(path.join(root, 'data', 'demo', 'modal_kf01_anim.mp4'), 'fake-mp4');
    fs.writeFileSync(
      path.join(root, 'data', 'produccion', 'cola.json'),
      JSON.stringify({
        ventana_bot_cr: '08:00-18:00 America/Costa_Rica',
        nota: 'bot de prueba',
        items: [{ orden: 1, id: 'kf01', titulo: 'La soda', guion: 'guion_kf01_kaggle.json', estado: 'pendiente' }],
      }),
    );
    const now = new Date('2026-12-31T18:00:00Z');
    const estado = buildProduccionEstado({
      root,
      now,
      runsModal: [{
        databaseId: 123,
        status: 'in_progress',
        conclusion: null,
        createdAt: '2026-12-31T17:30:00Z',
        updatedAt: '2026-12-31T17:59:00Z',
        url: 'https://example.invalid/runs/123',
      }],
      runsKaggle: [],
    });

    assert.equal(estado.keyframes.total, 1);
    assert.equal(estado.keyframes.items[0].titulo, 'La soda');
    assert.equal(estado.runs.modal[0].transcurrido_min, 30);
    assert.deepEqual(estado.runs.modal[0].eta_restante_min, [0, 10]);
    assert.ok(estado.runs.modal[0].costo_estimado_usd > 0);
    assert.equal(estado.bot.siguiente.id, 'kf01');
    assert.equal(estado.bot.pendientes, 1);
    assert.ok(estado.cast.some((p) => p.nombre.includes('Doña María')));
    assert.ok(estado.cast.some((p) => p.nombre.includes('Zombis femeninas')));
    assert.equal(estado.audio.genera_audio, true);
    assert.ok(estado.modelos.length >= 3);
    assert.equal(estado.producciones[0].existe, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
