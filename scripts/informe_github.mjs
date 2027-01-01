#!/usr/bin/env node
// Workaround de notificación SIN secretos extra: el cerebro escribe el
// informe técnico vivo como comentario en un issue fijo de GitHub
// ("📋 Informe técnico vivo — HOLYai0wood"), usando el GITHUB_TOKEN que
// Actions ya trae (permissions issues:write). Cero credenciales que pegar,
// cero permiso que pedirle al dueño: autonomía total de reporte.
//
// Anti-spam: deduplica por SHA-256 del informe normalizado (sin la línea
// de fecha) guardado en data/produccion/informe_github.json (commiteado
// por el bot). Si nada cambió, no comenta. Guarded: cualquier fallo de
// gh/red imprime {ok:false} y sale 0, jamás tumba el tick.
// Uso: node scripts/informe_github.mjs [--forzar]
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leerJson = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return fallback; }
};
const escribirAtomico = (ruta, contenido) => {
  const tmp = `${ruta}.tmp.${process.pid}`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, contenido); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, ruta);
};
const gh = (args, timeout = 60000) => spawnSync('gh', args, {
  cwd: ROOT, encoding: 'utf8', timeout, env: process.env,
});

const TITULO = '📋 Informe técnico vivo — HOLYai0wood';
const reporteRel = 'data/produccion/reporte_tecnico.md';
const reporte = fs.existsSync(path.join(ROOT, reporteRel))
  ? fs.readFileSync(path.join(ROOT, reporteRel), 'utf8') : '';
if (!reporte) {
  console.log(JSON.stringify({ ok: false, motivo: 'sin_reporte' }));
  process.exit(0);
}
const videoRel = ['data/demo/master_kf11_dona_maria.mp4', 'data/demo/pura_vida_cotika.mp4', 'data/demo/ab2_kf15_fase2.mp4']
  .filter((f) => fs.existsSync(path.join(ROOT, f)))
  .sort((a, b) => fs.statSync(path.join(ROOT, a)).mtimeMs - fs.statSync(path.join(ROOT, b)).mtimeMs)[0];
const hash = crypto.createHash('sha256')
  .update(reporte.split('\n').slice(1).join('\n')).update(videoRel || '').digest('hex');

const estadoRel = 'data/produccion/informe_github.json';
const previo = leerJson(estadoRel, {});
if (previo.hash === hash && !process.argv.includes('--forzar') && previo.numero) {
  console.log(JSON.stringify({ ok: true, omitido: 'informe_sin_cambios', numero: previo.numero, hash: hash.slice(0, 12) }));
  process.exit(0);
}

const hashGit = (spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
const enlaceVideo = videoRel
  ? `https://github.com/MOVIECR/HOLYai0wood/blob/${hashGit || 'arena/d26a3883-holyai0wood'}/${videoRel}` : null;
const estado = leerJson('data/produccion/estado.json', {});
const meta = leerJson('data/produccion/meta_qa.json', null);
const tend = leerJson('data/produccion/tendencias.json', null);
const sug = leerJson('data/produccion/sugerencias.json', null);
const bb = leerJson('data/produccion/blackboard_resumen.json', null);
const m = estado.runs?.modal?.[0]; const k = estado.runs?.kaggle?.[0];
const itinerario = [
  `## 🎬 Itinerario vivo — ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  '',
  `- **Modal** #${m?.run_id || 's/d'}: ${m?.estado || 's/d'}${m?.conclusion ? ` (${m.conclusion})` : ''} · **Kaggle**: ${k?.estado || 's/d'}`,
  `- **Bot**: ${estado.bot?.pendientes ?? 's/d'} en cola · siguiente: ${estado.bot?.siguiente?.titulo || 's/d'}`,
  meta ? `- **Meta-QA**: ${meta.score}/100 · canary ok=${meta.canary?.ok} · CUSUM alerta=${meta.cusum?.alerta}` : null,
  tend?.top_tendencia ? `- **Tendencias**: ${tend.top_tendencia} P=${tend.temas?.[tend.top_tendencia]?.prob_crecimiento_30d}` : null,
  sug?.thompson?.siguiente ? `- **Thompson**: siguiente brazo \`${sug.thompson.siguiente.brazo}\`` : null,
  bb ? `- **Blackboard**: tareas ${JSON.stringify(bb.tareas_por_estado || {})} · circuitos abiertos: ${(bb.circuitos_abiertos || []).join(', ') || 'ninguno'}` : null,
  enlaceVideo ? `- 🎥 **Video**: ${enlaceVideo}` : null,
  `- 🌐 **Web**: https://moviecr.github.io/HOLYai0wood/`,
  '',
  '---',
  '',
].filter((x) => x !== null).join('\n');

const cuerpo = `${itinerario}\n${reporte}`.slice(0, 64000);
const tmpBody = path.join(os.tmpdir(), `informe_holy_${process.pid}.md`);
fs.writeFileSync(tmpBody, cuerpo);

try {
  // Issue vivo: buscar por título exacto entre los abiertos.
  let numero = null; let url = previo.url || null; let accion = 'comentado';
  const lista = gh(['issue', 'list', '--state', 'open', '--limit', '50', '--json', 'number,title']);
  if (lista.status === 0) {
    const abiertos = JSON.parse(lista.stdout || '[]');
    const hallado = abiertos.find((i) => i.title === TITULO);
    if (hallado) numero = hallado.number;
  }
  if (!numero) {
    const creado = gh(['issue', 'create', '--title', TITULO, '--body-file', tmpBody]);
    const salida = (creado.stdout || '') + (creado.stderr || '');
    const match = salida.match(/\/issues\/(\d+)/);
    if (match) { numero = Number(match[1]); accion = 'creado'; }
    const urlMatch = salida.match(/https:\/\/github\.com\/\S+/);
    if (urlMatch) url = urlMatch[0];
    if (!numero) throw new Error(`gh issue create sin numero: ${salida.slice(0, 200)}`);
  }
  if (accion !== 'creado') {
    const comentado = gh(['issue', 'comment', String(numero), '--body-file', tmpBody]);
    if (comentado.status !== 0) throw new Error(`gh issue comment fallo: ${String(comentado.stderr || '').slice(0, 200)}`);
    url = url || `https://github.com/MOVIECR/HOLYai0wood/issues/${numero}`;
  }
  escribirAtomico(path.join(ROOT, estadoRel), JSON.stringify({
    hash, numero, url, accion, actualizado: new Date().toISOString(),
  }, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, accion, numero, url, hash: hash.slice(0, 12) }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, motivo: String(e?.message || e).slice(0, 200) }));
} finally {
  try { fs.unlinkSync(tmpBody); } catch { /* noop */ }
}
process.exit(0);
