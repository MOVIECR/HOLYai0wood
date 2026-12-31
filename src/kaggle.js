// Herramienta Kaggle Public API (protocolo exacto de kaggle 2.2.6 / kagglesdk)
// Todos los endpoints son POST con JSON y Authorization: Bearer <KGAT_...>.
// El token nunca se registra, se imprime ni se guarda en el repo.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './config.js';

export const KAGGLE_API_BASE = process.env.KAGGLE_API_BASE || 'https://api.kaggle.com';

export class KaggleApiError extends Error {
  constructor(message, { code = 'API_ERROR', status = null, retryAfter = null } = {}) {
    super(message);
    this.name = 'KaggleApiError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function maskToken(token) {
  if (!token) return '';
  const t = String(token);
  return t.length > 10 ? `${t.slice(0, 5)}…${t.slice(-4)}` : '…';
}

export function loadKaggleToken(explicit = '') {
  const direct = String(explicit || '').trim();
  if (direct && !direct.includes(path.sep) && !fs.existsSync(direct)) return direct;
  const files = [
    direct,
    process.env.KAGGLE_API_TOKEN,
    path.join(os.homedir(), '.kaggle', 'access_token'),
    path.join(os.homedir(), '.kaggle', 'kaggle.json'),
  ].filter(Boolean);
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const raw = fs.readFileSync(f, 'utf8').trim();
    try {
      const parsed = JSON.parse(raw);
      if (parsed.key) return String(parsed.key).trim();
      if (parsed.access_token) return String(parsed.access_token).trim();
    } catch { /* access_token es texto plano */ }
    if (raw) return raw;
  }
  return '';
}

export function normalizeRef(ref) {
  return String(ref || '').replace(/^\/+/, '').replace(/^code\//, '').split('/').slice(0, 2).join('/');
}

// La cola cruda del log suele ser el epilogo de NbConvert (html): buscamos el ultimo marcador de error.
export function extraerColaLog(log, max = 1400) {
  const texto = String(log || '');
  if (texto.length <= max) return texto;
  const marcadores = ['Traceback', 'RuntimeError', 'AssertionError', 'CalledProcessError',
    'FileNotFoundError', 'VRAM insuficiente', 'Ningun checkpoint', 'excede hardware',
    'auditoria rechazo', 'pip install falló', 'FALLO descarga HF'];
  let idx = -1;
  for (const m of marcadores) idx = Math.max(idx, texto.lastIndexOf(m));
  if (idx >= 0) {
    const inicio = Math.max(0, idx - 200);
    return texto.slice(inicio, inicio + max);
  }
  return texto.slice(-max);
}

// Si la telemetria quedo en una subcarpeta que Kaggle no expone como output,
// el bloque CALIBRACION_JSONL_INICIO/FIN del log stdout la rescata completa.
export function extraerBloqueTelemetria(log) {
  let texto = String(log || '');
  // La API de Kaggle devuelve el log como string JSON (array de chunks {data}):
  // sin desenvolverlo, las lineas del bloque quedan escapadas y no se rescatan.
  const limpio = texto.trim();
  if (limpio.startsWith('[')) {
    try {
      const arr = JSON.parse(limpio);
      if (Array.isArray(arr)) {
        texto = arr.map(e => (e && typeof e === 'object' ? String(e.data ?? '') : String(e ?? ''))).join('');
      }
    } catch { /* no era JSON: se usa el texto tal cual */ }
  }
  const ini = texto.indexOf('CALIBRACION_JSONL_INICIO');
  if (ini < 0) return '';
  const resto = texto.slice(ini);
  const salto = resto.indexOf('\n');
  const fin = resto.indexOf('CALIBRACION_JSONL_FIN');
  if (salto < 0 || fin < 0 || fin <= salto) return '';
  return resto.slice(salto + 1, fin).split('\n')
    .map(s => s.trim())
    .filter(s => s.startsWith('{') && s.endsWith('}'))
    .join('\n');
}

export function normalizeNotebook(notebookPath, env = {}) {
  const raw = fs.readFileSync(notebookPath, 'utf8');
  const nb = JSON.parse(raw);
  if (!nb || !Array.isArray(nb.cells)) throw new KaggleApiError('Notebook sin celdas válidas');
  for (const cell of nb.cells) {
    if (cell.cell_type === 'code') cell.outputs = [];
    if (Array.isArray(cell.source)) cell.source = cell.source.join('');
  }
  const claves = Object.keys(env || {});
  if (claves.length) {
    const inyeccion = ['import os as _os',
      ...claves.map(k => `_os.environ[${JSON.stringify(k)}] = ${JSON.stringify(String(env[k]))}`), ''].join('\n');
    const celda = nb.cells.find(c => c.cell_type === 'code');
    if (celda) celda.source = inyeccion + celda.source;
  }
  return JSON.stringify(nb);
}

export function pushPayload({ slug, title = 'HOLYai0wood Studio · Romero en ruinas · T4x2', text,
  machineShape = 'NvidiaTeslaT4', isPrivate = true, enableInternet = true, timeoutSeconds = 21600 }) {
  return {
    slug,
    new_title: title,
    text,
    language: 'python',
    kernel_type: 'notebook',
    is_private: isPrivate,
    enable_gpu: true,
    enable_internet: enableInternet,
    machine_shape: machineShape,
    session_timeout_seconds: timeoutSeconds,
    kernel_execution_type: 'SAVE_AND_RUN_ALL',
  };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class KaggleApiClient {
  constructor({ baseUrl = KAGGLE_API_BASE, token, fetchImpl, timeoutMs = 30000, maxRetries = 2 } = {}) {
    this.baseUrl = String(baseUrl || KAGGLE_API_BASE).replace(/\/+$/, '');
    this.token = token === undefined ? loadKaggleToken() : token;
    this.fetchImpl = fetchImpl || globalThis.fetch;
    this.timeoutMs = timeoutMs;
    this.maxRetries = maxRetries;
  }

  get hasToken() { return Boolean(this.token); }
  get tokenMask() { return maskToken(this.token); }

  async request(endpoint, body = {}, { retries = this.maxRetries } = {}) {
    if (!this.token) {
      throw new KaggleApiError('Falta KAGGLE_API_TOKEN (~/.kaggle/access_token o variable de entorno)', { code: 'AUTH' });
    }
    const url = `${this.baseUrl}${endpoint}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`,
          'User-Agent': 'HOLYai0wood-KaggleTool/1.0',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      throw new KaggleApiError(`Sin conectividad con Kaggle API (${endpoint}): ${err.cause?.code || err.message}`,
        { code: 'EGRESS' });
    }
    clearTimeout(timer);
    if (res.status === 429 && retries > 0) {
      const wait = Math.min(30, Number(res.headers.get('retry-after')) || 2 ** (this.maxRetries - retries));
      await sleep(wait * 1000);
      return this.request(endpoint, body, { retries: retries - 1 });
    }
    const text = await res.text().catch(() => '');
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 500) }; }
    if (!res.ok || (typeof data.code === 'number' && data.code >= 400)) {
      const detail = v => (v && typeof v === 'object' ? JSON.stringify(v) : String(v || ''));
      const msg = detail(data.message) || detail(data.error) || `HTTP ${res.status}`;
      throw new KaggleApiError(`Kaggle API ${endpoint}: ${msg}`, {
        code: res.status === 401 || res.status === 403 ? 'AUTH' : 'API_ERROR',
        status: res.status,
        retryAfter: res.headers.get('retry-after'),
      });
    }
    return data;
  }

  kernelsList({ user = '', search = '', group = '', pageSize = 20 } = {}) {
    const body = { page_size: pageSize };
    if (user) body.user = user;
    if (search) body.search = search;
    // kagglesdk KernelsListViewType: PROFILE (mine), EVERYONE, COLLABORATION, ...
    const groups = { my: 'PROFILE', mine: 'PROFILE', profile: 'PROFILE', everyone: 'EVERYONE' };
    if (group) body.group = groups[String(group).toLowerCase()] || String(group).toUpperCase();
    return this.request('/v1/kernels.KernelsApiService/ListKernels', body);
  }

  introspect() {
    // RPC exacto usado por kaggle 2.2.6 para resolver el username del token
    return this.request('/v1/security.OAuthService/IntrospectToken', { token: this.token });
  }

  async inferUsername() {
    try {
      const info = await this.introspect();
      if (info.active && info.username) return String(info.username);
    } catch { /* fallback a ListKernels */ }
    const data = await this.kernelsList({ group: 'PROFILE', pageSize: 20 });
    const refs = (data.kernels || []).map(k => k.ref || k.slug || '').filter(Boolean);
    if (refs.length) return refs[0].split('/')[0];
    return '';
  }

  kernelsPush(options) {
    return this.request('/v1/kernels.KernelsApiService/SaveKernel', pushPayload(options));
  }

  kernelsStatus(ref) {
    const [user_name, kernel_slug] = normalizeRef(ref).split('/');
    if (!user_name || !kernel_slug) throw new KaggleApiError('Referencia inválida: usar usuario/slug');
    return this.request('/v1/kernels.KernelsApiService/GetKernelSessionStatus', { user_name, kernel_slug });
  }

  getKernel(ref) {
    const [user_name, kernel_slug] = normalizeRef(ref).split('/');
    if (!user_name || !kernel_slug) throw new KaggleApiError('Referencia inválida: usar usuario/slug');
    return this.request('/v1/kernels.KernelsApiService/GetKernel', { user_name, kernel_slug });
  }

  kernelsOutput(ref, { pageToken = '', pageSize = 50 } = {}) {
    const [user_name, kernel_slug] = normalizeRef(ref).split('/');
    if (!user_name || !kernel_slug) throw new KaggleApiError('Referencia inválida: usar usuario/slug');
    const body = { user_name, kernel_slug, page_size: pageSize };
    if (pageToken) body.page_token = pageToken;
    return this.request('/v1/kernels.KernelsApiService/ListKernelSessionOutput', body);
  }

  async downloadOutput(url, { authenticated = false } = {}) {
    const target = /^https?:\/\//i.test(url) ? url
      : `${this.baseUrl}/${String(url).replace(/^\/+/, '')}`;
    const headers = authenticated && this.token ? { Authorization: `Bearer ${this.token}` } : {};
    const res = await this.fetchImpl(target, { headers });
    if (!res.ok) throw new KaggleApiError(`Descarga de output HTTP ${res.status}`, { status: res.status });
    return Buffer.from(await res.arrayBuffer());
  }

  async collectKernelOutput(out, dir) {
    const files = out?.files || [];
    fs.mkdirSync(dir, { recursive: true });
    if (out?.log) fs.writeFileSync(path.join(dir, 'log.txt'), out.log, 'utf8');
    const saved = [];
    for (const f of files) {
      if (!f || !f.url || !f.file_name) continue;
      const name = path.basename(f.file_name);
      if (!/telemetria\.jsonl$|\.json$|\.mp4$|status\.txt$/.test(name)) continue;
      const bytes = await this.downloadOutput(f.url, { authenticated: f.url.startsWith(this.baseUrl) });
      fs.writeFileSync(path.join(dir, name), bytes);
      saved.push(name);
    }
    const telemetryPath = path.join(dir, 'guion_produccion.telemetria.jsonl');
    if (!fs.existsSync(telemetryPath) && out?.log) {
      const bloque = extraerBloqueTelemetria(out.log);
      if (bloque) {
        fs.writeFileSync(telemetryPath, bloque.endsWith('\n') ? bloque : bloque + '\n', 'utf8');
        saved.push('guion_produccion.telemetria.jsonl (rescatada del log)');
      }
    }
    return { saved, telemetryPath, telemetryFound: fs.existsSync(telemetryPath), log: out?.log || '' };
  }

  async runAndCollect({ slug, title, notebookPath, outDir, reuseRef = '', existingRef = '',
    slotWaitMs = 0, slotPollMs = 120000,
    pollIntervalMs = 30000, maxWaitMs = 90 * 60 * 1000, onProgress = () => {}, env = {} }) {
    let ref, url;
    if (reuseRef) {
      ref = normalizeRef(reuseRef);
      url = `https://www.kaggle.com/code/${ref}`;
      onProgress({ phase: 'reused', ref, url });
    } else {
      if (existingRef) {
        const meta = await this.getKernel(existingRef);
        slug = normalizeRef(meta.metadata?.ref || existingRef);
        title = meta.metadata?.title || title;
        onProgress({ phase: 'updating_existing', slug, title });
      }
      const text = normalizeNotebook(notebookPath || path.join(ROOT, 'colab', 'HOLYai0wood_H3_T4.ipynb'), env);
      let pushed, slotStart = Date.now(), waiting = false;
      while (true) {
        try {
          const candidate = await this.kernelsPush({ slug, title, text });
          if (candidate.error && /Maximum batch GPU session count/i.test(candidate.error)) {
            throw new KaggleApiError(candidate.error);
          }
          pushed = candidate;
          break;
        } catch (err) {
          if (/Maximum batch GPU session count/i.test(err.message) && Date.now() - slotStart < slotWaitMs) {
            if (!waiting) { onProgress({ phase: 'waiting_gpu_slot', slug }); waiting = true; }
            await sleep(slotPollMs);
            continue;
          }
          throw err;
        }
      }
      if (pushed.error) throw new KaggleApiError(`Kaggle push: ${pushed.error}`);
      ref = normalizeRef(pushed.ref) || slug;
      url = pushed.url || `https://www.kaggle.com/code/${ref}`;
      onProgress({ phase: 'pushed', ref, url, version_number: pushed.version_number });
    }
    const started = Date.now();
    let status = 'QUEUED';
    let out = null;
    while (Date.now() - started < maxWaitMs) {
      const s = await this.kernelsStatus(ref);
      // GetKernelSessionStatus omite "status" cuando es QUEUED (default protobuf).
      status = s.status ? String(s.status).toUpperCase() : 'QUEUED';
      onProgress({ phase: 'status', ref, status, failure_message: s.failure_message || null });
      if (['ERROR', 'FAILED', 'CANCELLED', 'KERNEL_ERROR'].includes(status)) {
        // failure_message suele venir null: el motivo real está en el log de salida del kernel.
        let detalle = s.failure_message || 'sin detalle';
        let harvested = null;
        try {
          const salida = await this.kernelsOutput(ref);
          if (salida?.log) detalle += ` | log kernel: ${extraerColaLog(salida.log)}`;
          // Cosechar telemetria/log ANTES de lanzar: el bloque CALIBRACION del
          // log vale aunque el kernel cierre ERROR (timeout o RuntimeError final).
          harvested = await this.collectKernelOutput(
            salida, path.resolve(outDir || path.join(ROOT, 'data', 'kaggle_real')));
        } catch { /* output aún no disponible */ }
        const err = new KaggleApiError(`Kaggle kernel ${status}: ${detalle}`, { code: 'KERNEL' });
        if (harvested) {
          err.telemetryPath = harvested.telemetryPath;
          err.telemetryFound = harvested.telemetryFound;
          err.files = harvested.saved;
        }
        throw err;
      }
      try {
        const candidate = await this.kernelsOutput(ref);
        if ((candidate.files || []).some(f => /telemetria\.jsonl$/i.test(f.file_name || ''))) {
          out = candidate;
          status = 'COMPLETE';
          break;
        }
      } catch { /* output aún no disponible */ }
      if (status === 'COMPLETE') break;
      await sleep(pollIntervalMs);
    }
    if (status !== 'COMPLETE') throw new KaggleApiError(`Timeout esperando Kaggle (${status})`, { code: 'TIMEOUT' });
    out = out || await this.kernelsOutput(ref);
    const collected = await this.collectKernelOutput(
      out, path.resolve(outDir || path.join(ROOT, 'data', 'kaggle_real')));
    return { ref, url, status,
      files: collected.saved, log: collected.log,
      telemetryPath: collected.telemetryPath, telemetryFound: collected.telemetryFound };
  }
}
