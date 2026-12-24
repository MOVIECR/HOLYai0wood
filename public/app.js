const $ = id => document.getElementById(id);
const STORAGE_KEY = 'holyai0wood:engine';

const RATIOS = {
  '16:9': [1024, 576],
  '1:1': [1024, 1024],
  '4:3': [1024, 768],
  '9:16': [576, 1024],
  '21:9': [1344, 576],
};

const PRESETS = [
  { label: 'Neo-noir', prompt: 'A lone detective under a flickering streetlamp in a rain-soaked 1940s alley, volumetric fog, anamorphic lens flare, 35mm film grain, dramatic chiaroscuro' },
  { label: 'Golden hour', prompt: 'Wide cinematic shot of a vintage convertible crossing a desert highway at golden hour, warm dust haze, Kodak Portra, shallow depth of field' },
  { label: 'Sci-fi', prompt: 'A colossal derelict space station drifting above a ringed planet, tiny shuttle approaching, atmospheric rim light, practical effects aesthetic, 70mm' },
  { label: 'Period drama', prompt: 'Candlelit ballroom in an old European palace, silk gowns and velvet tails, warm tungsten light, ornate mirrors, painterly composition, 65mm film' },
  { label: 'Nature', prompt: 'Mist rolling through an ancient redwood forest at dawn, shafts of pale sunlight, damp moss, documentary cinematography, natural color grading' },
];

const state = {
  mode: 'image',
  ratio: '16:9',
  settings: loadSettings(),
  activeJobId: null,
  source: null,
  currentTake: null,
  initImage: null,
  endImage: null,
  refImages: [],
  recipes: [],
  recipe: null,
  hardwareProfiles: [],
  sources: [],
};

function loadSettings() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch { return {}; }
}

function engineHeaders() {
  const headers = {};
  if (state.settings.url) headers['X-SD-Engine-Url'] = state.settings.url;
  if (state.settings.apiKey) headers['X-SD-Api-Key'] = state.settings.apiKey;
  return headers;
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: { ...engineHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function toast(message, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  $('toasts').append(el);
  setTimeout(() => el.remove(), 6000);
}

function setStatus(text, kind = '') {
  const badge = $('take-status');
  badge.textContent = text;
  badge.className = `status-badge ${kind}`;
}

function formatMeta(take) {
  const p = take.params || {};
  const bits = [];
  if (p.width && p.height) bits.push(`${p.width}×${p.height}`);
  if (p.steps) bits.push(`${p.steps} steps`);
  if (p.cfg != null) bits.push(`CFG ${p.cfg}`);
  if (p.sampler) bits.push(p.sampler);
  if (p.seed != null && p.seed >= 0) bits.push(`seed ${p.seed}`);
  if (take.recipe) bits.push(take.recipe);
  if (take.preview) bits.push('CONCEPT PREVIEW · engine offline');
  else bits.push(`via ${take.engine}`);
  return bits.join('  ·  ');
}

/* ---------- Engine + model discovery ---------- */
async function refreshEngine() {
  const pill = $('engine-pill');
  const pillText = $('engine-pill-text');
  try {
    const [health, models] = await Promise.all([api('/api/health'), api('/api/models')]);
    const online = health.engine.reachable;
    pill.className = `engine-pill ${online ? 'online' : 'preview'}`;
    pillText.textContent = online
      ? `sd-server · ${health.engine.native ? 'native' : 'sdapi'}`
      : 'Concept preview';
    $('mode-note').textContent = online
      ? `Connected to ${health.engine.url}. Set up model files in the models/ directory to generate real diffusion output.`
      : 'sd-server is offline — concept previews are generated locally. Run "npm run setup:engine && npm run engine" for real diffusion inference.';

    const server = models.server || {};
    const local = models.local || {};
    const samplerOptions = server.samplers?.length ? server.samplers : ['euler_a', 'euler', 'dpmpp_2m', 'dpmpp_2m_sde', 'heun', 'ddim'];
    const schedulerOptions = server.schedulers?.length ? server.schedulers : ['discrete', 'karras', 'exponential', 'simple', 'sgm_uniform', 'beta'];
    fillSelect($('sampler'), samplerOptions, $('sampler').value || 'euler_a');
    fillSelect($('scheduler'), schedulerOptions, $('scheduler').value || 'discrete');

    const modelOptions = [
      ...(server.checkpoints || []).map(m => `sd-models/${m.filename || m.title}`),
      ...Object.entries(local).flatMap(([cat, files]) => files.map(f => `${cat}/${f}`)),
    ];
    const modelSelect = $('model-select');
    const current = modelSelect.value;
    modelSelect.innerHTML = '<option value="">Engine default</option>' +
      modelOptions.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    if (modelOptions.includes(current)) modelSelect.value = current;

    const info = $('engine-info');
    const localCount = Object.values(local).reduce((n, arr) => n + arr.length, 0);
    const entries = [
      ['Status', online ? 'Online' : 'Offline (preview)'],
      ['Endpoint', health.engine.url],
      ['API', online ? (health.engine.native ? 'sdcpp native' : 'sdapi compatibility') : '—'],
      ['Loaded model', health.engine.model?.name || health.engine.model?.stem || 'none reported'],
      ['Local files', `${localCount} in ./models`],
      ['Samplers', `${samplerOptions.length} available`],
      ['Saved takes', `${health.galleryCount}`],
    ];
    info.innerHTML = '<dl>' + entries.map(([k, v]) =>
      `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(String(v))}</dd>`).join('') + '</dl>' +
      (online ? '' : '<p class="warn">Tip: run <code>bash scripts/setup.sh</code> to fetch &amp; build stable-diffusion.cpp, then <code>npm run engine</code>.</p>');
  } catch (err) {
    pill.className = 'engine-pill preview';
    pillText.textContent = 'Studio API error';
    $('engine-info').textContent = `Unable to reach studio proxy: ${err.message}`;
  }
}

function fillSelect(select, values, preferred) {
  const unique = [...new Set(values.filter(Boolean).map(String))];
  const current = select.value;
  if (current && !unique.includes(current)) unique.push(current);
  select.innerHTML = unique.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  if (unique.includes(preferred)) select.value = preferred;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

/* ---------- Recipes, model kits & hardware ---------- */
async function loadRecipes() {
  const data = await api('/api/recipes');
  state.recipes = data.recipes || [];
  state.hardwareProfiles = data.hardwareProfiles || [];
  state.sources = data.sources || [];

  const groups = new Map();
  for (const r of state.recipes) {
    if (!groups.has(r.family)) groups.set(r.family, []);
    groups.get(r.family).push(r);
  }
  $('recipe-select').innerHTML = [...groups.entries()].map(([family, recipes]) =>
    `<optgroup label="${escapeHtml(family)}">` +
    recipes.map(r => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`).join('') +
    '</optgroup>').join('');
  $('recipe-select').addEventListener('change', e => applyRecipe(e.target.value));
  applyRecipe('minimax-h3-fl2va');
}

function setDim(width, height) {
  $('dim-label').textContent = `${width} × ${height}`;
  document.querySelectorAll('.ratio').forEach(b => b.classList.remove('active'));
}

function ensureOption(select, value) {
  if (!value) return;
  if (![...select.options].some(o => o.value === value)) {
    const opt = document.createElement('option');
    opt.value = value; opt.textContent = value;
    select.append(opt);
  }
  select.value = value;
}

function applyRecipe(id) {
  const r = state.recipes.find(x => x.id === id) || state.recipes[0];
  if (!r) return;
  state.recipe = r;
  $('recipe-select').value = r.id;
  setMode(r.defaultMode, { fromRecipe: true });

  const d = r.defaults || {};
  if (d.width && d.height) setDim(d.width, d.height);
  if (d.steps) { $('steps').value = d.steps; $('steps-out').textContent = String(d.steps); }
  if (d.cfg != null) { $('cfg').value = d.cfg; $('cfg-out').textContent = Number(d.cfg).toFixed(1); }
  ensureOption($('sampler'), d.sampler);
  ensureOption($('scheduler'), d.scheduler);
  if (d.videoFrames) $('video-frames').value = String(d.videoFrames);
  if (d.fps) $('fps').value = String(d.fps);

  renderRecipeCard(r);
  updateConditioningInputs();
}

function renderRecipeCard(r) {
  const c = r.constraints || {};
  const d = r.defaults || {};
  const rails = [];
  if (c.sizeMultiple) rails.push(`size ÷ ${c.sizeMultiple}`);
  if (c.editSizeMultiple) rails.push(`edit ÷ ${c.editSizeMultiple}`);
  if (c.frameStep) rails.push(`frames ${c.frameOffset}+${c.frameStep}k`);
  if (c.fixedFps) rails.push(`${c.fixedFps} fps fixed`);
  if (d.steps) rails.push(`${d.steps} steps`);
  if (d.cfg != null) rails.push(`CFG ${d.cfg}`);
  if (d.flowShift != null) rails.push(`flow shift ${d.flowShift}`);

  $('recipe-card').innerHTML = `
    <div class="recipe-title"><span>${escapeHtml(r.name)}</span><span class="recipe-family">${escapeHtml(r.family)}</span></div>
    <p class="recipe-summary">${escapeHtml(r.summary)}</p>
    ${rails.length ? `<div class="guardrails">${rails.map(x => `<span class="guardrail">${escapeHtml(x)}</span>`).join('')}</div>` : ''}
    <div class="recipe-links">
      ${r.promptGuide?.template ? `<button type="button" id="prompt-template-btn">Use prompt template</button>` : ''}
      <button type="button" id="kit-open-btn">Model kit &amp; VRAM</button>
      ${r.docsUrl ? `<a href="${escapeHtml(r.docsUrl)}" target="_blank" rel="noopener noreferrer">Docs ↗</a>` : ''}
    </div>`;
  $('prompt-template-btn')?.addEventListener('click', () => {
    $('prompt').value = r.promptGuide.template;
    toast(`${r.promptGuide.title} loaded into prompt.`);
    $('prompt').focus();
  });
  $('kit-open-btn')?.addEventListener('click', () => openKit(r));
}

function updateConditioningInputs() {
  const r = state.recipe;
  const inp = r?.inputs || { firstFrame: true, endFrame: false, refImages: true, maxRefImages: 4 };
  const isVideo = state.mode === 'video';
  const isEdit = state.mode === 'edit';
  const showInit = isVideo ? Boolean(inp.firstFrame) : (!isEdit && state.mode === 'image');
  $('init-wrap').hidden = !showInit;
  $('init-label').innerHTML = isVideo
    ? 'First frame <span class="hint">optional I2VA / FL2VA</span>'
    : 'Init image <span class="hint">optional img2img</span>';
  $('strength-wrap').hidden = !showInit || isVideo || !state.initImage;

  $('end-wrap').hidden = !(isVideo && inp.endFrame);
  const showRef = isEdit || (isVideo && inp.refImages);
  $('ref-wrap').hidden = !showRef;
  if (showRef) {
    const max = inp.maxRefImages || 4;
    $('ref-label').innerHTML = isEdit
      ? 'Reference image(s) <span class="hint">edit source · max ' + max + '</span>'
      : 'Reference images <span class="hint">max ' + max + ' · &lt;Picture 1&gt;</span>';
    $('ref-images').multiple = max > 1;
  }
  $('batch-wrap').hidden = isVideo || isEdit;
}

function renderRefThumbs() {
  const box = $('ref-thumbs');
  box.innerHTML = '';
  box.hidden = state.refImages.length === 0;
  state.refImages.forEach((src, i) => {
    const wrap = document.createElement('div');
    wrap.className = 'thumb';
    const img = document.createElement('img');
    img.src = src; img.alt = `Reference ${i + 1}`;
    const del = document.createElement('button');
    del.type = 'button'; del.textContent = '×'; del.title = 'Remove reference';
    del.addEventListener('click', () => { state.refImages.splice(i, 1); renderRefThumbs(); });
    wrap.append(img, del);
    box.append(wrap);
  });
}

function openKit(recipe) {
  const r = recipe || state.recipe;
  $('kit-title').textContent = `Model Kit · ${r.name}`;
  const components = (r.components || []).length ? `
    <div class="kit-section">
      <h3>Required components · put files in ./models</h3>
      <table class="kit-table">
        <thead><tr><th>Slot</th><th>Status</th><th>Folder</th><th>Notes</th></tr></thead>
        <tbody>${r.components.map(c => `<tr>
          <td>${c.url ? `<a href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)}</a>` : escapeHtml(c.label)}<br><code>${escapeHtml(c.id)}</code></td>
          <td><span class="${c.required ? 'badge-req' : 'badge-opt'}">${c.required ? 'REQUIRED' : 'OPTIONAL'}</span></td>
          <td><code>${escapeHtml(c.folder)}</code></td>
          <td>${escapeHtml(c.hint || '')}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>` : '<p class="dialog-note">Uses the model configured at sd-server startup; no fixed component slots.</p>';

  const profiles = state.hardwareProfiles.map(p => `
    <div class="profile">
      <h4>${escapeHtml(p.title)} <span class="vram">${escapeHtml(p.vram)}</span></h4>
      <div>${p.flags.map(f => `<code>${escapeHtml(f)}</code>`).join('')}</div>
      <ul>${(p.notes || []).map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>
      ${p.source ? `<a href="${escapeHtml(p.source)}" target="_blank" rel="noopener noreferrer">Reference ↗</a>` : ''}
    </div>`).join('');

  const sources = state.sources.map(s =>
    `<div><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.title)} ↗</a> — ${escapeHtml(s.note)}</div>`).join('');

  $('kit-body').innerHTML = components +
    `<div class="kit-section"><h3>Hardware &amp; engine flags</h3>${profiles}</div>` +
    `<div class="kit-section source-list"><h3>References</h3>${sources}</div>`;
  $('kit-dialog').showModal();
}

/* ---------- Gallery ---------- */
async function refreshGallery() {
  const data = await api('/api/gallery?limit=60');
  const grid = $('gallery');
  if (!data.takes.length) {
    grid.innerHTML = '<p class="empty-reel">No takes saved yet.</p>';
    return;
  }
  grid.innerHTML = data.takes.map(take => {
    const file = take.files?.[0];
    if (!file) return '';
    const media = file.mimeType?.startsWith('video/')
      ? `<video src="${file.url}" muted loop preload="metadata"></video>`
      : `<img src="${file.url}" alt="${escapeHtml(take.prompt.slice(0, 80))}" loading="lazy">`;
    return `<div class="gallery-card ${state.currentTake?.id === take.id ? 'active' : ''}" data-id="${take.id}" tabindex="0" role="button" aria-label="Open take">
      ${take.preview ? '<span class="badge-preview">PREVIEW</span>' : ''}
      <button class="card-delete" data-delete="${take.id}" title="Delete take" type="button">×</button>
      ${media}
      <div class="card-info">
        <div class="card-prompt">${escapeHtml(take.prompt || 'Untitled')}</div>
        <div class="card-meta"><span>${take.mode === 'video' ? 'MOTION' : 'STILL'}</span><span>${take.params?.width || '?'}×${take.params?.height || '?'}</span></div>
      </div>
    </div>`;
  }).join('');
}

function displayTake(take) {
  state.currentTake = take;
  const file = take.files?.[0];
  if (!file) return;
  $('empty-state').hidden = true;
  const img = $('result-image');
  const video = $('result-video');
  img.hidden = true; video.hidden = true; video.removeAttribute('src');
  if (file.mimeType?.startsWith('video/')) {
    video.src = file.url; video.hidden = false; video.play().catch(() => {});
  } else {
    img.src = file.url; img.hidden = false;
  }
  $('result-meta').textContent = `${take.prompt || 'Untitled'}  ·  ${formatMeta(take)}`;
  $('download-btn').disabled = false;
  $('reuse-seed-btn').disabled = false;
  $('use-input-btn').disabled = take.mode !== 'video' && !file.mimeType?.startsWith('video/');
  refreshGallery().catch(() => {});
}

/* ---------- Generation ---------- */
function collectSpec() {
  const [width, height] = RATIOS[state.ratio] || RATIOS['16:9'];
  const seed = Number($('seed').value);
  const r = state.recipe;
  return {
    mode: state.mode,
    recipe: r?.id || null,
    kind: r?.kind || (state.mode === 'video' ? 'vid_gen' : 'img_gen'),
    prompt: $('prompt').value.trim(),
    negativePrompt: $('negative-prompt').value.trim(),
    width,
    height,
    steps: Number($('steps').value),
    cfg: Number($('cfg').value),
    sampler: $('sampler').value,
    scheduler: $('scheduler').value,
    seed: Number.isFinite(seed) ? seed : -1,
    batchCount: Number($('batch-count').value) || 1,
    strength: Number($('strength').value),
    videoFrames: Number($('video-frames').value) || 56,
    fps: Number($('fps').value) || 24,
    flowShift: r?.defaults?.flowShift,
    customSigmas: r?.defaults?.customSigmas,
    initImage: state.initImage || undefined,
    endImage: state.endImage || undefined,
    refImages: state.refImages.length ? [...state.refImages] : undefined,
    allowPreview: true,
  };
}

async function startGeneration() {
  const spec = collectSpec();
  if (!spec.prompt) {
    toast('Write a prompt before rolling camera.', 'error');
    $('prompt').focus();
    return;
  }
  if (state.activeJobId) return;

  try {
    const job = await api('/api/jobs', { method: 'POST', body: spec });
    state.activeJobId = job.id;
    $('generate-btn').disabled = true;
    $('cancel-btn').hidden = false;
    setStatus('Rolling…', 'generating');
    $('progress-overlay').hidden = false;
    $('live-preview').hidden = true;
    $('progress-bar').style.width = '0%';
    $('progress-pct').textContent = '0%';
    $('progress-stage').textContent = 'Queued';
    $('progress-detail').textContent = job.preview ? 'Rendering concept preview…' : 'Waiting for sd-server…';

    const source = new EventSource(`/api/jobs/${job.id}/events`);
    state.source = source;
    const onJob = data => {
      if (data.progress) {
        const p = data.progress;
        const pct = Math.round(Math.min(1, Math.max(0, Number(p.progress) || 0)) * 100);
        $('progress-bar').style.width = `${pct}%`;
        $('progress-pct').textContent = `${pct}%`;
        $('progress-stage').textContent = humanStage(p.stage);
        const detail = [];
        if (p.step != null && p.totalSteps) detail.push(`step ${p.step}/${p.totalSteps}`);
        if (p.queuePosition > 0) detail.push(`queue #${p.queuePosition}`);
        $('progress-detail').textContent = detail.length ? detail.join(' · ') : (p.detail || 'Working…');
        if (p.preview) {
          $('live-preview').src = p.preview.startsWith('data:') ? p.preview : `data:image/jpeg;base64,${p.preview}`;
          $('live-preview').hidden = false;
        }
      }
      if (data.status === 'completed' && data.take) {
        finish(true);
        displayTake(data.take);
        setStatus('Take complete', 'completed');
        toast(data.preview ? 'Concept preview ready (sd-server offline).' : 'Take complete.', 'ok');
      } else if (data.status === 'failed') {
        finish(false);
        setStatus('Failed', 'failed');
        toast(data.error?.message || 'Generation failed.', 'error');
      } else if (data.status === 'cancelled') {
        finish(false);
        setStatus('Cut', 'cancelled');
        toast('Generation cancelled.');
      }
    };
    for (const type of ['status', 'progress', 'result']) {
      source.addEventListener(type, e => onJob(JSON.parse(e.data)));
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

function humanStage(stage) {
  const map = {
    queued: 'Queued', waiting: 'Waiting', preparing: 'Preparing',
    conditioning: 'Prompt encoding', sampling: 'Sampling',
    vae_decode: 'Decoding', vae_encode: 'Encoding', encoding: 'Encoding output',
    upscaling: 'Upscaling', generating: 'Generating',
  };
  return map[stage] || String(stage || 'Working').replace(/_/g, ' ');
}

function finish() {
  state.source?.close();
  state.source = null;
  state.activeJobId = null;
  $('progress-overlay').hidden = true;
  $('generate-btn').disabled = false;
  $('cancel-btn').hidden = true;
}

async function cancelGeneration() {
  if (!state.activeJobId) return;
  try {
    await api(`/api/jobs/${state.activeJobId}/cancel`, { method: 'POST' });
    $('cancel-btn').disabled = true;
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- Wiring ---------- */
function setMode(mode, { fromRecipe = false } = {}) {
  if (!fromRecipe && state.recipe) {
    const r = state.recipe;
    const compatible = r.defaultMode === mode ||
      (mode === 'video' && r.kind === 'vid_gen') ||
      (mode === 'edit' && r.kind === 'img_gen' && r.inputs?.refImages) ||
      (mode === 'image' && r.kind === 'img_gen');
    if (!compatible) {
      const fallback = mode === 'video' ? 'minimax-h3-fl2va' : 'llada-image-turbo';
      applyRecipe(fallback);
      return;
    }
  }
  state.mode = mode;
  document.querySelectorAll('.segment').forEach(b => {
    const active = b.dataset.mode === mode;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.video-only').forEach(el => { el.hidden = mode !== 'video'; });
  updateConditioningInputs();
}

function setRatio(ratio) {
  state.ratio = ratio;
  const [w, h] = RATIOS[ratio];
  $('dim-label').textContent = `${w} × ${h}`;
  document.querySelectorAll('.ratio').forEach(b => b.classList.toggle('active', b.dataset.ratio === ratio));
}

async function setInitImage(dataUrl) {
  state.initImage = dataUrl || null;
  $('init-preview').hidden = !dataUrl;
  $('strength-wrap').hidden = !dataUrl || state.mode === 'video';
  if (dataUrl) $('init-thumb').src = dataUrl;
}

function wire() {
  document.querySelectorAll('.segment').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  document.querySelectorAll('.ratio').forEach(b => b.addEventListener('click', () => setRatio(b.dataset.ratio)));

  const presets = $('presets');
  for (const p of PRESETS) {
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'preset-chip'; chip.textContent = p.label;
    chip.addEventListener('click', () => { $('prompt').value = p.prompt; $('prompt').focus(); });
    presets.append(chip);
  }

  $('steps').addEventListener('input', e => { $('steps-out').textContent = e.target.value; });
  $('cfg').addEventListener('input', e => { $('cfg-out').textContent = Number(e.target.value).toFixed(1); });
  $('strength').addEventListener('input', e => { $('strength-out').textContent = Number(e.target.value).toFixed(2); });
  $('dice-btn').addEventListener('click', () => {
    $('seed').value = String(Math.floor(Math.random() * 4294967295));
  });

  $('init-image').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setInitImage(reader.result);
    reader.readAsDataURL(file);
  });
  $('clear-init').addEventListener('click', () => {
    $('init-image').value = '';
    setInitImage(null);
  });

  $('end-image').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.endImage = reader.result;
      $('end-preview').hidden = false;
      $('end-thumb').src = reader.result;
    };
    reader.readAsDataURL(file);
  });
  $('clear-end').addEventListener('click', () => {
    $('end-image').value = '';
    state.endImage = null;
    $('end-preview').hidden = true;
  });

  $('ref-images').addEventListener('change', async e => {
    const max = state.recipe?.inputs?.maxRefImages || 4;
    const files = [...(e.target.files || [])].slice(0, max);
    const read = file => new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    const loaded = await Promise.all(files.map(read));
    state.refImages = loaded;
    renderRefThumbs();
    if (e.target.files.length > max) toast(`Using first ${max} reference image(s) for this recipe.`);
  });

  $('kit-close').addEventListener('click', () => $('kit-dialog').close());

  $('generate-btn').addEventListener('click', startGeneration);
  $('cancel-btn').addEventListener('click', cancelGeneration);
  $('prompt').addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); startGeneration(); }
  });

  $('download-btn').addEventListener('click', () => {
    const file = state.currentTake?.files?.[0];
    if (!file) return;
    const a = document.createElement('a');
    a.href = file.url;
    a.download = `holyai0wood-${state.currentTake.id}${file.filename.slice(file.filename.lastIndexOf('.'))}`;
    a.click();
  });
  $('reuse-seed-btn').addEventListener('click', () => {
    const seed = state.currentTake?.params?.seed;
    if (seed != null) { $('seed').value = String(seed); toast(`Seed ${seed} loaded.`); }
  });
  $('use-input-btn').addEventListener('click', async () => {
    const file = state.currentTake?.files?.[0];
    if (!file) return;
    try {
      const blob = await (await fetch(file.url)).blob();
      const reader = new FileReader();
      reader.onload = () => setInitImage(reader.result);
      reader.readAsDataURL(blob);
      toast('Loaded as input image.');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('refresh-gallery').addEventListener('click', () => refreshGallery().catch(e => toast(e.message, 'error')));
  $('gallery').addEventListener('click', async e => {
    const del = e.target.closest('[data-delete]');
    if (del) {
      e.stopPropagation();
      try {
        await api(`/api/gallery/${del.dataset.delete}`, { method: 'DELETE' });
        if (state.currentTake?.id === del.dataset.delete) {
          state.currentTake = null;
          $('result-image').hidden = true; $('result-video').hidden = true;
          $('empty-state').hidden = false; $('result-meta').textContent = 'No take loaded';
          $('download-btn').disabled = $('reuse-seed-btn').disabled = $('use-input-btn').disabled = true;
        }
        refreshGallery();
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const card = e.target.closest('.gallery-card');
    if (!card) return;
    try {
      const data = await api('/api/gallery?limit=200');
      const take = data.takes.find(t => t.id === card.dataset.id);
      if (take) displayTake(take);
    } catch (err) { toast(err.message, 'error'); }
  });

  const dialog = $('settings-dialog');
  $('settings-btn').addEventListener('click', () => {
    $('setting-url').value = state.settings.url || '';
    $('setting-key').value = state.settings.apiKey || '';
    dialog.showModal();
  });
  $('settings-reset').addEventListener('click', () => {
    state.settings = {};
    localStorage.removeItem(STORAGE_KEY);
    dialog.close();
    refreshEngine();
    toast('Using server defaults.');
  });
  $('settings-form').addEventListener('submit', e => {
    e.preventDefault();
    state.settings = {
      url: $('setting-url').value.trim(),
      apiKey: $('setting-key').value.trim(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
    dialog.close();
    refreshEngine();
    toast('Engine settings applied.');
  });
}

wire();
setRatio('16:9');
loadRecipes().catch(err => toast(`Recipes unavailable: ${err.message}`, 'error'));
refreshEngine();
refreshGallery().catch(() => {});
setInterval(refreshEngine, 20000);
