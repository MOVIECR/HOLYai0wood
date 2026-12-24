/**
 * Ventana analítica de investigación autónoma (GitHub + ecosistema abierto).
 * Consulta repositorios recientes, evalúa huella de memoria y compatibilidad
 * con los perfiles $0, y reporta métricas antes de cualquier integración.
 */

import { RESEARCH_SEEDS, DEPLOYMENT_PROFILES } from './profiles.js';
import { estimateFootprint } from './profiles.js';

export class ResearchWindow {
  constructor({ fetchImpl = fetch, seeds = RESEARCH_SEEDS, cacheMs = 3600000 } = {}) {
    this.fetch = fetchImpl;
    this.seeds = seeds;
    this.cacheMs = cacheMs;
    this.lastScan = null;
    this.discovered = [];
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
    if (/lowvram|8gb|optimization|disable-pinned/.test(hay)) { estimatedVramSavedMb += 900; flags.push('lowvram'); }
    if (/turbo|distill|4-step|8-step/.test(hay)) { speedupPct += 150; steps = 8; flags.push('Turbo 4/8 pasos'); }
    if (/sageattention/.test(hay)) { speedupPct += 35; flags.push('SageAttention 2'); }
    if (/spectrum|recycl/.test(hay)) { speedupPct += 27; flags.push('Spectrum'); }
    if (/multigpu/.test(hay)) { flags.push('MultiGPU T4×2'); }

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

  async scan({ force = false, query = 'minimax-h3 low vram OR ltx-2 OR comfyui turbo' } = {}) {
    if (!force && this.lastScan && Date.now() - this.lastScan.at < this.cacheMs) {
      return this.lastScan.value;
    }
    let raw = [];
    let online = false;
    let error = null;
    try {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(query)}&sort=updated&per_page=10`;
      const res = await this.fetch(url, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        raw = data.items || [];
        online = true;
      } else {
        error = `GitHub HTTP ${res.status}`;
      }
    } catch (err) {
      error = err.message;
    }

    // Si no hay red o hay rate-limit, se audita el catálogo semilla local.
    const candidates = online && raw.length
      ? raw.map(r => ({ full_name: r.full_name, html_url: r.html_url, description: r.description,
        pushed_at: r.pushed_at, stargazers_count: r.stargazers_count }))
      : this.seeds.map(name => ({ full_name: name, html_url: `https://github.com/${name}`,
        description: 'semilla del catálogo $0 de HOLYai0wood' }));

    this.discovered = candidates.map(r => this.evaluate(r));
    const integrables = this.discovered.filter(d => d.integrar);
    const value = {
      online,
      error,
      estado: 'optimo',
      checkedAt: Date.now(),
      count: this.discovered.length,
      integrables: integrables.length,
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
    return value;
  }

  status() {
    return this.lastScan?.value || {
      online: false, estado: 'optimo', count: 0, integrables: 0,
      herramientas_descubiertas: [], recommended: [], items: [],
      metrics: { estimatedVramSavedMb: 0, estimatedSpeedupPct: 0, presupuesto_usado_usd: 0.0 },
    };
  }
}
