import http from 'node:http';
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { getConfig, ROOT } from './config.js';
import { SdEngine } from './engine.js';
import { scanModelDir } from './catalog.js';
import { listRecipes, HARDWARE_PROFILES, SOURCES } from './recipes.js';
import { listProfiles, DEPLOYMENT_PROFILES, MODEL_CATALOG, estimateFootprint, setCalibration, getCalibration } from './profiles.js';
import { parseTelemetryJsonl, calibrateRecords } from './calibrate.js';
import { KaggleApiClient, KaggleApiError, loadKaggleToken, maskToken, normalizeNotebook, normalizeRef } from './kaggle.js';
import { listBackends, detectLocalCompute } from './compute_registry.js';
import { buildCpuPlan } from './cpu_orchestrator.js';
import { GpuWatchdog } from './watchdog.js';
import { PROYECTO, readMemory, topMemory, runIteration, ingestAuditLog, measureAll } from './cognitive_brain.js';
import { buildContractTemplate, localScreenplay, validateContract } from './contract.js';
import { GroqScreenwriter, GROQ_MODELS } from './groq.js';
import { ResearchWindow } from './research.js';
import { CognitiveBrain } from './brain.js';
import { FilmStudio } from './film.js';
import { buildProduccionEstado } from './produccion.js';
import { leerCredencialesTelegram, procesarUpdates, telegramApi } from './telegram.js';
import { TakeStore } from './store.js';
import { JobManager } from './jobs.js';

const PUBLIC_DIR = path.join(ROOT, 'public');
const MAX_BODY_BYTES = 32 * 1024 * 1024;

// Modal (reserva): el token vive SOLO en ~/.modal.toml del servidor (chmod 600),
// nunca en el repo ni en respuestas/logs. Nunca se devuelve su valor.
const MODAL_PERFIL = 'tramitepara-lang';
function rutaModalToml() { return path.join(os.homedir(), '.modal.toml'); }
function leerModalToml() {
  try {
    const texto = fs.readFileSync(rutaModalToml(), 'utf8');
    return { tieneId: /token_id\s*=\s*"/.test(texto), tieneSecret: /token_secret\s*=\s*"/.test(texto) };
  } catch { return { tieneId: false, tieneSecret: false }; }
}
function guardarModalToml(tokenId, tokenSecret) {
  const contenido = `[${MODAL_PERFIL}]\ntoken_id = "${tokenId}"\ntoken_secret = "${tokenSecret}"\nactive = true\n`;
  const archivo = rutaModalToml();
  fs.writeFileSync(archivo, contenido, { encoding: 'utf8', mode: 0o600 });
  try { fs.chmodSync(archivo, 0o600); } catch { /* best effort */ }
}
function rutaTelegramJson() { return path.join(os.homedir(), '.holyai0wood-telegram.json'); }
function leerTelegram() {
  try { return JSON.parse(fs.readFileSync(rutaTelegramJson(), 'utf8')); } catch { return {}; }
}
function guardarTelegram(token, chatId) {
  const archivo = rutaTelegramJson();
  fs.writeFileSync(archivo, JSON.stringify({ token, chat_id: String(chatId) }), { encoding: 'utf8', mode: 0o600 });
  try { fs.chmodSync(archivo, 0o600); } catch { /* best effort */ }
}
function execFileAsync(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: ROOT, timeout: 30000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}
async function intentarGithubSecrets(tokenId, tokenSecret) {
  const a = await execFileAsync('gh', ['secret', 'set', 'MODAL_TOKEN_ID', '--body', tokenId]);
  if (!a.ok) return `rechazado por GitHub: ${a.stderr.split('\n')[0].slice(0, 160)}`;
  const b = await execFileAsync('gh', ['secret', 'set', 'MODAL_TOKEN_SECRET', '--body', tokenSecret]);
  if (!b.ok) return `rechazado por GitHub: ${b.stderr.split('\n')[0].slice(0, 160)}`;
  return 'creados';
}

// Producción en vivo: runs de GitHub (Modal/Kaggle) con caché de 30 s.
// Best effort: si `gh` no está autenticado, el panel muestra inventario local.
let produccionCache = { at: 0, data: null };
async function obtenerRunsWorkflow(workflow, branch) {
  const r = await execFileAsync('gh', ['run', 'list', '--workflow', workflow, '--branch', branch, '--limit', '2', '--json', 'databaseId,status,conclusion,createdAt,updatedAt,url']);
  if (!r.ok) return [];
  try { return JSON.parse(r.stdout); } catch { return []; }
}
// Cerebro Telegram en vivo: long-polling mientras el Studio corre.
// Solo responde al chat autorizado; sin credenciales duerme sin molestar.
let tgOffset = 0;
let tgPollerIniciado = false;
function leerJsonProd(rel) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return null; }
}
async function accionesTelegramServer() {
  const branch = process.env.HOLY_BRANCH || 'arena/d26a3883-holyai0wood';
  return {
    refresh: async () => {
      await execFileAsync('python3', ['scripts/qc_video.py']);
      const e = await obtenerEstadoProduccion({ refresh: true });
      const vs = e.director?.qcVideo?.videos || [];
      return ['🔄 Refrescado: estado + QC.', ...vs.map((v) => `• ${v.archivo}: ${v.problemas?.length ? v.problemas.join(', ') : 'sin problemas'}`)].join('\n');
    },
    publicar: async () => {
      const r = await execFileAsync('gh', ['workflow', 'run', 'publicar-sitio.yml', '--ref', branch, '-f', 'motivo=telegram']);
      return r.ok ? '🌐 Publicación lanzada (GitHub Pages). Si es la primera vez, habilita Pages en Settings → Pages → GitHub Actions.' : `⚠️ No pude publicar: ${(r.stderr || 'gh sin acceso').split('\n')[0]}`;
    },
    despacharKaggle: async () => {
      const r = await execFileAsync('gh', ['workflow', 'run', 'bot-produccion.yml', '--ref', branch, '-f', 'despachar_kaggle=true']);
      return r.ok ? '🤖 Bot de producción lanzado: despachará Kaggle si hay slot libre y correrá el QC al cerrar.' : `⚠️ No pude lanzar el bot: ${(r.stderr || 'gh sin acceso').split('\n')[0]}`;
    },
  };
}
async function procesarPollerTelegram() {
  const creds = leerCredencialesTelegram();
  if (!creds.token || !creds.chatId) {
    await new Promise((r) => setTimeout(r, 30000));
    return;
  }
  const ctx = {
    estado: () => obtenerEstadoProduccion({ refresh: true }),
    qc: async () => leerJsonProd(path.join('data', 'produccion', 'qc_video.json')),
    siguiente: async () => (await obtenerEstadoProduccion()).bot?.siguiente || null,
    acciones: await accionesTelegramServer(),
  };
  const res = await telegramApi(creds.token, 'getUpdates', { offset: tgOffset, timeout: 25, allowed_updates: ['message'] });
  const updates = res.result || [];
  if (updates.length) {
    tgOffset = await procesarUpdates(updates, {
      chatIdAutorizado: creds.chatId,
      responder: (chat, texto) => telegramApi(creds.token, 'sendMessage', { chat_id: chat, text: String(texto).slice(0, 4000) }),
      ctx,
    });
  }
}
function iniciarPollerTelegram() {
  if (tgPollerIniciado) return;
  tgPollerIniciado = true;
  (async () => {
    for (;;) {
      try { await procesarPollerTelegram(); } catch { await new Promise((r) => setTimeout(r, 5000)); }
    }
  })();
}

async function obtenerEstadoProduccion({ refresh = false } = {}) {
  const ahora = Date.now();
  if (!refresh && produccionCache.data && ahora - produccionCache.at < 30000) return produccionCache.data;
  const branch = process.env.HOLY_BRANCH || 'arena/d26a3883-holyai0wood';
  const [runsModal, runsKaggle] = await Promise.all([
    obtenerRunsWorkflow('modal-render.yml', branch),
    obtenerRunsWorkflow('run-kaggle.yml', branch),
  ]);
  const data = buildProduccionEstado({ root: ROOT, runsModal, runsKaggle });
  produccionCache = { at: ahora, data };
  return data;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readRawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const err = new Error('Request body too large (max 32 MB)');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const err = new Error('Request body too large (max 32 MB)');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const err = new Error('Invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function overridesFrom(req) {
  const out = {};
  const url = req.headers['x-sd-engine-url'];
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) out.engineUrl = url.replace(/\/+$/, '');
  const key = req.headers['x-sd-api-key'];
  if (typeof key === 'string' && key) out.apiKey = key;
  return out;
}

async function probeOrNull(config, overrides) {
  const engine = new SdEngine({
    baseUrl: overrides.engineUrl || config.sdServerUrl,
    apiKey: overrides.apiKey || config.sdApiKey,
    timeoutMs: 4000,
  });
  try {
    return await engine.probe({ ttlMs: 3000 });
  } catch {
    return null;
  }
}

export function createServer(config = getConfig()) {
  const store = new TakeStore(config.dataDir);
  const jobs = new JobManager({ config, store });
  const brain = new CognitiveBrain({ dataFile: path.join(config.dataDir, 'brain.json') });
  const films = new FilmStudio({ dataDir: config.dataDir, brain, jobs });
  const research = new ResearchWindow({ cacheFile: path.join(config.dataDir, 'research.json') });
  try {
    const calibFile = path.join(config.dataDir, 'calibracion.json');
    if (fs.existsSync(calibFile)) setCalibration(JSON.parse(fs.readFileSync(calibFile, 'utf8')));
  } catch { /* calibración inválida -> factores 1.0 */ }
  const makeGroq = overrides => new GroqScreenwriter({
    apiKey: overrides.apiKey || config.groqApiKey,
    model: overrides.model || config.groqModel,
  });

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(u.pathname);

    // CORS: same-origin by default; allow explicitly configured origins.
    const origin = req.headers.origin;
    const allowOrigin = origin && config.allowedOrigins.includes(origin) ? origin : null;
    if (allowOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-SD-Engine-Url, X-SD-Api-Key');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(allowOrigin ? 204 : 403);
      res.end();
      return;
    }

    try {
      // ---------- API ----------
      if (pathname === '/api/recipes' && req.method === 'GET') {
        json(res, 200, {
          recipes: listRecipes(),
          hardwareProfiles: HARDWARE_PROFILES,
          sources: SOURCES,
        });
        return;
      }

      if (pathname === '/api/profiles' && req.method === 'GET') {
        json(res, 200, listProfiles());
        return;
      }

      if (pathname === '/api/models/audit' && req.method === 'GET') {
        const perfil = u.searchParams.get('perfil') || 'kaggle_t4';
        const pasos = Number(u.searchParams.get('pasos')) || 8;
        const usarLightVae = u.searchParams.get('light_vae') !== 'false';
        const models = MODEL_CATALOG.map(m => ({
          ...m,
          footprint: estimateFootprint(perfil, m.id, { usarLightVae, pasos }),
        }));
        json(res, 200, {
          perfil, pasos, usarLightVae,
          models,
          viables: models.filter(m => m.footprint.estado === 'optimo').map(m => m.id),
        });
        return;
      }

      if (pathname === '/api/contract/template' && req.method === 'GET') {
        json(res, 200, {
          template: buildContractTemplate(Object.fromEntries(u.searchParams)),
          groqModels: GROQ_MODELS,
          perfiles: DEPLOYMENT_PROFILES.map(p => p.id),
        });
        return;
      }

      if (pathname === '/api/contract/validate' && req.method === 'POST') {
        const body = await readJson(req);
        json(res, 200, validateContract(body.contract || body));
        return;
      }

      if (pathname === '/api/guion' && req.method === 'POST') {
        const body = await readJson(req);
        try {
          const result = await makeGroq({
            apiKey: body.apiKey || (body.headers?.['x-groq-key'] ?? undefined),
            model: body.model,
          }).generate(body.brief || {}, {
            allowFallback: body.allowFallback !== false,
          });
          if (result.contract?.configuracion_hardware) {
            brain.configuracionHardware = result.contract.configuracion_hardware;
            brain.setTelemetry({
              estado_sistema: result.audit.metrics.estado,
              herramientas_descubiertas: result.contract.telemetria_cerebro?.herramientas_descubiertas || [],
            });
          }
          json(res, 200, result);
        } catch (err) {
          json(res, 502, { error: err.message });
        }
        return;
      }

      if (pathname === '/api/research' && (req.method === 'GET' || req.method === 'POST')) {
        const force = req.method === 'POST' ? (await readJson(req)).force !== false : false;
        try {
          const scan = await research.scan({ force });
          if (scan.integrables > 0) {
            brain.setTelemetry({
              estado_sistema: 'actualizando_repos',
              herramientas_descubiertas: scan.herramientas_descubiertas,
            });
          } else {
            brain.setTelemetry({ estado_sistema: 'optimo' });
          }
          json(res, 200, scan);
        } catch (err) {
          json(res, 502, { error: err.message });
        }
        return;
      }

      if (pathname === '/api/films/from-contract' && req.method === 'POST') {
        const body = await readJson(req);
        const audit = validateContract(body.contract || body);
        if (!audit.valid) {
          json(res, 400, { error: 'Contrato inválido', errors: audit.errors, warnings: audit.warnings });
          return;
        }
        const contract = audit.contract;
        const hw = contract.configuracion_hardware;
        brain.configuracionHardware = hw;
        brain.budget.maxShots = Math.max(1, Math.min(24, contract.escenas.length));
        brain.setTelemetry({
          estado_sistema: audit.metrics.estado,
          herramientas_descubiertas: contract.telemetria_cerebro?.herramientas_descubiertas || [],
        });
        const shots = contract.escenas.map(s => ({
          id: `shot_${String(s.plano_id).padStart(2, '0')}`,
          prompt: [s.prompt_visual, s.dialogo_audio?.texto ? `Diálogo (${s.dialogo_audio.idioma}, ${s.dialogo_audio.tono}): ${s.dialogo_audio.texto}` : '']
            .filter(Boolean).join(' | '),
          recipe: hw.perfil === 'local_low_vram' ? 'llada-image-turbo' : 'minimax-h3-fl2va',
          mode: hw.perfil === 'local_low_vram' ? 'image' : 'video',
          durationSeconds: s.duracion_segundos,
          estimatedMinutes: Number(((s.duracion_segundos * 24 * audit.metrics.msPerFrame) / 60000).toFixed(2)) || 2,
          steps: hw.pasos_inferencia,
        }));
        try {
          const film = await films.createFilm({
            title: contract.proyecto_id,
            language: contract.escenas[0]?.dialogo_audio?.idioma || 'es',
            synopsis: `Perfil ${hw.perfil} · ${hw.modelo_seleccionado} · LightVAE ${hw.usar_light_vae ? 'ON' : 'OFF'}`,
            shots,
          });
          if (body.render) films.render(film.id);
          json(res, 201, { film, audit });
        } catch (err) {
          json(res, 400, { error: err.message, audit });
        }
        return;
      }

      if (pathname === '/api/brain' && req.method === 'GET') {
        json(res, 200, { ...brain.status(), investigacion: research.status() });
        return;
      }

      if (pathname === '/api/brain/event' && req.method === 'POST') {
        const body = await readJson(req);
        json(res, 200, brain.consumeEvent(body));
        return;
      }

      if (pathname === '/api/brain/tick' && req.method === 'POST') {
        const body = await readJson(req);
        json(res, 200, films.tick(body.filmId || null));
        return;
      }

      if (pathname === '/api/brain/feedback' && req.method === 'POST') {
        const body = await readJson(req);
        const result = films.feedback(body.filmId, body.shotId, body.reward);
        json(res, result ? 200 : 404, result || { error: 'Film not found' });
        return;
      }

      if (pathname === '/api/films' && req.method === 'GET') {
        json(res, 200, { films: films.listFilms() });
        return;
      }

      if (pathname === '/api/films' && req.method === 'POST') {
        const body = await readJson(req);
        try {
          const film = await films.createFilm(body);
          json(res, 201, film);
        } catch (err) {
          json(res, 400, { error: err.message });
        }
        return;
      }

      const filmAction = pathname.match(/^\/api\/films\/([^/]+)(\/(plan|render|feedback|events|export|download))?$/);
      if (filmAction) {
        const id = filmAction[1];
        const action = filmAction[3];
        if (!action && req.method === 'GET') {
          const film = films.getFilm(id);
          json(res, film ? 200 : 404, film || { error: 'Film not found' });
          return;
        }
        if (action === 'plan' && req.method === 'POST') {
          const film = await films.replan(id);
          json(res, film ? 200 : 404, film || { error: 'Film not found' });
          return;
        }
        if (action === 'render' && req.method === 'POST') {
          const film = films.render(id);
          json(res, film ? 202 : 404, film || { error: 'Film not found' });
          return;
        }
        if (action === 'feedback' && req.method === 'POST') {
          const body = await readJson(req);
          const result = films.feedback(id, body.shotId, body.reward);
          json(res, result ? 200 : 404, result || { error: 'Film not found' });
          return;
        }
        if (action === 'events' && req.method === 'GET') {
          const film = films.getFilm(id);
          if (!film) { json(res, 404, { error: 'Film not found' }); return; }
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          let closed = false;
          let poller = null;
          const heartbeat = setInterval(() => { if (!closed) res.write(': ping\n\n'); }, 15000);
          const cleanup = () => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            if (poller) clearInterval(poller);
          };
          req.on('close', cleanup);
          res.on('close', cleanup);
          const tick = () => {
            if (closed) return;
            const current = films.getFilm(id);
            if (!current) return;
            res.write(`event: film\ndata: ${JSON.stringify(current)}\n\n`);
            const done = !current.rendering && ['completed', 'partial', 'planned', 'error'].includes(current.status);
            if (done) { cleanup(); res.end(); }
          };
          tick();
          if (!closed) poller = setInterval(tick, 400);
          return;
        }
        if (action === 'export' && req.method === 'GET') {
          const film = films.getFilm(id);
          if (!film) { json(res, 404, { error: 'Film not found' }); return; }
          json(res, 200, {
            filmId: id,
            manifest: film.manifest,
            downloads: ['manifest.json', 'assemble.sh', 'telemetria.jsonl'].map(file =>
              ({ file, url: `/api/films/${encodeURIComponent(id)}/download?file=${file}` })),
          });
          return;
        }
        if (action === 'download' && req.method === 'GET') {
          const film = films.getFilm(id);
          const allowed = new Set(['manifest.json', 'assemble.sh', 'telemetria.jsonl', 'concat.txt']);
          const file = u.searchParams.get('file');
          if (!film || !allowed.has(file)) { json(res, 404, { error: 'File not found' }); return; }
          const full = path.join(config.dataDir, 'films', id, file);
          if (!fs.existsSync(full)) { json(res, 404, { error: 'File not found' }); return; }
          res.writeHead(200, {
            'Content-Type': file.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8',
            'Content-Disposition': `attachment; filename="${file}"`,
          });
          fs.createReadStream(full).pipe(res);
          return;
        }
      }

      if (pathname === '/api/calibracion' && req.method === 'GET') {
        const file = path.join(config.dataDir, 'calibracion.json');
        if (!fs.existsSync(file)) {
          json(res, 200, { calibrado: false, muestras: 0, formula: 'estimacion por catalogo' });
          return;
        }
        try {
          const calibration = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (calibration.calibrado) setCalibration(calibration);
          json(res, 200, { ...calibration, aplicada: getCalibration() });
        } catch { json(res, 200, { calibrado: false, muestras: 0, error: 'calibracion.json invalido' }); }
        return;
      }

      if (pathname === '/api/calibracion/import' && req.method === 'POST') {
        const raw = (await readRawBody(req)).trim();
        if (!raw) { json(res, 400, { error: 'Cuerpo vacio: pega el JSONL de guion_produccion.telemetria.jsonl' }); return; }
        let text = raw;
        if (raw.startsWith('{') && raw.endsWith('}')) {
          let parsed;
          try { parsed = JSON.parse(raw); } catch { parsed = null; }
          if (parsed && typeof parsed.jsonl === 'string') text = parsed.jsonl;
        }
        const records = parseTelemetryJsonl(text);
        if (!records.length) {
          json(res, 400, { error: 'Sin registros JSONL validos (se requieren estimado y medido)' });
          return;
        }
        const { result, por_plano } = calibrateRecords(records);
        if (!result.calibrado) {
          json(res, 422, { error: 'Solo se recibieron mediciones sinteticas o preview (ms<10 sin VRAM); no se calibra', muestras: 0, por_plano });
          return;
        }
        const file = path.join(config.dataDir, 'calibracion.json');
        fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n', 'utf8');
        setCalibration(result);
        json(res, 200, { ...result, aplicada: getCalibration(), por_plano });
        return;
      }

      // ---------- Herramienta Kaggle Public API ----------
      if (pathname === '/api/kaggle/token' && (req.method === 'GET' || req.method === 'POST')) {
        const body = req.method === 'POST' ? await readJson(req) : {};
        const token = loadKaggleToken(body.token || '');
        const baseUrl = String(body.baseUrl || process.env.KAGGLE_API_BASE || 'https://api.kaggle.com').replace(/\/+$/, '');
        const client = new KaggleApiClient({ token, baseUrl });
        if (!token) {
          json(res, 200, { token_present: false, token_mask: '', api_base: baseUrl,
            hint: 'Guarda tu token en ~/.kaggle/access_token o KAGGLE_API_TOKEN' });
          return;
        }
        if (body.probe !== true && u.searchParams.get('probe') !== '1') {
          json(res, 200, { token_present: true, token_mask: maskToken(token), api_base: baseUrl, connectivity: 'no_probe' });
          return;
        }
        try {
          const usuario = await client.inferUsername();
          json(res, 200, { token_present: true, token_mask: maskToken(token), api_base: baseUrl,
            connectivity: 'ok', usuario: usuario || null });
        } catch (err) {
          json(res, 200, { token_present: true, token_mask: maskToken(token), api_base: baseUrl,
            connectivity: 'error', error: err.message, code: err.code || 'API_ERROR' });
        }
        return;
      }

      if (pathname === '/api/kaggle/push' && req.method === 'POST') {
        const body = await readJson(req);
        const user = String(body.user || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        if (!user) { json(res, 400, { error: 'Indica tu usuario de Kaggle en el campo user' }); return; }
        const suffix = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 12);
        const slug = `${user}/${String(body.slug || `holyai0wood-t4-${suffix}`).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
        const title = String(body.title || `HOLYai0wood Studio · T4x2 · ${suffix}`);
        const nbRel = String(body.notebook || 'colab/HOLYai0wood_H3_T4.ipynb');
        const nbPath = path.resolve(ROOT, nbRel);
        if (!nbPath.startsWith(ROOT + path.sep) || !fs.existsSync(nbPath)) {
          json(res, 400, { error: 'Notebook no encontrado dentro del repo' }); return;
        }
        const client = new KaggleApiClient({ token: loadKaggleToken(body.token || ''), baseUrl: body.baseUrl });
        try {
          const pushed = await client.kernelsPush({ slug, title, text: normalizeNotebook(nbPath) });
          if (pushed.error) { json(res, 502, { error: `Kaggle: ${pushed.error}` }); return; }
          const ref = normalizeRef(pushed.ref) || slug;
          json(res, 200, { ...pushed, ref, url: pushed.url || `https://www.kaggle.com/code/${ref}` });
        } catch (err) {
          json(res, err.code === 'AUTH' ? 401 : 502, { error: err.message, code: err.code || 'API_ERROR' });
        }
        return;
      }

      if (pathname === '/api/kaggle/status' && req.method === 'POST') {
        const body = await readJson(req);
        const client = new KaggleApiClient({ token: loadKaggleToken(body.token || ''), baseUrl: body.baseUrl });
        try { json(res, 200, await client.kernelsStatus(body.ref)); }
        catch (err) { json(res, err.code === 'AUTH' ? 401 : 502, { error: err.message, code: err.code || 'API_ERROR' }); }
        return;
      }

      if (pathname === '/api/kaggle/collect' && req.method === 'POST') {
        const body = await readJson(req);
        const client = new KaggleApiClient({ token: loadKaggleToken(body.token || ''), baseUrl: body.baseUrl });
        try {
          const ref = String(body.ref || '');
          const out = await client.kernelsOutput(ref);
          const dir = path.resolve(config.dataDir, 'kaggle_real');
          fs.mkdirSync(dir, { recursive: true });
          if (out.log) fs.writeFileSync(path.join(dir, 'log.txt'), out.log, 'utf8');
          const files = [];
          for (const f of out.files || []) {
            if (!f?.url || !f?.file_name) continue;
            const name = path.basename(f.file_name);
            if (!/telemetria\.jsonl$|\.json$/.test(name)) continue;
            const bytes = await client.downloadOutput(f.url, {
              authenticated: String(f.url).startsWith(client.baseUrl),
            });
            fs.writeFileSync(path.join(dir, name), bytes);
            files.push(name);
          }
          const tel = path.join(dir, 'guion_produccion.telemetria.jsonl');
          let calibracion = { calibrado: false, muestras: 0, formula: 'estimacion por catalogo' };
          if (fs.existsSync(tel)) {
            const { result, por_plano } = calibrateRecords(parseTelemetryJsonl(fs.readFileSync(tel, 'utf8')));
            if (result.calibrado) {
              fs.writeFileSync(path.join(config.dataDir, 'calibracion.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
              setCalibration(result);
              calibracion = { ...result, por_plano };
            }
          }
          json(res, 200, { ref, files, dir, calibracion });
        } catch (err) {
          json(res, err.code === 'AUTH' ? 401 : 502, { error: err.message, code: err.code || 'API_ERROR' });
        }
        return;
      }

      // ---------- Cerebro Cognitivo (Vigía que aprende del proyecto) ----------
      if (pathname === '/api/cognitive' && req.method === 'GET') {
        const state = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cognitive_state.json'), 'utf8')); } catch { return null; } })();
        const audit = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'colab_real', 'audit_ultimo.json'), 'utf8')); } catch { return null; } })();
        json(res, 200, {
          proyecto: PROYECTO,
          backends: listBackends(process.env),
          memoria_total: readMemory().length,
          memoria_top: topMemory(10),
          iteracion: state,
          guion_inicial: 'guion_produccion.json',
          mediciones: measureAll(),
          auditoria_colab: audit,
        });
        return;
      }

      if (pathname === '/api/cognitive/iterate' && req.method === 'POST') {
        const body = await readJson(req);
        const result = runIteration({
          id: body.id || `ITER_HOLY_${String(Date.now()).slice(-6)}`,
          state: (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cognitive_state.json'), 'utf8')); } catch { return {}; } })(),
          reward: body.reward && typeof body.reward.value === 'number' ? body.reward : null,
        });
        json(res, 200, result);
        return;
      }

      // Ingesta de log literal de Colab/Kaggle: medir todo, diagnosticar y aprender.
      if (pathname === '/api/cognitive/audit' && req.method === 'POST') {
        const raw = await readRawBody(req);
        let body = {};
        try { body = JSON.parse(raw); } catch { body = { log: raw }; }
        const log = body.log ?? body.text ?? raw;
        if (!String(log).trim()) { json(res, 400, { error: 'Pega el log de auditoría de Colab/Kaggle' }); return; }
        const t0 = performance.now();
        const result = ingestAuditLog(log, {
          id: body.id || `ITER_HOLY_${String(Date.now()).slice(-6)}`,
          dryRun: Boolean(body.dry_run),
          state: (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'cognitive_state.json'), 'utf8')); } catch { return {}; } })(),
        });
        result.latencia_ingesta_ms = Number((performance.now() - t0).toFixed(2));
        json(res, 200, result);
        return;
      }

      if (pathname === '/api/cognitive/repair-cell' && req.method === 'GET') {
        const compacta = fs.readFileSync(path.join(ROOT, 'colab', 'CELL_COPY_PASTE_T4.py'), 'utf8');
        const completa = fs.readFileSync(path.join(ROOT, 'colab', 'REPARAR_Y_RENDER_T4.py'), 'utf8');
        json(res, 200, {
          archivo: 'colab/CELL_COPY_PASTE_T4.py',
          alternativa: 'colab/REPARAR_Y_RENDER_T4.py',
          notebook: 'colab/HOLYai0wood_H3_T4.ipynb',
          colab_url: 'https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_H3_T4.ipynb',
          corrige: ['cmake sin -S (rc=1)', 'git clone a /content/sdcpp existente (rc=128)',
                    'submodulo ggml vacio', 'binario CUDA12 precompilado sin compilar',
                    '4 componentes MiniMax-H3', 'flags y API nativa sd.cpp actuales'],
          reutiliza_pesos: '4 componentes de unsloth/MiniMax-H3-GGUF (25,6 GB en caché HF)',
          celda: compacta,
          celda_completa: completa,
        });
        return;
      }

      if (pathname === '/api/produccion/estado' && req.method === 'GET') {
        json(res, 200, await obtenerEstadoProduccion({ refresh: u.searchParams.get('refresh') === '1' }));
        return;
      }

      if (pathname.startsWith('/api/produccion/keyframe/') && req.method === 'GET') {
        const nombre = decodeURIComponent(pathname.slice('/api/produccion/keyframe/'.length));
        if (!/^[\w.-]+\.jpg$/.test(nombre) || nombre.includes('..')) {
          json(res, 400, { error: 'Nombre de keyframe inválido' });
          return;
        }
        const full = path.join(ROOT, 'data', 'keyframes', nombre);
        if (!fs.existsSync(full)) { json(res, 404, { error: 'Keyframe no encontrado' }); return; }
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' });
        fs.createReadStream(full).pipe(res);
        return;
      }

      // Demo «Romero en ruinas»: vídeo real, metadatos medidos y diff exacto del guion.
      if (pathname === '/api/modal/status' && req.method === 'GET') {
        const cfg = leerModalToml();
        json(res, 200, { perfil: MODAL_PERFIL, configurado: cfg.tieneId && cfg.tieneSecret,
          fuente: 'servidor local (~/.modal.toml, fuera del repo)' });
        return;
      }

      if (pathname === '/api/modal/credentials' && req.method === 'POST') {
        let body = {};
        try { body = JSON.parse(await readRawBody(req)); } catch { json(res, 400, { error: 'JSON invalido' }); return; }
        const tokenId = String(body.tokenId || '').trim();
        const tokenSecret = String(body.tokenSecret || '').trim();
        if (!tokenId.startsWith('ak-') || !tokenSecret.startsWith('as-')) {
          json(res, 400, { error: 'Formato invalido: el Token ID empieza con ak- y el Token Secret con as-' });
          return;
        }
        guardarModalToml(tokenId, tokenSecret);
        const githubSecrets = process.env.HOLY_NO_GH_SECRETS === '1'
          ? 'omitido (entorno de prueba)'
          : await intentarGithubSecrets(tokenId, tokenSecret);
        json(res, 200, { guardadoLocal: true, perfil: MODAL_PERFIL, githubSecrets });
        return;
      }

      if (pathname === '/api/telegram/status' && req.method === 'GET') {
        const t = leerTelegram();
        json(res, 200, { configurado: Boolean(t.token && t.chat_id), chat_id: t.chat_id || null,
          fuente: 'servidor local (~/.holyai0wood-telegram.json, fuera del repo)' });
        return;
      }

      if (pathname === '/api/telegram/credentials' && req.method === 'POST') {
        let body = {};
        try { body = JSON.parse(await readRawBody(req)); } catch { json(res, 400, { error: 'JSON invalido' }); return; }
        const token = String(body.token || '').trim();
        const chatId = String(body.chatId || '').trim();
        if (!/^\d+:[A-Za-z0-9_-]{10,}$/.test(token) || !chatId) {
          json(res, 400, { error: 'Formato invalido: pega el token NUEVO de BotFather y tu chat_id' });
          return;
        }
        guardarTelegram(token, chatId);
        iniciarPollerTelegram();
        json(res, 200, { guardadoLocal: true });
        return;
      }

      if ((pathname === '/api/pura-vida/video' || pathname === '/api/prueba/video') && (req.method === 'GET' || req.method === 'HEAD')) {
        const video = path.join(ROOT, 'data', 'demo', pathname === '/api/prueba/video' ? 'modal_kf01_anim.mp4' : 'pura_vida_corto.mp4');
        if (!fs.existsSync(video)) { json(res, 404, { error: 'Cortometraje aun no cosechado de Kaggle' }); return; }
        const size = fs.statSync(video).size;
        const range = req.headers.range;
        const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
        if (range) {
          const [s, e] = range.replace(/bytes=/, '').split('-');
          const start = Number(s) || 0;
          const end = e ? Math.min(Number(e), size - 1) : size - 1;
          if (start >= size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
          res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(video, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { ...headers, 'Content-Length': size });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(video).pipe(res);
        }
        return;
      }

      if (pathname === '/api/demo/metadata' && req.method === 'GET') {
        const meta = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'demo', 'telemetria_demo.json'), 'utf8')); } catch { return null; } })();
        const contract = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'guion_produccion.json'), 'utf8')); } catch { return null; } })();
        json(res, 200, { demo: meta, contrato: contract, mediciones: measureAll().corto });
        return;
      }

      if (pathname === '/api/demo/video' && (req.method === 'GET' || req.method === 'HEAD')) {
        const video = path.join(ROOT, 'data', 'demo', 'romero_en_ruinas_demo.mp4');
        if (!fs.existsSync(video)) { json(res, 404, { error: 'Demo no encontrada' }); return; }
        const size = fs.statSync(video).size;
        const range = req.headers.range;
        const headers = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
        if (range) {
          const [s, e] = range.replace(/bytes=/, '').split('-');
          const start = Number(s) || 0;
          const end = e ? Math.min(Number(e), size - 1) : size - 1;
          if (start >= size || end < start) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
          res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(video, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { ...headers, 'Content-Length': size });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(video).pipe(res);
        }
        return;
      }

      if (pathname === '/api/demo/script-diff' && req.method === 'GET') {
        const antes = {
          genre: 'zombis gore, blanco y negro con rojo saturado, 35mm, estilo Romero y Tarantino',
          lighting: 'nocturna_fria',
          estilo_render: 'B/N + ROJO',
          escenas: [
            'grano 35mm blanco y negro con charcos de rojo',
            'sangre fresca en la piedra',
            'sangre arterial rojo saturado sobre blanco y negro',
            'contraluz rojo',
            'salpicaduras rojas',
            'plano final en blanco y negro con sangre en la lente',
          ],
        };
        const brief = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'brief_demo.json'), 'utf8')); } catch { return {}; } })();
        const contract = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'guion_produccion.json'), 'utf8')); } catch { return {}; } })();
        const demo = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'demo', 'telemetria_demo.json'), 'utf8')); } catch { return {}; } })();
        const cambios = [
          { campo: 'brief.genre', antes: antes.genre, ahora: brief.genre, motivo: 'Prohibido blanco y negro; ultra gore a todo color' },
          { campo: 'brief.lighting', antes: antes.lighting, ahora: brief.lighting, motivo: 'Contraste cromático rojo/ámbar/verde morgue' },
          { campo: 'brief.scenes[0..5]', antes: antes.escenas.join(' | '), ahora: (brief.scenes || []).join(' | '), motivo: 'Vísceras, desgarros y sangre arterial en los 6 planos' },
          { campo: 'guion_produccion.json → escenas[i].prompt_visual', antes: '...blanco y negro con rojo saturado...', ahora: '...ultra gore a todo color... SÍN blanco y negro', motivo: 'Cada prompt del contrato arrastra el estilo al motor MiniMax-H3' },
          { campo: 'scripts/build_demo_film.py --style', antes: 'bn_rojo (concept frames B/N)', ahora: demo.estilo || 'ultra_gore_color', motivo: 'Demo visible en el reproductor: color + densidad de gore x2' },
          { campo: 'kaggle/ONE_CELL.py · cmake', antes: 'cmake -B /content/sdcpp/build -DSD_CUDA=ON (rc=1)', ahora: 'cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON', motivo: 'Corrige CMake Error: source directory /content/HOLYai0wood sin CMakeLists.txt' },
        ];
        json(res, 200, {
          guion: 'guion_produccion.json',
          obra: 'Romero en ruinas',
          planos: contract.escenas?.length ?? 0,
          frames_contrato: 1356,
          duracion_segundos: 64.5,
          blanco_y_negro: demo.blanco_y_negro ?? false,
          ultra_gore: demo.ultra_gore ?? true,
          cambios,
          donde_modificar: [
            'data/brief_demo.json (genre, lighting, scenes)',
            'guion_produccion.json (escenas[i].prompt_visual) → regenerar con python3 python/pipeline.py --brief data/brief_demo.json --out guion_produccion.json',
            'kaggle/ONE_CELL.py (genre embebido + fix cmake -S)',
            'scripts/build_demo_film.py (--style ultra_gore_color)',
          ],
        });
        return;
      }

      // ---------- Cerebro Vigía GPU + Orquesta CPU ----------
      if (pathname === '/api/computo' && req.method === 'GET') {
        json(res, 200, { backends: listBackends(process.env), local: detectLocalCompute(),
          activo: 'colab_cpu_12h', presupuesto_usd: 0 });
        return;
      }

      if (pathname === '/api/watchdog/probe' && req.method === 'POST') {
        const body = await readJson(req);
        const client = new KaggleApiClient({ token: loadKaggleToken(body.token || ''), baseUrl: body.baseUrl });
        const wd = new GpuWatchdog({ kaggle: client, stateFile: path.join(config.dataDir, 'watchdog.json') });
        try { json(res, 200, await wd.check({ launch: false })); }
        catch (err) { json(res, err.code === 'AUTH' ? 401 : 502, { error: err.message, code: err.code || 'API_ERROR' }); }
        return;
      }

      if (pathname === '/api/cpu-orchestrate' && req.method === 'POST') {
        const body = await readJson(req);
        const args = ['python/cpu_benchmark.py', '--out', 'data/cpu_benchmark.json'];
        if (body.engineCmd) args.push('--engine-cmd', String(body.engineCmd));
        const r = await new Promise(resolve => {
          const p = spawn('python3', args, { cwd: ROOT });
          let stdout = '', stderr = '';
          p.stdout.on('data', d => { stdout += d; });
          p.stderr.on('data', d => { stderr += d; });
          const timer = setTimeout(() => p.kill(), 120000);
          p.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
        });
        let benchmark = null;
        if (r.code === 0) {
          try { benchmark = JSON.parse(await fs.promises.readFile(path.join(ROOT, 'data/cpu_benchmark.json'), 'utf8')); }
          catch { benchmark = null; }
        }
        const plan = buildCpuPlan({ hardware: detectLocalCompute(), benchmark, horas: Number(body.horas) || 12 });
        await fs.promises.mkdir(config.dataDir, { recursive: true });
        await fs.promises.writeFile(path.join(config.dataDir, 'cpu_orquestacion.json'),
          JSON.stringify(plan, null, 2) + '\n', 'utf8');
        json(res, 200, { ...plan, benchmark_error: r.code === 0 ? null : (r.stderr || 'benchmark falló').slice(-500) });
        return;
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        const overrides = overridesFrom(req);
        const probe = await probeOrNull(config, overrides);
        json(res, 200, {
          ok: true,
          engine: {
            reachable: Boolean(probe),
            native: Boolean(probe?.native),
            url: overrides.engineUrl || config.sdServerUrl,
            model: probe?.capabilities?.model || null,
            supportedModes: probe?.capabilities?.supported_modes || [],
          },
          previewMode: !probe,
          localModels: scanModelDir(config.modelDir),
          galleryCount: store.takes.length,
        });
        return;
      }

      if (pathname === '/api/capabilities' && req.method === 'GET') {
        const probe = await probeOrNull(config, overridesFrom(req));
        if (!probe) {
          json(res, 200, { reachable: false, native: false, capabilities: null, discovery: {} });
          return;
        }
        json(res, 200, probe);
        return;
      }

      if (pathname === '/api/models' && req.method === 'GET') {
        const probe = await probeOrNull(config, overridesFrom(req));
        json(res, 200, {
          local: scanModelDir(config.modelDir),
          server: {
            checkpoints: probe?.discovery?.['sd-models'] || [],
            loras: probe?.discovery?.loras || probe?.capabilities?.loras || [],
            samplers: probe?.capabilities?.samplers?.length
              ? probe.capabilities.samplers
              : ((probe?.discovery?.samplers || []).map(s => s.name).filter(Boolean).length
                ? probe.discovery.samplers.map(s => s.name)
                : ['euler_a', 'euler', 'dpmpp_2m', 'dpmpp_2m_sde', 'heun', 'ddim']),
            schedulers: probe?.capabilities?.schedulers?.length
              ? probe.capabilities.schedulers
              : ((probe?.discovery?.schedulers || []).map(s => s.name).filter(Boolean).length
                ? probe.discovery.schedulers.map(s => s.name)
                : ['discrete', 'karras', 'exponential', 'simple', 'sgm_uniform', 'beta']),
            upscalers: probe?.capabilities?.upscalers || probe?.discovery?.upscalers || [],
          },
          reachable: Boolean(probe),
        });
        return;
      }

      if (pathname === '/api/gallery' && req.method === 'GET') {
        json(res, 200, { takes: store.list({ limit: u.searchParams.get('limit') || 100 }) });
        return;
      }

      const galleryDelete = pathname.match(/^\/api\/gallery\/([^/]+)$/);
      if (galleryDelete && req.method === 'DELETE') {
        const deleted = store.delete(galleryDelete[1]);
        json(res, deleted ? 200 : 404, { deleted });
        return;
      }

      const mediaMatch = pathname.match(/^\/api\/media\/([^/]+)$/);
      if (mediaMatch && req.method === 'GET') {
        const full = store.mediaPath(mediaMatch[1]);
        if (!full || !fs.existsSync(full)) {
          json(res, 404, { error: 'Media not found' });
          return;
        }
        const ext = path.extname(full).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=3600',
        });
        fs.createReadStream(full).pipe(res);
        return;
      }

      if (pathname === '/api/jobs' && req.method === 'GET') {
        json(res, 200, { jobs: jobs.list({ limit: u.searchParams.get('limit') || 40 }) });
        return;
      }

      if (pathname === '/api/jobs' && req.method === 'POST') {
        const body = await readJson(req);
        if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
          json(res, 400, { error: 'prompt is required' });
          return;
        }
        const overrides = overridesFrom(req);
        const job = jobs.create(body, overrides);
        json(res, 202, job, { Location: `/api/jobs/${job.id}` });
        return;
      }

      const jobMatch = pathname.match(/^\/api\/jobs\/([^/]+)(\/(events|cancel))?$/);
      if (jobMatch) {
        const id = jobMatch[1];
        const action = jobMatch[3];
        if (!action && req.method === 'GET') {
          const job = jobs.get(id);
          json(res, job ? 200 : 404, job || { error: 'Job not found' });
          return;
        }
        if (action === 'cancel' && req.method === 'POST') {
          const job = await jobs.cancel(id, overridesFrom(req));
          json(res, job ? 200 : 404, job || { error: 'Job not found' });
          return;
        }
        if (action === 'events' && req.method === 'GET') {
          if (!jobs.get(id)) {
            json(res, 404, { error: 'Job not found' });
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          });
          let closed = false;
          let unsubscribe = () => {};
          const heartbeat = setInterval(() => { if (!closed) res.write(': ping\n\n'); }, 15000);
          const cleanup = () => {
            if (closed) return;
            closed = true;
            clearInterval(heartbeat);
            unsubscribe();
          };
          const send = ({ event, data }) => {
            if (closed) return;
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
            if (['completed', 'failed', 'cancelled'].includes(data?.status)) {
              cleanup();
              res.end();
            }
          };
          req.on('close', cleanup);
          res.on('close', cleanup);
          unsubscribe = jobs.subscribe(id, send);
          if (closed) res.end();
          return;
        }
      }

      if (pathname.startsWith('/api/')) {
        json(res, 404, { error: 'Unknown API endpoint' });
        return;
      }

      // ---------- Static UI ----------
      let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
      filePath = path.resolve(filePath);
      if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
        json(res, 403, { error: 'Forbidden' });
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        filePath = path.join(PUBLIC_DIR, 'index.html');
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
        'Cache-Control': path.extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=300',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      const status = err.status || (err.name === 'AbortError' ? 504 : 500);
      json(res, status, { error: err.message || 'Internal server error' });
    }
  });

  return { server, config, store, jobs, brain, films, research };
}

// Start directly when executed as the entry point.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, config } = createServer();
  iniciarPollerTelegram();
  server.listen(config.port, config.host, () => {
    console.log(`HOLYai0wood studio  →  http://localhost:${config.port}`);
    console.log(`sd-server target    →  ${config.sdServerUrl}`);
    console.log(`model dir           →  ${config.modelDir}`);
    console.log(`gallery             →  ${config.dataDir}/gallery`);
  });
}
