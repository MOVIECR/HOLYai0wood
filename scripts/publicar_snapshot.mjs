#!/usr/bin/env node
// Construye un snapshot web estático de la producción (dist-sitio/) para
// publicar en GitHub Pages / Surge / Vercel: estado con ETA, reparto,
// keyframes y cola del bot. Sin dependencias (Node >= 18).
// Uso: node scripts/publicar_snapshot.mjs [--out=dist-sitio]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProduccionEstado } from '../src/produccion.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.find((a) => a.startsWith('--out='))?.slice('--out='.length);
const OUT = path.resolve(ROOT, outArg || 'dist-sitio');
if (!OUT.startsWith(ROOT + path.sep)) {
  throw new Error(`--out debe vivir dentro del repo: ${OUT}`);
}
const branch = process.env.HOLY_BRANCH
  || (spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim()
  || 'arena/d26a3883-holyai0wood';

function runsWorkflow(workflow) {
  const r = spawnSync('gh', [
    'run', 'list', '--workflow', workflow, '--branch', branch, '--limit', '2',
    '--json', 'databaseId,status,conclusion,createdAt,updatedAt,url',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 30000, env: process.env });
  if (r.status !== 0) return [];
  try { return JSON.parse(r.stdout || '[]'); } catch { return []; }
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const estado = buildProduccionEstado({
  root: ROOT,
  runsModal: runsWorkflow('modal-render.yml'),
  runsKaggle: runsWorkflow('run-kaggle.yml'),
});

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'keyframes'), { recursive: true });
for (const kf of estado.keyframes.items) {
  const src = path.join(ROOT, 'data', 'keyframes', kf.nombre);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(OUT, 'keyframes', kf.nombre));
}
fs.writeFileSync(path.join(OUT, 'estado.json'), JSON.stringify(estado, null, 2) + '\n');
// Último video limpio reproducible en la propia página (master kf11 > AB2).
const VIDEO_PUB = ['data/demo/master_kf11_dona_maria.mp4', 'data/demo/pura_vida_corto.mp4', 'data/demo/ab2_kf15_fase2.mp4']
  .filter((f) => fs.existsSync(path.join(ROOT, f)))
  .sort((a, b) => fs.statSync(path.join(ROOT, a)).mtimeMs - fs.statSync(path.join(ROOT, b)).mtimeMs)[0];
if (VIDEO_PUB) {
  fs.mkdirSync(path.join(OUT, 'video'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, VIDEO_PUB), path.join(OUT, 'video', path.basename(VIDEO_PUB)));
}

function tarjetaRun(run) {
  const eta = run.estado === 'completed'
    ? (run.conclusion === 'success' ? 'Completado ✓' : `Terminado (${run.conclusion || '—'})`)
    : (run.eta_restante_min ? `ETA ~${run.eta_restante_min[0]}–${run.eta_restante_min[1]} min` : 'ETA calculando…');
  const costo = run.costo_estimado_usd > 0 ? ` · costo estimado $${run.costo_estimado_usd.toFixed(4)} USD` : '';
  const enlace = run.url ? ` · <a href="${esc(run.url)}">run #${esc(run.run_id)}</a>` : '';
  return `<div class="run"><strong>${esc(run.titulo)}</strong> — ${esc(run.detalle)}<br>
    Estado: <strong>${esc(run.estado)}</strong>${enlace}<br>
    Transcurrido: ${run.transcurrido_min ?? '—'} min · <strong>${esc(eta)}</strong>${costo}</div>`;
}

const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(estado.obra)} · HOLYai0wood en vivo</title>
<style>
  body{font-family:system-ui,sans-serif;background:#0b0b0d;color:#eee;margin:0;padding:24px;max-width:1100px;margin-inline:auto}
  a{color:#ff5a5a} .run{border:1px solid #333;border-radius:10px;padding:12px;margin:10px 0;background:#141417}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px}
  figure{margin:0} img{width:100%;border-radius:10px;display:block}
  figcaption{font-size:13px;opacity:.85;margin-top:6px} .muted{opacity:.65;font-size:13px}
</style></head><body>
<h1>🎬 ${esc(estado.obra)}</h1>
<p>${esc(estado.lema)}</p>
<p class="muted">Snapshot público · actualizado ${esc(estado.generado_en)} · rama ${esc(branch)} · El Studio completo vive en HOLYai0wood Studio (puerto 3000).</p>
<h2>Producción en vivo</h2>
${[...estado.runs.modal, ...estado.runs.kaggle].map(tarjetaRun).join('') || '<p>Sin runs recientes.</p>'}
${VIDEO_PUB ? `<h2>🎬 Último video</h2><p><video controls preload="metadata" width="100%" style="max-width:960px;border-radius:12px;background:#000" src="video/${esc(path.basename(VIDEO_PUB))}"></video><br><span class="muted">${esc(VIDEO_PUB)}</span></p>` : ''}
<h2>Reparto</h2>
<ul>${estado.cast.map((p) => `<li><strong>${esc(p.nombre)}</strong> (${esc(p.rol)}): ${esc(p.nota)}</li>`).join('')}</ul>
<h2>Frames clave (${estado.keyframes.total})</h2>
<div class="grid">
${estado.keyframes.items.map((k) => `<figure><img loading="lazy" src="keyframes/${esc(k.nombre)}" alt="${esc(k.titulo)}"><figcaption>${esc(k.titulo)}<br><span class="muted">${esc(k.nombre)}</span></figcaption></figure>`).join('')}
</div>
<h2>Bot por turnos y modelos</h2>
<p>Pendientes en cola Kaggle: <strong>${estado.bot.pendientes}</strong> · Siguiente: <strong>${esc(estado.bot.siguiente?.titulo || '—')}</strong></p>
<ul>${estado.modelos.map((m) => `<li><strong>${esc(m.nombre)}</strong> · ${esc(m.donde)} · <em>${esc(m.estado)}</em></li>`).join('')}</ul>
<p class="muted">💵 ${esc(estado.costos.nota)}</p>
<p class="muted">🎙 ${esc(estado.audio.nota)}</p>
</body></html>
`;

fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(JSON.stringify({ ok: true, out: path.relative(ROOT, OUT), keyframes: estado.keyframes.items.length, video: VIDEO_PUB, generado_en: estado.generado_en }));
