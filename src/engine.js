/**
 * Client for leejet/stable-diffusion.cpp's `sd-server`.
 *
 * Prefers the native async `sdcpp` API (/sdcpp/v1/...), and falls back to the
 * WebUI-compatible `sdapi` API (/sdapi/v1/...) when native endpoints are absent.
 * Endpoint contracts follow examples/server/api.md.
 */

const DEFAULT_SAMPLER = 'euler_a';
const DEFAULT_SCHEDULER = 'discrete';

export class EngineError extends Error {
  constructor(message, { status = 0, code = 'engine_error', body = null } = {}) {
    super(message);
    this.name = 'EngineError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

function asApiKeyHeaders(apiKey) {
  if (!apiKey) return {};
  return { Authorization: `Bearer ${apiKey}`, 'X-Api-Key': apiKey };
}

export class SdEngine {
  constructor({ baseUrl = 'http://127.0.0.1:8368', apiKey = '', timeoutMs = 120000, fetchImpl = fetch } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.timeoutMs = timeoutMs;
    this.fetch = fetchImpl;
    this._probeCache = null;
  }

  async request(apiPath, { method = 'GET', body, timeoutMs = this.timeoutMs, headers = {} } = {}) {
    const url = `${this.baseUrl}${apiPath}`;
    const init = {
      method,
      headers: {
        ...asApiKeyHeaders(this.apiKey),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (body !== undefined) init.body = JSON.stringify(body);

    let res;
    try {
      res = await this.fetch(url, init);
    } catch (err) {
      throw new EngineError(`Cannot reach sd-server at ${this.baseUrl}: ${err.message}`, {
        code: 'unreachable',
      });
    }

    const text = await res.text().catch(() => '');
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }

    if (!res.ok) {
      const message = typeof data === 'object' && data
        ? (data.error?.message || data.message || data.error || `HTTP ${res.status}`)
        : (text || `HTTP ${res.status}`);
      throw new EngineError(String(message), {
        status: res.status,
        code: typeof data === 'object' && data?.error?.code ? data.error.code : 'http_error',
        body: data,
      });
    }
    return data;
  }

  /** Quick health + capability discovery. Cached for `ttlMs` to keep polling cheap. */
  async probe({ force = false, ttlMs = 8000 } = {}) {
    if (!force && this._probeCache && Date.now() - this._probeCache.at < ttlMs) {
      return this._probeCache.value;
    }
    let capabilities = null;
    let native = false;
    try {
      capabilities = await this.request('/sdcpp/v1/capabilities', { timeoutMs: 5000 });
      native = true;
    } catch {
      // Older sd-server builds may only expose /sdapi/v1/*.
      try {
        await this.request('/sdapi/v1/options', { timeoutMs: 3000 });
        native = false;
      } catch (err) {
        this._probeCache = null;
        throw err;
      }
    }

    const discoveryPaths = [
      '/sdapi/v1/sd-models',
      '/sdapi/v1/loras',
      '/sdapi/v1/samplers',
      '/sdapi/v1/schedulers',
      '/sdapi/v1/upscalers',
    ];
    const discovery = {};
    const results = await Promise.allSettled(
      discoveryPaths.map(p => this.request(p, { timeoutMs: 4000 }).then(data => [p, data]))
    );
    for (const result of results) {
      if (result.status === 'fulfilled') {
        discovery[result.value[0].split('/').pop()] = result.value[1];
      }
    }

    const value = { reachable: true, native, capabilities, discovery };
    this._probeCache = { at: Date.now(), value };
    return value;
  }

  /** Build a native sdcpp img_gen / vid_gen request body from studio parameters. */
  buildNativeRequest(spec) {
    const isVideo = (spec.kind || (spec.mode === 'video' ? 'vid_gen' : 'img_gen')) === 'vid_gen';
    const width = clampInt(spec.width, 64, 4096, 1024);
    const height = clampInt(spec.height, 64, 4096, 1024);
    const steps = clampInt(spec.steps, 1, 150, 20);
    const cfg = clampNum(spec.cfg, 0, 50, 7);
    const seed = Number.isFinite(Number(spec.seed)) ? Math.trunc(Number(spec.seed)) : -1;
    const batchCount = isVideo ? undefined : clampInt(spec.batchCount, 1, 8, 1);

    const sampleParams = {
      scheduler: spec.scheduler || DEFAULT_SCHEDULER,
      sample_method: spec.sampler || DEFAULT_SAMPLER,
      sample_steps: steps,
      guidance: {
        txt_cfg: cfg,
        img_cfg: cfg,
      },
    };
    if (Number.isFinite(Number(spec.flowShift))) sampleParams.flow_shift = Number(spec.flowShift);
    if (Array.isArray(spec.customSigmas) && spec.customSigmas.length) {
      sampleParams.custom_sigmas = spec.customSigmas.map(Number);
    }

    const body = {
      prompt: String(spec.prompt || ''),
      negative_prompt: String(spec.negativePrompt || ''),
      width,
      height,
      seed,
      sample_params: sampleParams,
      preview: spec.livePreview === false ? 'none' : 'proj',
      preview_interval: 1,
      output_format: isVideo ? (spec.outputFormat || 'webm') : (spec.outputFormat || 'png'),
      output_compression: 100,
    };

    if (!isVideo) body.batch_count = batchCount;
    // For FL2VA / I2VA, init_image is the first frame (not an img2img strength pass).
    if (!isVideo && Number.isFinite(Number(spec.strength)) && spec.initImage && spec.mode !== 'edit') {
      body.strength = clampNum(spec.strength, 0, 1, 0.75);
    }
    if (spec.initImage) body.init_image = spec.initImage;
    if (isVideo) {
      body.video_frames = clampInt(spec.videoFrames, 1, 300, 56);
      body.fps = clampInt(spec.fps, 1, 60, 24);
      if (spec.endImage) body.end_image = spec.endImage;
    }
    if (Array.isArray(spec.refImages) && spec.refImages.length) {
      body.ref_images = spec.refImages.filter(Boolean);
    }
    if (Array.isArray(spec.lora) && spec.lora.length) {
      body.lora = spec.lora;
    }
    return body;
  }

  /** Submit an async native job. Returns { id, pollUrl, api: 'sdcpp' }. */
  async submit(spec) {
    const isVideo = (spec.kind || (spec.mode === 'video' ? 'vid_gen' : 'img_gen')) === 'vid_gen';
    const path = isVideo ? '/sdcpp/v1/vid_gen' : '/sdcpp/v1/img_gen';
    const body = this.buildNativeRequest(spec);
    const res = await this.request(path, { method: 'POST', body, timeoutMs: 30000 });
    if (!res?.id) throw new EngineError('sd-server did not return a job id', { code: 'bad_response' });
    return {
      id: res.id,
      pollUrl: res.poll_url || `/sdcpp/v1/jobs/${encodeURIComponent(res.id)}`,
      api: 'sdcpp',
      kind: res.kind || (spec.mode === 'video' ? 'vid_gen' : 'img_gen'),
    };
  }

  async pollJob(id) {
    return this.request(`/sdcpp/v1/jobs/${encodeURIComponent(id)}`, { timeoutMs: 15000 });
  }

  async cancelJob(id) {
    return this.request(`/sdcpp/v1/jobs/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      timeoutMs: 10000,
    });
  }

  /** Build a WebUI-compatible /sdapi/v1/txt2img or img2img request body. */
  buildSdapiRequest(spec) {
    const isImg2Img = Boolean(spec.initImage);
    const body = {
      prompt: String(spec.prompt || ''),
      negative_prompt: String(spec.negativePrompt || ''),
      width: clampInt(spec.width, 64, 4096, 1024),
      height: clampInt(spec.height, 64, 4096, 1024),
      steps: clampInt(spec.steps, 1, 150, 20),
      cfg_scale: clampNum(spec.cfg, 0, 50, 7),
      seed: Number.isFinite(Number(spec.seed)) ? Math.trunc(Number(spec.seed)) : -1,
      batch_size: clampInt(spec.batchCount, 1, 8, 1),
    };
    if (spec.sampler) body.sampler_name = spec.sampler;
    if (spec.scheduler) body.scheduler = spec.scheduler;
    if (Array.isArray(spec.refImages) && spec.refImages.length) {
      body.extra_images = spec.refImages.filter(Boolean);
    }
    if (isImg2Img) {
      body.init_images = [spec.initImage];
      body.denoising_strength = clampNum(spec.strength, 0, 1, 0.75);
    }
    if (Array.isArray(spec.lora) && spec.lora.length) body.lora = spec.lora;
    return { path: isImg2Img ? '/sdapi/v1/img2img' : '/sdapi/v1/txt2img', body };
  }

  /** Synchronous SDAPI fallback; polls /sdapi/v1/progress while waiting. */
  async generateSdapi(spec, { idTask = 'holyai0wood', onProgress = () => {} } = {}) {
    const { path, body } = this.buildSdapiRequest(spec);
    onProgress({ stage: 'queued', status: 'generating', progress: 0 });
    const timer = setInterval(async () => {
      try {
        const p = await this.request(`/sdapi/v1/progress?id_task=${encodeURIComponent(idTask)}`, {
          timeoutMs: 5000,
        });
        onProgress({
          stage: 'sampling',
          status: 'generating',
          progress: Number(p.progress || 0),
          step: p.state?.sampling_step,
          totalSteps: p.state?.sampling_steps,
          preview: p.current_image || null,
        });
      } catch { /* progress polling is best-effort */ }
    }, 700);

    try {
      const res = await this.request(path, {
        method: 'POST',
        body: { ...body, id_task: idTask },
        timeoutMs: this.timeoutMs,
      });
      return { images: Array.isArray(res?.images) ? res.images : [] };
    } finally {
      clearInterval(timer);
    }
  }

  /** Normalise base64/URI media returned by either API family into Buffers. */
  static decodeMedia(result, api = 'sdcpp') {
    const items = [];
    if (api === 'sdapi' && Array.isArray(result?.images)) {
      for (const img of result.images) {
        const { buffer, mimeType } = decodeDataUrlOrBase64(img, 'image/png');
        items.push({ buffer, mimeType, ext: extForMime(mimeType) });
      }
    } else {
      const images = result?.images || [];
      for (const img of images) {
        const raw = typeof img === 'string' ? img : (img?.b64_json || img?.data || '');
        if (!raw) continue;
        const { buffer, mimeType } = decodeDataUrlOrBase64(raw, 'image/png');
        items.push({ buffer, mimeType, ext: extForMime(mimeType) });
      }
      if (result?.b64_json) {
        const { buffer, mimeType } = decodeDataUrlOrBase64(
          result.b64_json,
          result.mime_type || 'video/webm'
        );
        items.push({ buffer, mimeType, ext: extForMime(mimeType) });
      }
    }
    return items;
  }
}

export function decodeDataUrlOrBase64(value, fallbackMime = 'image/png') {
  if (typeof value !== 'string' || !value) {
    return { buffer: Buffer.alloc(0), mimeType: fallbackMime };
  }
  const match = value.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  const mimeType = (match && match[1]) || fallbackMime;
  const payload = match ? match[3] : value;
  const buffer = Buffer.from(payload.replace(/\s/g, ''), 'base64');
  return { buffer, mimeType };
}

export function extForMime(mime) {
  const map = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'video/webm': 'webm',
    'video/mp4': 'mp4',
    'video/x-msvideo': 'avi',
    'image/avif': 'avif',
  };
  return map[String(mime).toLowerCase()] || 'bin';
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function clampInt(value, min, max, fallback) {
  return Math.round(clampNum(value, min, max, fallback));
}
