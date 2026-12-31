const $ = id => document.getElementById(id);

const brainState = {
  films: [],
  activeFilmId: null,
  pollTimer: null,
};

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
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('toasts').append(el);
  setTimeout(() => el.remove(), 5000);
}

/* ---------- Tabs ---------- */
document.querySelectorAll('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    const view = tab.dataset.view;
    document.querySelectorAll('.nav-tab').forEach(t => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== `view-${view}`; });
    if (view === 'brain') { refreshBrain(); refreshFilms(); }
    if (view === 'profiles') refreshProfiles();
  });
});

/* ---------- Brain status ---------- */
async function refreshBrain() {
  try {
    const s = await api('/api/brain');
    const agents = (s.agents || []).map(a => `
      <div class="agent-row">
        <span title="${esc(a.role)}">${esc(a.name)}</span>
        <div class="agent-bar"><span style="width:${Math.round(a.trustScore * 100)}%"></span></div>
        <span>${Math.round(a.trustScore * 100)}%</span>
      </div>`).join('');
    const events = (s.events || []).slice(-4).map(e =>
      `• ${esc(e.intent)} → ${esc(e.action)} (${esc(e.type || '')})`).join('<br>');
    $('brain-state').innerHTML = `
      <div><strong>Agentes MoA · Beta(α,β)</strong></div>
      ${agents}
      <div style="margin-top:10px">Hipocampo: ${s.memory.episodes} episodios · ${s.memory.facts} entidades</div>
      <div>Markov: umbral quemado ${s.guard.burnThreshold} · Drift: Σ=${s.drift.cumSum} / ${s.drift.threshold}</div>
      <div>Cuota $0: ≤${s.budget.maxShots} planos · ≤${s.budget.maxMinutes} min · USD ${s.budget.costUsd}</div>
      <div>Ticks: ${s.tickCount}${s.lastReport ? ` · último: ${esc(s.lastReport.action || s.lastReport.tick || '')}` : ''}</div>
      ${events ? `<div style="margin-top:8px;color:var(--faint)">${events}</div>` : ''}`;
  } catch (err) {
    $('brain-state').textContent = `Error: ${err.message}`;
  }
}

/* ---------- Films ---------- */
async function refreshFilms() {
  try {
    const data = await api('/api/films');
    brainState.films = data.films || [];
    if (!brainState.activeFilmId && brainState.films.length) {
      brainState.activeFilmId = brainState.films[0].id;
    }
    $('film-list').innerHTML = brainState.films.length ? brainState.films.map(f => `
      <div class="film-card ${f.id === brainState.activeFilmId ? 'active' : ''}" data-film="${esc(f.id)}">
        <h4>${esc(f.title)} <span class="badge-opt">${esc(f.status)}</span></h4>
        <div class="meta">${(f.shots || []).length} planos · ${esc(f.language)} · ${esc(f.createdAt.slice(0, 10))}</div>
      </div>`).join('') : '<p class="empty-reel">Aún no hay películas planificadas.</p>';

    document.querySelectorAll('.film-card').forEach(card => {
      card.addEventListener('click', () => {
        brainState.activeFilmId = card.dataset.film;
        refreshFilms();
      });
    });
    renderShots();
  } catch (err) {
    $('film-list').textContent = `Error: ${err.message}`;
  }
}

function renderShots() {
  const film = brainState.films.find(f => f.id === brainState.activeFilmId);
  if (!film) {
    $('film-shots').innerHTML = '<p class="empty-reel">Planifica una película para ver el consenso de agentes y el plan de renderizado.</p>';
    return;
  }
  const shots = film.shots || [];
  const exports = film.manifest
    ? `<div class="export-links">Exportar: `
      + ['manifest.json', 'assemble.sh', 'telemetria.jsonl'].map(file =>
        `<a class="btn btn-ghost btn-sm" href="/api/films/${encodeURIComponent(film.id)}/download?file=${file}">${file} ↙</a>`).join(' ')
      + '</div>'
    : '';
  $('film-shots').innerHTML = exports + shots.map(s => {
    const squad = (s.consensus?.squad || []).map(a => `${a.agent} ${Math.round(a.weight * 100)}%`).join(' · ');
    const file = s.files?.[0];
    const thumb = file
      ? `<img class="shot-thumb" src="${esc(file.url)}" alt="Plano ${esc(s.id)}">`
      : '';
    return `<div class="shot-card">
      <div class="shot-head">
        <strong>${esc(s.id)} · ${esc(s.recipe)} ${s.queued === false ? '· diferido' : ''}</strong>
        <span class="status-badge ${s.status === 'completed' ? 'completed' : s.status === 'failed' ? 'failed' : ''}">${esc(s.status)}</span>
      </div>
      <div class="shot-prompt">${esc(s.promptTemplate || s.prompt)}</div>
      <div class="shot-squad">MoA: ${esc(squad)} · reward ${s.consensus?.weightedReward ?? '—'}</div>
      ${s.conflicts?.length ? `<div class="shot-flags warn">⚠ Continuidad: ${esc(s.conflicts.map(c => c.key).join(', '))}</div>` : ''}
      ${s.consensus?.qa?.frameGrid ? `<div class="shot-flags">Retícula ${esc(s.consensus.qa.frameGrid)} · caché purgada · $0</div>` : ''}
      ${s.telemetry ? `<div class="shot-flags">VRAM est ${s.telemetry.estimado.vramPeakMb} MB / med ${s.telemetry.medido.vramPeakMb ?? '—'} MB · ${s.telemetry.estimado.msPerFrame}→${s.telemetry.medido.msPerFrame ?? '—'} ms/f · purga ${s.telemetry.cachePurged ? 'OK' : 'pendiente'}</div>` : ''}
      ${thumb}
      <div class="shot-actions">
        <button class="btn btn-ghost btn-sm" data-feedback="approve" data-shot="${esc(s.id)}" type="button">✓ Aprobar (RLAIF)</button>
        <button class="btn btn-ghost btn-sm" data-feedback="reject" data-shot="${esc(s.id)}" type="button">✗ Rechazar</button>
      </div>
    </div>`;
  }).join('');

  document.querySelectorAll('[data-feedback]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const reward = btn.dataset.feedback === 'approve' ? 1 : 0;
      try {
        await api(`/api/films/${encodeURIComponent(film.id)}/feedback`, {
          method: 'POST', body: { shotId: btn.dataset.shot, reward },
        });
        toast(`Realimentación registrada (reward ${reward}).`, 'ok');
        refreshFilms(); refreshBrain();
      } catch (err) { toast(err.message, 'error'); }
    });
  });
}

function parseShots(text) {
  return text.split(/\n+/).map(l => l.trim()).filter(Boolean).map((line, i) => {
    const [prompt, recipe] = line.split('|').map(s => s.trim());
    return {
      id: `shot_${String(i + 1).padStart(2, '0')}`,
      prompt,
      recipe: recipe || undefined,
      mode: recipe?.includes('h3-fl2va') || recipe?.includes('h3-ref2va') ? 'video' : 'image',
    };
  });
}

$('film-plan-btn').addEventListener('click', async () => {
  const shots = parseShots($('film-shots').value);
  if (!shots.length) { toast('Escribe al menos un plano.', 'error'); return; }
  try {
    const film = await api('/api/films', {
      method: 'POST',
      body: {
        title: $('film-title').value.trim() || 'Película sin título',
        language: $('film-language').value,
        synopsis: $('film-synopsis').value.trim(),
        maxShots: Number($('film-max-shots').value) || 8,
        shots,
      },
    });
    brainState.activeFilmId = film.id;
    toast(`Planificados ${film.shots.length} planos con el Cerebro.`, 'ok');
    refreshFilms(); refreshBrain();
  } catch (err) { toast(err.message, 'error'); }
});

$('film-refresh').addEventListener('click', () => { refreshFilms(); refreshBrain(); });

$('film-render-btn').addEventListener('click', async () => {
  const film = brainState.films.find(f => f.id === brainState.activeFilmId);
  if (!film) { toast('Selecciona una película.', 'error'); return; }
  try {
    await api(`/api/films/${encodeURIComponent(film.id)}/render`, { method: 'POST' });
    toast('Renderizado iniciado en cola.', 'ok');
    await pollRendering(film.id);
  } catch (err) { toast(err.message, 'error'); }
});

async function pollRendering(id) {
  clearInterval(brainState.pollTimer);
  if (brainState.liveStream) brainState.liveStream.close();
  if (typeof EventSource !== 'undefined') {
    const es = new EventSource(`/api/films/${encodeURIComponent(id)}/events`);
    brainState.liveStream = es;
    es.addEventListener('film', e => {
      const film = JSON.parse(e.data);
      const i = brainState.films.findIndex(f => f.id === id);
      if (i >= 0) brainState.films[i] = film;
      renderShots();
      if (!film.rendering) {
        es.close();
        brainState.liveStream = null;
        toast(`Renderizado terminado: ${film.status}`, 'ok');
        refreshFilms(); refreshBrain();
      }
    });
    es.onerror = () => { es.close(); brainState.liveStream = null; pollFallback(id); };
    return;
  }
  pollFallback(id);
}

function pollFallback(id) {
  brainState.pollTimer = setInterval(async () => {
    try {
      const film = await api(`/api/films/${encodeURIComponent(id)}`);
      const i = brainState.films.findIndex(f => f.id === id);
      if (i >= 0) brainState.films[i] = film;
      renderShots();
      if (!film.rendering) {
        clearInterval(brainState.pollTimer);
        toast(`Renderizado terminado: ${film.status}`, 'ok');
        refreshFilms(); refreshBrain();
      }
    } catch { clearInterval(brainState.pollTimer); }
  }, 1800);
}

$('brain-tick-btn').addEventListener('click', async () => {
  try {
    const report = await api('/api/brain/tick', {
      method: 'POST', body: { filmId: brainState.activeFilmId },
    });
    toast(`Tick #${report.tick}: confianza ${report.avgTrust}, evolucionados ${report.evolved.length}`, 'ok');
    refreshBrain(); refreshFilms();
  } catch (err) { toast(err.message, 'error'); }
});

$('brain-event-btn').addEventListener('click', async () => {
  try {
    const res = await api('/api/brain/event', {
      method: 'POST', body: { type: 'drift_alert', message: 'Caída de calidad detectada en revisión' },
    });
    toast(`Gravedad: ${res.intent} → ${res.action} (${res.routedTo.join(', ')})`);
    refreshBrain();
  } catch (err) { toast(err.message, 'error'); }
});

/* ---------- Deployment profiles & engineering notes ---------- */
async function refreshProfiles() {
  try {
    const data = await api('/api/profiles');
    $('profile-cards').innerHTML = (data.profiles || []).map(p => `
      <div class="profile-card">
        <div class="cost">${esc(p.cost)}</div>
        <h3>${esc(p.title)}</h3>
        <div class="hw">${esc(p.hardware)} · ${esc(p.engine)}</div>
        <div><strong>Componentes</strong><ul>${(p.components || []).map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>
        <div><code>${(p.flags || []).map(esc).join('</code> <code>')}</code></div>
        <ul>${(p.notes || []).map(n => `<li>${esc(n)}</li>`).join('')}</ul>
        <div class="links">${(p.links || []).map(l =>
          `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)} ↗</a>`).join('')}</div>
      </div>`).join('');
    $('policy-notes').innerHTML = (data.notes || []).map(n => `
      <div class="policy-note">
        <h4>${esc(n.title)}</h4>
        <p>${esc(n.text)} <a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">Fuente ↗</a></p>
      </div>`).join('')
      + (data.notebooks || []).map(n => `
      <div class="policy-note">
        <h4>Notebook · ${esc(n.name)}</h4>
        <p>${esc(n.note)} <a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a></p>
      </div>`).join('')
      + (data.uncertifiedCandidates || []).map(c => `
      <div class="policy-note">
        <h4>Pendiente de auditoría · ${esc(c.name)}</h4>
        <p>${esc(c.reason)}${c.gpusRequeridas ? ` · ${c.gpusRequeridas} GPUs requeridas` : ''} <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">Referencia ↗</a></p>
      </div>`).join('');
  } catch (err) {
    $('profile-cards').textContent = `Error: ${err.message}`;
  }
}
