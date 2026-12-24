import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class TakeStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.mediaDir = path.join(dataDir, 'gallery');
    this.indexFile = path.join(dataDir, 'gallery.json');
    fs.mkdirSync(this.mediaDir, { recursive: true });
    this.takes = this.#load();
  }

  #load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  #persist() {
    const tmp = `${this.indexFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.takes, null, 2), 'utf8');
    fs.renameSync(tmp, this.indexFile);
  }

  save({ jobId, engine = 'sdcpp', preview = false, spec = {}, media = [], elapsedMs = 0 }) {
    const createdAt = new Date().toISOString();
    const takeId = `take_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const files = [];

    media.forEach((item, index) => {
      const filename = `${takeId}_${index}.${item.ext}`;
      fs.writeFileSync(path.join(this.mediaDir, filename), item.buffer);
      files.push({
        filename,
        url: `/api/media/${filename}`,
        mimeType: item.mimeType,
        size: item.buffer.length,
      });
    });

    const take = {
      id: takeId,
      jobId,
      createdAt,
      engine,
      preview,
      elapsedMs,
      recipe: spec.recipe || null,
      prompt: spec.prompt || '',
      negativePrompt: spec.negativePrompt || '',
      mode: spec.mode || 'image',
      params: {
        width: spec.width,
        height: spec.height,
        steps: spec.steps,
        cfg: spec.cfg,
        sampler: spec.sampler,
        scheduler: spec.scheduler,
        seed: spec.seed,
        batchCount: spec.batchCount,
        strength: spec.strength,
        videoFrames: spec.videoFrames,
        fps: spec.fps,
      },
      files,
    };
    this.takes.unshift(take);
    if (this.takes.length > 500) {
      const removed = this.takes.splice(500);
      for (const old of removed) this.#deleteFiles(old);
    }
    this.#persist();
    return take;
  }

  list({ limit = 100 } = {}) {
    return this.takes.slice(0, Math.max(1, Math.min(500, Number(limit) || 100)));
  }

  get(id) {
    return this.takes.find(t => t.id === id) || null;
  }

  delete(id) {
    const index = this.takes.findIndex(t => t.id === id);
    if (index < 0) return false;
    const [take] = this.takes.splice(index, 1);
    this.#deleteFiles(take);
    this.#persist();
    return true;
  }

  #deleteFiles(take) {
    for (const file of take.files || []) {
      const full = this.mediaPath(file.filename);
      if (full && fs.existsSync(full)) {
        try { fs.unlinkSync(full); } catch { /* ignore */ }
      }
    }
  }

  /** Resolve a gallery filename safely, never escaping the media directory. */
  mediaPath(filename) {
    if (typeof filename !== 'string' || !/^[A-Za-z0-9._-]+$/.test(filename)) return null;
    const full = path.resolve(this.mediaDir, filename);
    if (!full.startsWith(this.mediaDir + path.sep)) return null;
    return full;
  }
}
