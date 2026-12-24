/**
 * Ventana analítica de investigación autónoma (GitHub + ecosistema abierto).
 * Consulta repositorios recientes, evalúa huella de memoria y compatibilidad
 * con los perfiles $0, persiste el resultado en disco y reporta cambios y
 * métricas antes de cualquier integración.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { RESEARCH_SEEDS, DEPLOYMENT_PROFILES, estimateFootprint } from './profiles.js';

const execFileAsync = promisify(execFile);

export class ResearchWindow {
  constructor({ fetchImpl = fetch, seeds = RESEARCH_SEEDS, cacheMs = 3600000,
    cacheFile = null, curlEnabled = true } = {}) {
    this.fetch = fetchImpl;
    this.seeds = seeds;
    this.cacheMs = cacheMs;
    this.cacheFile = cacheFile;
    this.curlEnabled = curlEnabled;
    this.lastScan = null;
    this.discovered = [];
    if (cacheFile) this.#loadCache();
  }

  #loadCache() {
    try {
      if (!fs.existsSync(this.cacheFile)) return;
      const data = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      if (data?.value) this.lastScan = { at: data.at || Date.now(), value: data.value };
    } catch { /* corrupt cache -> ignore */ }
  }

  #saveCache() {
    if (!this.cacheFile || !this.lastScan) return;
    fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
    const tmp = `${this.cacheFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: this.lastScan.at, value: this.lastScan.value }, null, 2), 'utf8');
    fs.renameSync(tmp, this.cacheFile);
  }

  /** Transporte dual: fetch directo o curl del sistema (para CAs de proxy). */
  async #httpJson(url, headers = {}) {
    try {
      const res = await this.fetch(url, {
        headers: { Accept: 'application/vnd.github+json', ...headers },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return await res.json();
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (!this.curlEnabled) throw err;
      const args = ['-fsSL', '--max-time', '8'];
      for (const [k, v] of Object.entries({ Accept: 'application/vnd.github+json', ...headers })) {
        args.push('-H', `${k}: ${v}`);
      }
      args.push(url);
      const { stdout } = await execFileAsync('curl', args, { timeout: 10000 });
      return JSON.parse(stdout);
    }
  }

  /** Evaluación de huella y compatibilidad de un repositorio/módulo candidato. */
  evaluate(repo) {
    const name = String(repo.full_name || repo.name || '').toLowerCase();
    const desc = String(repo.description || '').toLowerCase();
    const hay = `${name} ${desc}`;
    const flags = [];
    let estimatedVramSavedMb = 0;
    let speedupPct = 0;
    let steps = null;
    let memoryTag = 'neutral';

    if (/lightvae|light_vae/.test(hay)) { estimatedVramSavedMb += 340; memoryTag = 'vae_ligero'; flags.push('LightVAE Lite'); }
    if (/fitq|compact/.test(hay)) { estimatedVramSavedMb += 2200; memoryTag = 'cuantizacion_compacta'; flags.push('FITQ'); }
    if (/q2_k|q3_k|q4_k/.test(hay)) { estimatedVramSavedMb += 1500; memoryTag = 'gguf_cuantizado'; flags.push('GGUF Q4'); }
    if (/lowvram|8gb|optimization|disable-pinned|multigpu/.test(hay)) { estimatedVramSavedMb += 900; flags.push('lowvram'); }
    if (/colab|notebook/.test(hay)) { flags.push('Colab listo'); }
    if (/turbo|distill|4-step|8-step/.test(hay)) { speedupPct += 150; steps = 8; flags.push('Turbo 4/8 pasos'); }
    if (/sageattention/.test(hay)) { speedupPct += 35; flags.push('SageAttention 2'); }
    if (/spectrum|recycl/.test(hay)) { speedupPct += 27; flags.push('Spectrum'); }

    const compatibleProfiles = DEPLOYMENT_PROFILES
      .filter(p => {
        if (/multigpu|t4/.test(hay)) return p.id === 'kaggle_t4' || p.id === 'local_high_vram';
        if (/8gb|4gb|lowvram|fitq|te=cpu/.test(hay)) return p.id === 'local_low_vram' || p.id === 'kaggle_t4';
        return true;
      })
      .map(p => p.id);

    const base = estimateFootprint('kaggle_t4', 'unsloth/MiniMax-H3-GGUF:Q4_K_M', { pasos: steps || 8 });
    const projectedVramPeakMb = Math.max(0, base.vramPeakMb - estimatedVramSavedMb);
    return {
      repo: repo.full_name || repo.name,
      url: repo.html_url || `https://github.com/${repo.full_name || repo.name}`,
      updatedAt: repo.pushed_at || repo.updated_at || null,
      stars: repo.stargazers_count || 0,
      memoryTag,
      flags,
      compatibleProfiles,
      estimatedVramSavedMb,
      estimatedSpeedupPct: speedupPct,
      projectedVramPeakMb,
      integrar: estimatedVramSavedMb >= 300 || speedupPct >= 25,
    };
  }

  async scan({ force = false, query = 'minimax-h3 in:name,description' } = {}) {
    if (!force && this.lastScan && Date.now() - this.lastScan.at < this.cacheMs) {
      return { ...this.lastScan.value, cached: true };
    }
    const previous = new Set(this.lastScan?.value?.herramientas_descubiertas || []);
    let raw = [];
    let online = false;
    let error = null;
    try {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=updated&per_page=10`;
      const data = await this.#httpJson(url);
      raw = data.items || [];
      online = true;
    } catch (err) {
      error = err.message;
    }

    // Semillas verificadas + descubrimientos en línea (sin duplicados).
    const seeded = this.seeds.map(name => ({ full_name: name, html_url: `https://github.com/${name}`,
      description: 'semilla del catálogo $0 de HOLYai0wood' }));
    const onlineRepos = online && raw.length
      ? raw.map(r => ({ full_name: r.full_name, html_url: r.html_url, description: r.description,
        pushed_at: r.pushed_at, stargazers_count: r.stargazers_count }))
      : [];
    const byName = new Map();
    for (const r of [...seeded, ...onlineRepos]) byName.set(r.full_name.toLowerCase(), r);
    const candidates = [...byName.values()];

    this.discovered = candidates.map(r => this.evaluate(r));
    const integrables = this.discovered.filter(d => d.integrar);
    const actual = new Set(this.discovered.map(d => d.repo));
    const changes = {
      nuevos: this.discovered.filter(d => !previous.has(d.repo)).map(d => d.repo),
      eliminados: [...previous].filter(r => !actual.has(r)),
    };
    const value = {
      online,
      error,
      cached: false,
      estado: integrables.length && changes.nuevos.length ? 'actualizando_repos' : 'optimo',
      checkedAt: Date.now(),
      count: this.discovered.length,
      integrables: integrables.length,
      changes,
      herramientas_descubiertas: this.discovered.map(d => d.repo),
      recommended: integrables.slice(0, 5),
      items: this.discovered.slice(0, 12),
      metrics: {
        estimatedVramSavedMb: integrables.reduce((s, d) => s + d.estimatedVramSavedMb, 0),
        estimatedSpeedupPct: integrables.reduce((s, d) => s + d.estimatedSpeedupPct, 0),
        presupuesto_usado_usd: 0.0,
      },
    };
    this.lastScan = { at: Date.now(), value };
    this.#saveCache();
    return value;
  }

  status() {
    return this.lastScan?.value || {
      online: false, cached: false, estado: 'optimo', count: 0, integrables: 0,
      cambios: { nuevos: [], eliminados: [] }, herramientas_descubiertas: [], recommended: [], items: [],
      metrics: { estimatedVramSavedMb: 0, estimatedSpeedupPct: 0, presupuesto_usado_usd: 0.0 },
    };
  }
}
