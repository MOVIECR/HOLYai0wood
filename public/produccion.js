// Producción en vivo de «Pura vida, maldita muerte» en HOLYai0wood Studio.
// Lee /api/produccion/estado cada 20 s: runs Modal/Kaggle con ETA y costo,
// producciones cosechadas, reparto, keyframes, modelos en paralelo y bot.
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]}`;
}

function fmtCuando(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('es-CR');
}

function etaTexto(run) {
  if (run.estado === 'completed') {
    return run.conclusion === 'success' ? 'Completado ✓' : `Terminado (${run.conclusion || 'sin conclusión'})`;
  }
  if (run.eta_restante_min) return `ETA ~${run.eta_restante_min[0]}–${run.eta_restante_min[1]} min`;
  return 'ETA calculando…';
}

function tarjetaRun(run) {
  const vivo = run.estado === 'in_progress' || run.estado === 'queued' || run.estado === 'waiting';
  const enlace = run.url
    ? ` · <a href="${esc(run.url)}" target="_blank" rel="noopener">run #${esc(run.run_id)}</a>`
    : '';
  const costo = run.costo_estimado_usd > 0
    ? `<br>Costo estimado hasta ahora: <strong>$${run.costo_estimado_usd.toFixed(4)} USD</strong> (crédito Starter, $0 de bolsillo si no se pasa de $30/mes)`
    : '';
  return `
    <div style="border:1px solid #333;border-radius:8px;padding:10px;margin:8px 0;background:#111">
      <strong>${esc(run.titulo)}</strong> — ${esc(run.detalle)}<br>
      Estado: <strong>${esc(run.estado)}</strong>${esc(run.conclusion ? ` (${run.conclusion})` : '')}${enlace}<br>
      ${vivo ? '<progress max="100" style="width:100%" aria-label="Render en curso"></progress>' : ''}
      Transcurrido: ${run.transcurrido_min ?? '—'} min · Ventana estimada: ${run.ventana_total_min?.[0] ?? '—'}–${run.ventana_total_min?.[1] ?? '—'} min · <strong>${esc(etaTexto(run))}</strong>${costo}
    </div>`;
}

let firmaKeyframes = '';
function renderKeyframes(items) {
  const el = $('prod-keyframes');
  if (!el) return;
  const firma = items.map((k) => k.nombre).join('|');
  if (firma === firmaKeyframes) return;
  firmaKeyframes = firma;
  el.innerHTML = items.length
    ? items.map((k) => `
      <figure style="margin:0">
        <img loading="lazy" src="${esc(k.url)}" alt="${esc(k.titulo)}"
             style="width:100%;border-radius:8px;display:block">
        <figcaption style="font-size:12px;opacity:.85">${esc(k.titulo)}<br><span style="opacity:.6">${esc(k.nombre)} · ${fmtBytes(k.bytes)}</span></figcaption>
      </figure>`).join('')
    : '<p class="empty-reel">Aún no hay keyframes 1344×768 en el repo.</p>';
}

function render(data) {
  const live = $('prod-live');
  if (live) {
    const runs = [...(data.runs?.modal || []), ...(data.runs?.kaggle || [])];
    live.innerHTML = `
      <strong>🎬 ${esc(data.obra)}</strong> · actualizado ${esc(fmtCuando(data.generado_en))}<br>
      <span style="opacity:.8">${esc(data.lema || '')}</span>
      ${runs.length ? runs.map(tarjetaRun).join('') : '<br>Sin runs recientes de Modal/Kaggle en esta rama.'}
      <strong>Producciones cosechadas:</strong>
      <ul style="margin:6px 0 0 18px">
        ${(data.producciones || []).map((p) => `
          <li>${p.existe && p.url
            ? `<a href="${esc(p.url)}">${esc(p.etiqueta)}</a>`
            : `${esc(p.etiqueta)} <span style="opacity:.6">(aún no cosechado)</span>`}
            · ${fmtBytes(p.bytes)}${p.mtime ? ` · ${esc(fmtCuando(p.mtime))}` : ''}</li>`).join('')}
      </ul>`;
  }

  const cast = $('prod-cast');
  if (cast) {
    cast.innerHTML = `<strong>Reparto — siempre presente:</strong>
      <ul style="margin:6px 0 0 18px">
        ${(data.cast || []).map((p) => `<li><strong>${esc(p.nombre)}</strong> (${esc(p.rol)}): ${esc(p.nota)}</li>`).join('')}
      </ul>`;
  }

  renderKeyframes(data.keyframes?.items || []);

  const modelos = $('prod-modelos');
  if (modelos) {
    modelos.innerHTML = `
      <strong>Modelos en paralelo con este sistema:</strong>
      <ul style="margin:6px 0 0 18px">
        ${(data.modelos || []).map((m) => `<li><strong>${esc(m.nombre)}</strong> · ${esc(m.donde)} · ${esc(m.resolucion)} · <em>${esc(m.estado)}</em> — ${esc(m.nota)}</li>`).join('')}
      </ul>
      <strong>🎙 Voz y audio:</strong> ${esc(data.audio?.nota || '')}<br>
      <span style="opacity:.75">${esc(data.audio?.evidencia || '')}</span><br>
      <strong>💵 Cuentas claras:</strong> ${esc(data.costos?.nota || '')}`;
  }

  const directorEl = $('prod-director');
  if (directorEl && data.director) {
    const d = data.director;
    const qc = [...(d.qc?.items || [])].sort((a, b) => b.bordes - a.bordes);
    const qcTxt = qc.length
      ? `QC de nitidez (proxy): mayor ${esc(qc[0].archivo)} (${qc[0].bordes}) · menor ${esc(qc[qc.length - 1].archivo)} (${qc[qc.length - 1].bordes})`
      : 'QC pendiente: corre scripts/qc_keyframes.py';
    const vv = [...(d.qcVideo?.videos || [])];
    const videoTxt = vv.length
      ? vv.map((v) => `🎬 ${esc(v.archivo)}: ruido ${v.ruido_residuo_medio}, movimiento ${v.movimiento}, similitud keyframe ${v.similitud_keyframe?.diff_media ?? '—'} → ${v.problemas?.length ? v.problemas.join(', ') : 'sin problemas detectados'}`).join('<br>')
      : '🎬 QC de video: sin MP4 analizados aún (scripts/qc_video.py).';
    const sug = d.sugerencias?.sugerencias?.[0];
    const sugTxt = sug ? `🧪 Próxima iteración: ${sug.titulo} — ${sug.cambios.join('; ')}` : '🧪 Próxima iteración: sin sugerencias (corre scripts/director_iterar.mjs).';
    directorEl.innerHTML = `<strong>🧠 Cerebro Director — consistencia, hiperrealismo y anti-filtro:</strong>
      <ul style="margin:6px 0 0 18px">${(d.personajes || []).map((pj) => `<li><strong>${esc(pj.nombre)}</strong> → canónico ${esc((pj.canonico || '').split('/').pop())}</li>`).join('')}</ul>
      ${esc(qcTxt)}<br>${videoTxt}<br>${esc(sugTxt)}<br><span style="opacity:.8">${esc((d.reglas || []).join(' '))}</span>`;
  }

  const bot = $('prod-bot');
  if (bot) {
    const b = data.bot || {};
    bot.innerHTML = `
      <strong>🤖 Bot de producción por turnos (CPU GitHub Actions)</strong><br>
      Ventana CR: ${esc(b.ventana_cr || '—')} · Pendientes en cola Kaggle: <strong>${b.pendientes ?? 0}</strong>
      ${b.siguiente ? `<br>Siguiente: <strong>${esc(b.siguiente.titulo)}</strong> (${esc(b.siguiente.guion)})` : '<br>Cola Kaggle al día.'}
      <br><span style="opacity:.8">${esc(b.nota || '')}</span>
      ${(b.items || []).length ? `<ol style="margin:6px 0 0 18px">${b.items.map((it) => `<li>${esc(it.titulo)} — ${esc(it.estado)}</li>`).join('')}</ol>` : ''}`;
  }
}

async function refrescarProduccion() {
  try {
    const res = await fetch('/api/produccion/estado', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    render(await res.json());
  } catch (err) {
    const live = $('prod-live');
    if (live) live.textContent = `Producción en vivo reconectando… (${err.message})`;
  }
}

async function estadoTelegram() {
  const out = $('tg-out');
  try {
    const r = await fetch('/api/telegram/status');
    const d = await r.json();
    if (out) out.textContent = d.configurado
      ? `Telegram configurado en este servidor (chat ${d.chat_id}). El token nunca sale del servidor.`
      : 'Telegram sin configurar: pega el token NUEVO de BotFather y tu chat_id. Si el anterior apareció en un chat, rótalo con /revoke primero.';
  } catch { /* sin servidor local */ }
}
const tgSaveBtn = $('tg-save');
if (tgSaveBtn) {
  tgSaveBtn.addEventListener('click', async () => {
    const out = $('tg-out');
    const token = $('tg-token')?.value || '';
    const chatId = $('tg-chat')?.value || '';
    try {
      const r = await fetch('/api/telegram/credentials', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, chatId }),
      });
      const d = await r.json().catch(() => ({}));
      if (out) out.textContent = r.ok ? 'Telegram guardado solo en este servidor (600).' : `No guardado: ${d.error || 'error'}`;
      const campo = $('tg-token'); if (campo) campo.value = '';
    } catch (err) { if (out) out.textContent = `No guardado: ${err.message}`; }
  });
  $('tg-status-btn')?.addEventListener('click', estadoTelegram);
  estadoTelegram();
}
refrescarProduccion();
setInterval(refrescarProduccion, 20000);
