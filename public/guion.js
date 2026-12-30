const $ = id => document.getElementById(id);
const GROQ_KEY_STORE = 'holyai0wood:groqKey';

let catalog = { perfiles: [], models: [], groqModels: [] };
let activeFilm = null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (data.errors || []).join('; ') || `HTTP ${res.status}`);
  return data;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  setTimeout(() => el.remove(), 6000);
  $('toasts').append(el);
}

function currentContract() {
  try { return JSON.parse($('g-json').value); }
  catch (err) { throw new Error(`JSON inválido: ${err.message}`); }
}

function collectBrief() {
  const profile = $('g-profile').value;
  return {
    proyecto_id: $('g-title').value.trim(),
    title: $('g-title').value.trim(),
    genre: $('g-genre').value.trim(),
    synopsis: $('g-synopsis').value.trim(),
    language: $('g-language').value,
    tone: $('g-tone').value,
    continuity: $('g-subject').value.trim(),
    subject: $('g-subject').value.trim(),
    lighting: $('g-lighting').value.trim(),
    numScenes: Number($('g-scenes').value) || 6,
    clipSeconds: Number($('g-seconds').value) || 10,
    dialogue: $('g-dialogue').value.split(/\n+/).map(s => s.trim()).filter(Boolean),
    perfil: profile,
    modelo: $('g-model').value,
    pasos_inferencia: Number($('g-steps').value) || 8,
    usar_light_vae: $('g-lightvae').value === 'true',
  };
}

let liveStream = null;

async function syncHardwareForm(profileId) {
  const profile = (catalog.profiles || []).find(p => p.id === profileId);
  if (!profile) return;
  $('g-steps').value = String(profile.pasos || 8);
  $('g-lightvae').value = profile.usarLightVae ? 'true' : 'false';
  try {
    const audit = await api(`/api/models/audit?perfil=${encodeURIComponent(profileId)}&pasos=${profile.pasos || 8}`);
    const viable = audit.models.filter(m => m.footprint.estado === 'optimo');
    $('g-model').innerHTML = (viable.length ? viable : audit.models).map(m =>
      `<option value="${esc(m.id)}">${esc(m.id)} · ${m.footprint.vramPeakMb} MB · ${m.footprint.msPerFrame} ms/f</option>`).join('');
    const preferred = audit.viables.includes(profile.modelo) ? profile.modelo : audit.viables[0];
    if (preferred) $('g-model').value = preferred;
  } catch {
    $('g-model').innerHTML = (catalog.models || []).map(m =>
      `<option value="${esc(m.id)}">${esc(m.id)}</option>`).join('');
  }
}

function watchFilmLive(filmId) {
  if (liveStream) liveStream.close();
  if (typeof EventSource === 'undefined') return;
  liveStream = new EventSource(`/api/films/${encodeURIComponent(filmId)}/events`);
  liveStream.addEventListener('film', e => {
    const f = JSON.parse(e.data);
    const done = (f.shots || []).filter(s => s.status === 'completed').length;
    const failed = (f.shots || []).filter(s => s.status === 'failed' || s.status === 'burned').length;
    const tel = (f.shots || []).filter(s => s.telemetry).slice(-1)[0]?.telemetry;
    $('g-source-note').textContent = `Cerebro en vivo · ${done}/${f.shots.length} planos · ${failed} bloqueados`
      + (tel ? ` · estimado ${tel.estimado.vramPeakMb} MB / ${tel.estimado.msPerFrame} ms-f`
        + ` · medido ${tel.medido.vramPeakMb ?? '—'} MB / ${tel.medido.msPerFrame ?? '—'} ms-f` : '');
    if (!f.rendering) {
      liveStream.close();
      liveStream = null;
      if (f.manifest) $('g-export').innerHTML =
        `<a class="btn btn-ghost btn-sm" href="/api/films/${encodeURIComponent(filmId)}/download?file=manifest.json">manifest.json ↙</a> `
        + `<a class="btn btn-ghost btn-sm" href="/api/films/${encodeURIComponent(filmId)}/download?file=assemble.sh">assemble.sh ↙</a> `
        + `<a class="btn btn-ghost btn-sm" href="/api/films/${encodeURIComponent(filmId)}/download?file=telemetria.jsonl">telemetria.jsonl ↙</a>`;
    }
  });
  liveStream.onerror = () => { if (liveStream) { liveStream.close(); liveStream = null; } };
}

function renderMetrics(audit, sourceInfo = '') {
  const m = audit?.metrics || {};
  const c = audit?.contract || {};
  const t = c.telemetria_cerebro || {};
  $('g-metrics').innerHTML = `
    <div class="metric ${m.estado === 'alerta_memoria' ? 'warn' : ''}">
      <span>estado_sistema</span><strong>${esc(m.estado || t.estado_sistema || '—')}</strong></div>
    <div class="metric"><span>presupuesto_usado_usd</span><strong>$${Number(t.presupuesto_usado_usd || 0).toFixed(2)}</strong></div>
    <div class="metric"><span>VRAM pico / presupuesto</span><strong>${m.vramPeakMb ?? '—'} / ${m.vramBudgetMb ?? '—'} MB</strong></div>
    <div class="metric"><span>RAM pico / presupuesto</span><strong>${m.ramPeakMb ?? '—'} / ${m.ramBudgetMb ?? '—'} MB</strong></div>
    <div class="metric"><span>ms / fotograma</span><strong>${m.msPerFrame ?? '—'} ms</strong></div>
    <div class="metric"><span>Frames totales / tiempo</span><strong>${m.totalFrames ?? '—'} f · ${m.estimatedRenderMinutes ?? '—'} min</strong></div>
    ${sourceInfo ? `<div class="metric wide"><span>origen del guion</span><strong>${esc(sourceInfo)}</strong></div>` : ''}`;
  const msgs = [
    ...(audit?.errors || []).map(e => `✗ ${e}`),
    ...(audit?.warnings || []).map(w => `⚠ ${w}`),
  ];
  $('g-errors').innerHTML = msgs.map(s => `<div class="g-msg ${s.startsWith('✗') ? 'err' : ''}">${esc(s)}</div>`).join('');
}

async function init() {
  try {
    catalog = await api('/api/contract/template');
    $('g-profile').innerHTML = catalog.perfiles.map(id => `<option value="${esc(id)}">${esc(id)}</option>`).join('');
    $('g-model').innerHTML = (await api('/api/profiles')).models.map(m =>
      `<option value="${esc(m.id)}">${esc(m.id)} · ${(m.weightsMb / 1024).toFixed(1)} GB</option>`).join('');
    $('g-groq-model').innerHTML = catalog.groqModels.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
    $('g-groq-key').value = localStorage.getItem(GROQ_KEY_STORE) || '';
    $('g-profile').value = 'kaggle_t4';
    syncHardwareForm('kaggle_t4');
    const [cal, brain, demo, cog] = await Promise.all([
      api('/api/calibracion'), api('/api/brain'),
      api('/api/demo/metadata'), api('/api/cognitive'),
    ]);
    $('g-calib').textContent = cal.calibrado
      ? `Calibración activa · ${cal.muestras} muestras · vram_scale ${cal.vram_scale} · ms_scale ${cal.ms_scale}`
      : `Calibración pendiente de telemetría real · investigación: ${brain.investigacion?.count || 0} repos (${brain.investigacion?.integrables || 0} integrables)`;
    if (demo.contrato) $('g-json').value = JSON.stringify(demo.contrato, null, 2);
    const d = demo.mediciones || demo.demo || {};
    $('demo-meta').innerHTML = `<strong>${esc(d.resolucion || '768x448')} · ${esc(d.fps || 24)} fps · ${esc(d.frames_totales || 0)} frames · ${esc(d.duracion_segundos || 0)} s · ${esc(d.tamano_mb || 0)} MB</strong>
      · Estilo: <strong>${esc(d.estilo || 'ultra_gore_color')}</strong> (blanco y negro: ${d.blanco_y_negro ? 'SÍ' : 'NO'}, ultra gore: ${d.ultra_gore ? 'SÍ' : 'NO'})
      · Motor: ${esc(d.motor || 'concept frames PIL + ffmpeg')} · $0.00<br>
      Medición local: CPU ${esc(cog.mediciones?.entorno_local?.cpu || '?')} · ${esc(cog.mediciones?.entorno_local?.nucleos || '?')} núcleos ·
      RAM ${esc(cog.mediciones?.entorno_local?.ram_total_mb || '?')} MB · GPU local: ${cog.mediciones?.entorno_local?.gpu_local ? 'SÍ' : 'NO'} ·
      memoria TSV: ${cog.memoria_total || 0} reglas`;
    if (cog.auditoria_colab) {
      $('k-audit-out').textContent = `Última auditoría Colab ingestada:\n` + JSON.stringify({
        gpu: cog.auditoria_colab.hardware?.gpu_nombre,
        vram_mb: cog.auditoria_colab.hardware?.vram_mb,
        ram_mb: cog.auditoria_colab.hardware?.ram_mb,
        modelo: cog.auditoria_colab.contrato?.modelo_automatico,
        build_rc: cog.auditoria_colab.compilacion?.rc,
        render_real: cog.auditoria_colab.render?.inferencia_real,
        diagnosticos: cog.auditoria_colab.diagnosticos?.map(x => `${x.id} (impact=${x.impact_score})`),
      }, null, 2);
    }
  } catch (err) {
    toast(`Catálogo no disponible: ${err.message}`, 'error');
  }
}

$('g-calib-import').addEventListener('click', async () => {
  const jsonl = $('g-telemetry').value.trim();
  if (!jsonl) { toast('Pega primero el JSONL de telemetría real', 'error'); return; }
  try {
    const r = await api('/api/calibracion/import', { method: 'POST', body: { jsonl } });
    $('g-calib-result').textContent = `Calibrado · ${r.muestras} muestras · vram_scale ${r.vram_scale} · ms_scale ${r.ms_scale} · $0.00`;
    $('g-calib').textContent = `Calibración activa · ${r.muestras} muestras · vram_scale ${r.vram_scale} · ms_scale ${r.ms_scale}`;
    toast('Calibración real aplicada', 'ok');
  } catch (err) {
    $('g-calib-result').textContent = `No se calibró: ${err.message}`;
    toast(err.message, 'error');
  }
});

// Herramienta Kaggle Public API (token local del servidor, nunca en el navegador)
function showKaggle(data) { $('k-out').textContent = JSON.stringify(data, null, 2); }
$('k-check').addEventListener('click', async () => {
  try { showKaggle(await api('/api/kaggle/token', { method: 'POST', body: { probe: true } })); }
  catch (err) { showKaggle({ error: err.message }); toast(err.message, 'error'); }
});
$('k-push').addEventListener('click', async () => {
  const user = $('k-user').value.trim();
  if (!user) { toast('Escribe tu usuario de Kaggle', 'error'); return; }
  try {
    const r = await api('/api/kaggle/push', { method: 'POST', body: { user } });
    $('k-ref').value = r.ref;
    showKaggle(r);
    toast(`Notebook lanzado: ${r.ref}`, 'ok');
  } catch (err) { showKaggle({ error: err.message }); toast(err.message, 'error'); }
});
$('k-status').addEventListener('click', async () => {
  const ref = $('k-ref').value.trim();
  if (!ref) { toast('Escribe usuario/slug', 'error'); return; }
  try { showKaggle(await api('/api/kaggle/status', { method: 'POST', body: { ref } })); }
  catch (err) { showKaggle({ error: err.message }); toast(err.message, 'error'); }
});
$('k-collect').addEventListener('click', async () => {
  const ref = $('k-ref').value.trim();
  if (!ref) { toast('Escribe usuario/slug', 'error'); return; }
  try {
    const r = await api('/api/kaggle/collect', { method: 'POST', body: { ref } });
    showKaggle(r);
    if (r.calibracion?.calibrado) {
      $('g-calib').textContent = `Calibración activa · ${r.calibracion.muestras} muestras · vram_scale ${r.calibracion.vram_scale} · ms_scale ${r.calibracion.ms_scale}`;
      toast('Telemetría real recibida y calibración aplicada', 'ok');
    }
  } catch (err) { showKaggle({ error: err.message }); toast(err.message, 'error'); }
});

$('k-watchdog-probe').addEventListener('click', async () => {
  try { showKaggle(await api('/api/watchdog/probe', { method: 'POST', body: {} })); }
  catch (err) { showKaggle({ error: err.message }); toast(err.message, 'error'); }
});
$('k-cpu-orch').addEventListener('click', async () => {
  try {
    const plan = await api('/api/cpu-orchestrate', { method: 'POST', body: { horas: 12 } });
    $('k-cpu-out').textContent = JSON.stringify({
      cerebro: plan.cerebro, activo: plan.backend_activo,
      decision: plan.decision, benchmark: plan.benchmark,
      profesionales: plan.profesionales.map(p => p.rol),
      etapas: plan.etapas.map(e => `${e.id}. ${e.nombre} → ${e.salida}`),
      vigia_gpu: plan.vigia_gpu, presupuesto_usd: plan.presupuesto_usd,
    }, null, 2);
    toast('Orquesta CPU preparada', 'ok');
  } catch (err) {
    $('k-cpu-out').textContent = `Error: ${err.message}`;
    toast(err.message, 'error');
  }
});

$('k-cognitive-iter').addEventListener('click', async () => {
  try {
    const r = await api('/api/cognitive/iterate', { method: 'POST', body: {} });
    $('k-cognitive-out').textContent = r.block + '\n\nMemoria TSV: ' + r.memoria_total + ' reglas';
    toast('Cerebro cognitivo iteró y actualizó memoria', 'ok');
  } catch (err) {
    $('k-cognitive-out').textContent = `Error: ${err.message}`;
    toast(err.message, 'error');
  }
});

function renderScriptDiff(data) {
  $('demo-diff-box').open = true;
  $('demo-diff').innerHTML = `<div class="research-summary">
      <strong>guion_produccion.json</strong> · ${data.planos} planos · ${data.frames_contrato} frames · ${data.duracion_segundos} s
      · blanco y negro: <strong>${data.blanco_y_negro ? 'SÍ' : 'NO'}</strong> · ultra gore: <strong>${data.ultra_gore ? 'SÍ' : 'NO'}</strong>
    </div>` + data.cambios.map(c => `<div class="research-item">
      <strong>${esc(c.campo)}</strong><br>
      <span>ANTES: ${esc(c.antes)}</span><br>
      <span>AHORA: ${esc(c.ahora)}</span><br>
      <span>${esc(c.motivo)}</span>
    </div>`).join('') + `<div class="research-summary">Dónde modificar: ${data.donde_modificar.map(esc).join(' · ')}</div>`;
}

$('demo-diff-load').addEventListener('click', async () => {
  try { renderScriptDiff(await api('/api/demo/script-diff')); }
  catch (err) { toast(err.message, 'error'); }
});

$('demo-apply-contract').addEventListener('click', async () => {
  try {
    const data = await api('/api/demo/metadata');
    $('g-json').value = JSON.stringify(data.contrato, null, 2);
    document.querySelector('[data-view="guion"]').click();
    toast('guion_produccion.json (ultra gore a todo color) cargado en el editor', 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

$('k-repair-cell').addEventListener('click', async () => {
  try {
    const r = await api('/api/cognitive/repair-cell');
    $('k-repair-out').textContent = `CELDA DE REPARACIÓN T4 (${r.archivo}) · corrige: ${r.corrige.join(' + ')}\n` +
      `Reutiliza: ${r.reutiliza_pesos}\nNotebook: ${r.colab_url}\n\n` + r.celda;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(r.celda);
      toast('Celda de reparación T4 copiada al portapapeles', 'ok');
    } else {
      toast('Celda de reparación T4 mostrada abajo', 'ok');
    }
  } catch (err) { toast(err.message, 'error'); }
});

$('k-cognitive-measure').addEventListener('click', async () => {
  try {
    const cog = await api('/api/cognitive');
    $('k-cognitive-out').textContent = JSON.stringify(cog.mediciones, null, 2);
    toast('Mediciones reales del entorno actualizadas', 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

$('k-audit-ingest').addEventListener('click', async () => {
  const log = $('k-audit-log').value.trim();
  if (!log) { toast('Pega primero el log literal de Colab/Kaggle', 'error'); return; }
  const btn = $('k-audit-ingest');
  btn.disabled = true;
  btn.textContent = 'Midiendo…';
  try {
    const r = await api('/api/cognitive/audit', { method: 'POST', body: { log } });
    $('k-audit-out').textContent = r.block + '\n\n--- DATOS MEDIDOS DEL LOG ---\n' + JSON.stringify({
      hardware: r.auditoria.hardware,
      contrato: r.auditoria.contrato,
      descarga: r.auditoria.descarga,
      compilacion: r.auditoria.compilacion,
      render: r.auditoria.render,
      diagnosticos: r.diagnosticos.map(d => ({ id: d.id, impact_score: d.impact_score, causa: d.causa })),
      latencia_ingesta_ms: r.latencia_ingesta_ms,
    }, null, 2);
    toast(`Auditoría aprendida: ${r.diagnosticos.length} diagnósticos · ${r.memoria_total} reglas`, 'ok');
  } catch (err) {
    $('k-audit-out').textContent = `Error: ${err.message}`;
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Medir, diagnosticar y aprender del log';
  }
});

$('g-profile').addEventListener('change', e => syncHardwareForm(e.target.value));
$('g-groq-key').addEventListener('change', e => {
  localStorage.setItem(GROQ_KEY_STORE, e.target.value.trim());
});

$('g-generate').addEventListener('click', async () => {
  const btn = $('g-generate');
  btn.disabled = true;
  btn.textContent = 'Generando…';
  try {
    const brief = collectBrief();
    const res = await api('/api/guion', {
      method: 'POST',
      body: { brief, apiKey: $('g-groq-key').value.trim(), model: $('g-groq-model').value },
    });
    $('g-json').value = JSON.stringify(res.contract, null, 2);
    renderMetrics(res.audit, `${res.source} · ${res.model} · ${res.latencyMs} ms · intentos ${res.attempts}`);
    $('g-source-note').textContent = res.source === 'groq'
      ? `Guion generado por Groq (${res.model}) y validado contra el contrato JSON; costo $0.00.`
      : `Guionista local determinista (${res.error || 'sin clave Groq'}); el contrato está listo para orquestar.`;
    toast(res.source === 'groq' ? 'Guion generado por Groq.' : 'Guion generado localmente (Groq opcional).', 'ok');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generar guion_produccion.json';
  }
});

$('g-validate').addEventListener('click', async () => {
  try {
    const audit = await api('/api/contract/validate', { method: 'POST', body: { contract: currentContract() } });
    renderMetrics(audit, audit.valid ? 'Contrato válido' : 'Contrato con errores');
    toast(audit.valid ? 'Contrato validado y auditado.' : 'El contrato tiene errores de esquema.', audit.valid ? 'ok' : 'error');
  } catch (err) { toast(err.message, 'error'); }
});

$('g-orchestrate').addEventListener('click', async () => {
  try {
    const res = await api('/api/films/from-contract', {
      method: 'POST', body: { contract: currentContract(), render: false },
    });
    activeFilm = res.film;
    renderMetrics(res.audit, `Cerebro activo · ${res.film.shots.length} planos · cuota $0`);
    $('g-render').hidden = false;
    $('g-open-brain').hidden = false;
    $('g-open-brain').href = '#';
    watchFilmLive(activeFilm.id);
    toast(`Orquestados ${res.film.shots.length} planos por el Cerebro.`, 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

$('g-render').addEventListener('click', async () => {
  if (!activeFilm) return;
  try {
    await api(`/api/films/${encodeURIComponent(activeFilm.id)}/render`, { method: 'POST' });
    watchFilmLive(activeFilm.id);
    toast('Renderizado en cola: progreso en vivo activo.', 'ok');
  } catch (err) { toast(err.message, 'error'); }
});

$('g-open-brain').addEventListener('click', e => {
  e.preventDefault();
  document.querySelector('[data-view="brain"]').click();
});

$('g-download').addEventListener('click', () => {
  const blob = new Blob([$('g-json').value], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'guion_produccion.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('g-research').addEventListener('click', async () => {
  const btn = $('g-research');
  btn.disabled = true;
  btn.textContent = 'Investigando…';
  try {
    const data = await api('/api/research', { method: 'POST', body: { force: true } });
    $('g-research-out').innerHTML = `
      <div class="research-summary">Repos auditados: <strong>${data.count}</strong> · integrables: <strong>${data.integrables}</strong>
      · ahorro VRAM estimado <strong>${data.metrics.estimatedVramSavedMb} MB</strong>
      · aceleración <strong>+${data.metrics.estimatedSpeedupPct}%</strong> · <strong>$${data.metrics.presupuesto_usado_usd.toFixed(2)}</strong></div>
      ${(data.recommended || []).map(r => `<div class="research-item">
        <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.repo)} ↗</a>
        <span>${esc(r.flags.join(' · '))}</span>
        <span>−${r.estimatedVramSavedMb} MB VRAM · +${r.estimatedSpeedupPct}% · pico ${r.projectedVramPeakMb} MB</span>
      </div>`).join('')}`;
  } catch (err) { toast(err.message, 'error'); }
  finally { btn.disabled = false; btn.textContent = 'Investigar repos'; }
});

init();

// Modal (reserva): el token se pega en el Studio y queda solo en el servidor
// (~/.modal.toml chmod 600); jamas en el repo ni en la respuesta (sin valores).
function showModal(data) { const el = $('m-out'); if (el) el.textContent = JSON.stringify(data, null, 2); }
$('m-save')?.addEventListener('click', async () => {
  const tokenId = $('m-token-id').value.trim();
  const tokenSecret = $('m-token-secret').value.trim();
  if (!tokenId || !tokenSecret) { toast('Pega Token ID y Token Secret de Modal', 'error'); return; }
  try {
    const r = await api('/api/modal/credentials', { method: 'POST', body: { tokenId, tokenSecret } });
    $('m-token-secret').value = '';
    showModal(r);
    toast('Token de Modal guardado en el servidor', 'ok');
  } catch (err) { showModal({ error: err.message }); toast(err.message, 'error'); }
});
$('m-status')?.addEventListener('click', async () => {
  try { showModal(await api('/api/modal/status')); }
  catch (err) { showModal({ error: err.message }); toast(err.message, 'error'); }
});
