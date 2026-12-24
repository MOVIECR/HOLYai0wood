import crypto from 'node:crypto';
import { SdEngine, EngineError } from './engine.js';
import { renderConceptFrame } from './catalog.js';
import { applyRecipe } from './recipes.js';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);
const POLL_INTERVAL_MS = 450;

function sleep(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
    }
  });
}

/** Avoid resending large preview frames on terminal/status events or old history. */
function stripPreview(data) {
  if (!data?.progress?.preview) return data;
  return { ...data, progress: { ...data.progress, preview: null } };
}

export class JobManager {
  constructor({ config, store }) {
    this.config = config;
    this.store = store;
    this.jobs = new Map();
    this.listeners = new Map();
  }

  engineFor({ engineUrl, apiKey } = {}) {
    return new SdEngine({
      baseUrl: engineUrl || this.config.sdServerUrl,
      apiKey: apiKey || this.config.sdApiKey,
      timeoutMs: this.config.timeoutMs,
    });
  }

  create(rawSpec, overrides = {}) {
    const spec = applyRecipe(rawSpec);
    const id = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const job = {
      id,
      status: 'queued',
      mode: spec.mode === 'video' ? 'video' : (spec.mode === 'edit' ? 'edit' : 'image'),
      recipe: spec.recipe || null,
      engineApi: null,
      preview: false,
      spec: { ...spec },
      progress: { stage: 'queued', progress: 0, step: null, totalSteps: null, preview: null, queuePosition: null },
      createdAt: Date.now(),
      startedAt: null,
      completedAt: null,
      error: null,
      take: null,
      history: [],
      _cancelRequested: false,
      _nativeJobId: null,
    };
    this.jobs.set(id, job);
    this.emit(id, 'status', this.publicJob(job));
    void this.#run(job, overrides);
    return this.publicJob(job);
  }

  get(id) {
    const job = this.jobs.get(id);
    return job ? this.publicJob(job) : null;
  }

  list({ limit = 40 } = {}) {
    return [...this.jobs.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, Math.max(1, Math.min(200, Number(limit) || 40)))
      .map(j => this.publicJob(j));
  }

  async cancel(id, overrides = {}) {
    const job = this.jobs.get(id);
    if (!job) return null;
    if (TERMINAL.has(job.status)) return this.publicJob(job);
    job._cancelRequested = true;
    if (job._nativeJobId) {
      const engine = this.engineFor(overrides);
      try {
        await engine.cancelJob(job._nativeJobId);
      } catch { /* job may already have finished */ }
    }
    return this.publicJob(job);
  }

  subscribe(id, listener) {
    const job = this.jobs.get(id);
    if (!job) return () => {};
    // Replay history to late SSE subscribers.
    for (const event of job.history) listener(event);
    if (!this.listeners.has(id)) this.listeners.set(id, new Set());
    this.listeners.get(id).add(listener);
    if (TERMINAL.has(job.status)) {
      queueMicrotask(() => this.listeners.get(id)?.delete(listener));
    }
    return () => this.listeners.get(id)?.delete(listener);
  }

  emit(id, event, payload) {
    const job = this.jobs.get(id);
    const wire = event === 'progress' ? payload : stripPreview(payload);
    if (job) {
      // Keep only the most recent preview frame in replay history.
      for (let i = 0; i < job.history.length; i++) {
        if (job.history[i].data?.progress?.preview) {
          job.history[i] = { ...job.history[i], data: stripPreview(job.history[i].data) };
        }
      }
      job.history.push({ event, data: event === 'progress' ? payload : stripPreview(payload) });
      if (job.history.length > 80) job.history.splice(0, job.history.length - 80);
    }
    const set = this.listeners.get(id);
    if (!set) return;
    for (const listener of set) {
      try { listener({ event, data: wire }); } catch { /* disconnected client */ }
    }
    if (job && TERMINAL.has(job.status)) {
      this.listeners.delete(id);
    }
  }

  publicJob(job) {
    return {
      id: job.id,
      status: job.status,
      mode: job.mode,
      recipe: job.recipe || null,
      engineApi: job.engineApi,
      preview: job.preview,
      progress: job.progress,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      elapsedMs: job.completedAt ? job.completedAt - (job.startedAt || job.createdAt) : null,
      error: job.error,
      take: job.take,
    };
  }

  async #run(job, overrides) {
    job.startedAt = Date.now();
    job.status = 'generating';
    this.emit(job.id, 'status', this.publicJob(job));

    const engine = this.engineFor(overrides);
    let probe = null;
    try {
      probe = await engine.probe({ force: true });
    } catch (err) {
      if (job.spec.allowPreview === false) {
        this.#fail(job, new EngineError(
          `sd-server is not reachable at ${engine.baseUrl}. Start it with "npm run engine" (or set SD_SERVER_URL).`,
          { code: 'unreachable' }
        ));
        return;
      }
      await this.#runPreview(job);
      return;
    }

    if (job._cancelRequested) {
      job.status = 'cancelled';
      job.completedAt = Date.now();
      this.emit(job.id, 'status', this.publicJob(job));
      return;
    }

    try {
      if (probe.native) {
        job.engineApi = 'sdcpp';
        await this.#runNative(job, engine, probe);
      } else {
        job.engineApi = 'sdapi';
        await this.#runSdapi(job, engine);
      }
    } catch (err) {
      this.#fail(job, err);
    }
  }

  async #runNative(job, engine, probe) {
    const submission = await engine.submit(job.spec);
    job._nativeJobId = submission.id;
    if (job._cancelRequested) {
      try { await engine.cancelJob(submission.id); } catch { /* ignore */ }
      job.status = 'cancelled';
      job.completedAt = Date.now();
      this.emit(job.id, 'status', this.publicJob(job));
      return;
    }
    this.emit(job.id, 'status', this.publicJob(job));

    while (true) {
      if (job._cancelRequested) {
        job.status = 'cancelled';
        job.completedAt = Date.now();
        this.emit(job.id, 'status', this.publicJob(job));
        return;
      }
      const state = await engine.pollJob(submission.id);
      const p = state.progress || {};
      const ratio = (p.completed != null && p.total)
        ? Math.min(1, p.completed / p.total)
        : (job.progress?.progress || 0);
      job.progress = {
        stage: p.stage || state.status,
        detail: p.detail || '',
        progress: state.status === 'completed' ? 1 : ratio,
        step: p.completed ?? null,
        totalSteps: p.total ?? null,
        unit: p.unit || null,
        preview: state.preview?.b64_json || null,
        queuePosition: state.queue_position ?? 0,
      };
      this.emit(job.id, 'progress', this.publicJob(job));

      if (TERMINAL.has(state.status)) {
        if (state.status === 'completed') {
          const media = SdEngine.decodeMedia(state.result, 'sdcpp');
          if (!media.length) throw new EngineError('Engine completed without returning media', { code: 'empty_result' });
          job.take = this.store.save({
            jobId: job.id,
            engine: 'sdcpp',
            preview: false,
            spec: job.spec,
            media,
            elapsedMs: state.completed && state.started ? state.completed - state.started : 0,
          });
          job.status = 'completed';
        } else if (state.status === 'cancelled') {
          job.status = 'cancelled';
        } else {
          throw new EngineError(state.error?.message || 'Generation failed in sd-server', {
            code: state.error?.code || 'generation_failed',
          });
        }
        job.completedAt = Date.now();
        this.emit(job.id, job.status === 'completed' ? 'result' : 'status', this.publicJob(job));
        return;
      }
      await sleep(POLL_INTERVAL_MS);
    }
  }

  async #runSdapi(job, engine) {
    const result = await engine.generateSdapi(job.spec, {
      idTask: job.id,
      onProgress: p => {
        job.progress = {
          stage: p.stage,
          progress: Number(p.progress || 0),
          step: p.step ?? null,
          totalSteps: p.totalSteps ?? null,
          preview: p.preview ? `data:image/jpeg;base64,${p.preview}` : null,
          queuePosition: 0,
        };
        this.emit(job.id, 'progress', this.publicJob(job));
      },
    });
    const media = SdEngine.decodeMedia(result, 'sdapi');
    if (!media.length) throw new EngineError('Engine completed without returning images', { code: 'empty_result' });
    job.take = this.store.save({ jobId: job.id, engine: 'sdapi', preview: false, spec: job.spec, media });
    job.status = 'completed';
    job.completedAt = Date.now();
    job.progress.progress = 1;
    this.emit(job.id, 'result', this.publicJob(job));
  }

  /** Offline studio preview: deterministic concept frames, clearly labelled. */
  async #runPreview(job) {
    job.engineApi = 'preview';
    job.preview = true;
    this.emit(job.id, 'status', this.publicJob(job));

    const stages = [
      { stage: 'preparing', progress: 0.08 },
      { stage: 'conditioning', progress: 0.18 },
      { stage: 'sampling', progress: 0.34 },
      { stage: 'sampling', progress: 0.55 },
      { stage: 'sampling', progress: 0.76 },
      { stage: 'vae_decode', progress: 0.9 },
      { stage: 'encoding', progress: 0.97 },
    ];
    for (const s of stages) {
      if (job._cancelRequested) {
        job.status = 'cancelled';
        job.completedAt = Date.now();
        this.emit(job.id, 'status', this.publicJob(job));
        return;
      }
      job.progress = { ...job.progress, stage: s.stage, progress: s.progress, queuePosition: 0 };
      this.emit(job.id, 'progress', this.publicJob(job));
      await sleep(240);
    }

    const count = job.mode === 'video' ? 1 : Math.max(1, Math.min(4, Number(job.spec.batchCount) || 1));
    const media = [];
    for (let i = 0; i < count; i++) {
      const frame = renderConceptFrame(job.spec, { index: i });
      media.push(frame);
      job.progress = {
        ...job.progress,
        stage: 'encoding',
        progress: 0.97 + (i + 1) / count * 0.03,
        preview: `data:${frame.mimeType};base64,${frame.buffer.toString('base64')}`,
      };
      this.emit(job.id, 'progress', this.publicJob(job));
    }

    job.take = this.store.save({
      jobId: job.id,
      engine: 'preview',
      preview: true,
      spec: job.spec,
      media,
      elapsedMs: Date.now() - (job.startedAt || job.createdAt),
    });
    job.status = 'completed';
    job.completedAt = Date.now();
    this.emit(job.id, 'result', this.publicJob(job));
  }

  #fail(job, err) {
    job.status = 'failed';
    job.completedAt = Date.now();
    job.error = {
      code: err.code || 'generation_failed',
      message: err.message || 'Generation failed',
    };
    this.emit(job.id, 'status', this.publicJob(job));
  }
}
