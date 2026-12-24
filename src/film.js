import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Capa de producción cinematográfica: conecta el Cerebro cognitivo con el
 * motor de generación (sd-server o concept preview) y exporta un manifiesto
 * de planos listo para ensamblar con ffmpeg.
 */
export class FilmStudio {
  constructor({ dataDir, brain, jobs }) {
    this.dataDir = dataDir;
    this.filmsDir = path.join(dataDir, 'films');
    this.indexFile = path.join(dataDir, 'films.json');
    this.brain = brain;
    this.jobs = jobs;
    fs.mkdirSync(this.filmsDir, { recursive: true });
    this.films = this.#load();
    this.rendering = new Set();
  }

  #load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }

  #persist() {
    const tmp = `${this.indexFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.films, null, 2), 'utf8');
    fs.renameSync(tmp, this.indexFile);
  }

  #saveFilm(film) {
    const i = this.films.findIndex(f => f.id === film.id);
    if (i < 0) this.films.unshift(film);
    else this.films[i] = film;
    this.#persist();
  }

  listFilms() {
    return this.films.map(f => this.publicFilm(f));
  }

  getFilm(id) {
    const film = this.films.find(f => f.id === id);
    return film ? this.publicFilm(film) : null;
  }

  publicFilm(film) {
    return { ...film, rendering: this.rendering.has(film.id) };
  }

  async createFilm(brief = {}) {
    if (!brief.title && !brief.synopsis && !Array.isArray(brief.shots)) {
      throw new Error('Se requiere title/synopsis o una lista de shots');
    }
    const id = `film_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const film = {
      id,
      title: String(brief.title || 'Sin título').slice(0, 120),
      language: brief.language || 'es',
      synopsis: String(brief.synopsis || '').slice(0, 2000),
      createdAt: new Date().toISOString(),
      status: 'planned',
      shots: [],
      manifest: null,
    };
    if (brief.maxShots) {
      this.brain.budget.maxShots = Math.max(1, Math.min(24, Number(brief.maxShots) || 8));
    }
    const plan = await this.brain.planFilm({ ...brief, id });
    film.shots = plan.shots;
    film.allocation = plan.allocation;
    film.driftDetected = plan.drifted;
    film.status = 'planned';
    this.#saveFilm(film);
    return this.publicFilm(film);
  }

  async replan(id) {
    const film = this.films.find(f => f.id === id);
    if (!film) return null;
    const plan = await this.brain.planFilm({ id: film.id, title: film.title, language: film.language,
      synopsis: film.synopsis, shots: film.shots.map(s => ({ ...s, prompt: s.promptTemplate || s.prompt })) });
    film.shots = plan.shots;
    film.allocation = plan.allocation;
    film.driftDetected = plan.drifted;
    this.#saveFilm(film);
    return this.publicFilm(film);
  }

  render(id) {
    const film = this.films.find(f => f.id === id);
    if (!film) return null;
    if (this.rendering.has(id)) return this.publicFilm(film);
    this.rendering.add(id);
    film.status = 'rendering';
    this.#saveFilm(film);
    void this.#renderLoop(film).finally(() => {
      this.rendering.delete(id);
      this.#saveFilm(film);
    });
    return this.publicFilm(film);
  }

  async #renderLoop(film) {
    const queue = film.shots.filter(s => s.queued !== false);
    let rendered = 0;
    for (const shot of queue) {
      if (!this.brain.isSafeToRender(shot)) {
        shot.status = 'burned';
        this.brain.consumeEvent({ type: 'drift_alert', message: `Markov guard burned ${shot.id}`, shotId: shot.id });
        continue;
      }
      const job = this.jobs.create({
        recipe: shot.recipe,
        mode: shot.mode,
        prompt: shot.promptTemplate || shot.prompt,
        seed: shot.seed ?? -1,
        steps: shot.steps,
        cfg: shot.cfg,
        allowPreview: true,
      });
      shot.jobId = job.id;
      shot.status = 'generating';
      this.#saveFilm(film);

      const final = await new Promise(resolve => {
        const timer = setTimeout(() => { unsub(); resolve(null); }, 20 * 60 * 1000);
        const unsub = this.jobs.subscribe(job.id, ({ data }) => {
          if (['completed', 'failed', 'cancelled'].includes(data.status)) {
            clearTimeout(timer);
            unsub();
            resolve(data);
          }
        });
      });

      shot.touches = (shot.touches || 0) + 1;
      shot.hoursSinceLast = 0;
      if (final?.status === 'completed' && final.take) {
        shot.status = 'completed';
        shot.takeId = final.take.id;
        shot.preview = Boolean(final.take.preview);
        shot.files = final.take.files;
        rendered++;
        this.brain.consumeEvent({ type: 'shot_approved', message: `${shot.id} rendered`, shotId: shot.id });
      } else {
        shot.status = 'failed';
        shot.error = final?.error || { message: 'Render timed out' };
        this.brain.consumeEvent({ type: 'shot_rejected', message: `${shot.id} failed`, shotId: shot.id });
      }
      this.#saveFilm(film);
    }
    film.status = rendered === queue.length ? 'completed' : 'partial';
    film.manifest = this.#writeManifest(film);
    this.#saveFilm(film);
  }

  #writeManifest(film) {
    const dir = path.join(this.filmsDir, film.id);
    fs.mkdirSync(dir, { recursive: true });
    const manifest = {
      title: film.title,
      language: film.language,
      createdAt: film.createdAt,
      brain: this.brain.status(),
      shots: film.shots.map(s => ({
        id: s.id, prompt: s.promptTemplate || s.prompt, recipe: s.recipe,
        mode: s.mode, status: s.status, takeId: s.takeId, preview: s.preview,
        files: s.files || [], conflicts: s.conflicts || [],
      })),
    };
    const manifestPath = path.join(dir, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const lines = ['#!/usr/bin/env bash', '# Ensamblado de planos con ffmpeg (generado por HOLYai0wood)',
      'set -euo pipefail', 'concat_list="$(dirname "$0")/concat.txt"', 'ffmpeg -y -f concat -safe 0 -i "$concat_list" -c copy output.mp4'];
    const concat = [];
    for (const shot of film.shots) {
      const file = shot.files?.[0];
      if (!file) continue;
      if (file.mimeType === 'image/svg+xml') {
        concat.push(`# ${shot.id}: concept preview SVG (requiere motor real para video/ffmpeg)`);
        continue;
      }
      const full = path.resolve(this.dataDir, 'gallery', file.filename);
      concat.push(`file '${full.replace(/'/g, "'\\''")}'  # ${shot.id} · ${shot.recipe}`);
    }
    fs.writeFileSync(path.join(dir, 'concat.txt'), concat.join('\n') + '\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'assemble.sh'), lines.join('\n') + '\n', { mode: 0o755 });
    return { manifestPath, assemblePath: path.join(dir, 'assemble.sh'), shots: manifest.shots.length };
  }

  feedback(filmId, shotId, reward) {
    const film = this.films.find(f => f.id === filmId);
    if (!film) return null;
    const shot = film.shots.find(s => s.id === shotId);
    const result = this.brain.feedback(shotId, reward, shot);
    this.brain.consumeEvent({
      type: Number(reward) >= 0.7 ? 'shot_approved' : 'shot_rejected',
      message: `feedback ${shotId}=${reward}`, shotId,
    });
    this.#saveFilm(film);
    return result;
  }

  tick(filmId = null) {
    const film = filmId ? this.films.find(f => f.id === filmId) : this.films[0];
    const report = this.brain.hourlyTick(film?.shots || []);
    if (film) this.#saveFilm(film);
    return report;
  }
}
