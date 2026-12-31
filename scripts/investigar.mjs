#!/usr/bin/env node
// Investigación por iteración (el bucle nunca para):
// busca técnicas/hallazgos nuevos en GitHub y Hugging Face sobre MiniMax H3,
// FL2VA y stable-diffusion.cpp, y guarda el resumen en
// data/produccion/investigacion.json para el Director/Gemini/panel.
// Pensado para correr en GitHub Actions (red abierta). Nunca rompe el bot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GH = 'https://api.github.com';
const headers = {
  'Accept': 'application/vnd.github+json',
  'User-Agent': 'HOLYai0wood-Director/1.0',
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
};

async function j(url, timeoutMs = 30000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers, signal: ctrl.signal });
    if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 80)}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function main() {
  const out = { generado: new Date().toISOString(), ok: true, github: [], huggingface: [], releases: [] };
  try {
    for (const q of ['MiniMax H3 FL2VA', 'stable-diffusion.cpp minimax h3', 'img_cfg flow shift video diffusion']) {
      const d = await j(`${GH}/search/repositories?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=3`);
      for (const it of (d.items || [])) {
        out.github.push({ tipo: 'repo', titulo: it.full_name, url: it.html_url, actualizado: it.updated_at, nota: (it.description || '').slice(0, 160) });
      }
    }
    const iss = await j(`${GH}/search/issues?q=${encodeURIComponent('MiniMax H3 repo:leejet/stable-diffusion.cpp')}&sort=created&order=desc&per_page=5`);
    for (const it of (iss.items || [])) {
      out.github.push({ tipo: 'issue', titulo: it.title, url: it.html_url, actualizado: it.updated_at });
    }
  } catch (e) {
    out.ok = false;
    out.error_github = String(e?.message || e).slice(0, 200);
  }
  try {
    const d = await j('https://huggingface.co/api/models?search=MiniMax-H3&sort=lastModified&direction=-1&limit=8');
    for (const m of (Array.isArray(d) ? d : [])) {
      out.huggingface.push({ id: m.id, actualizado: m.lastModified || null, descargas: m.downloads ?? null });
    }
  } catch (e) {
    out.ok = false;
    out.error_hf = String(e?.message || e).slice(0, 200);
  }
  try {
    const rel = await j(`${GH}/repos/leejet/stable-diffusion.cpp/releases?per_page=2`);
    for (const r of (Array.isArray(rel) ? rel : [])) {
      out.releases.push({ tag: r.tag_name, url: r.html_url, fecha: r.published_at });
    }
  } catch { /* no crítico */ }

  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'investigacion.json'),
    JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify({
    ok: out.ok,
    github_hits: out.github.length,
    hf_modelos: out.huggingface.length,
    releases_sd_cpp: out.releases.map((r) => r.tag),
    error_github: out.error_github || null,
    error_hf: out.error_hf || null,
  }));
}

main().catch((e) => {
  console.log(JSON.stringify({ ok: false, motivo: String(e?.message || e).slice(0, 160) }));
  process.exit(0);
});
