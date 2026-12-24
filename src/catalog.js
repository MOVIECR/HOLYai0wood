import fs from 'node:fs';
import path from 'node:path';

const MODEL_EXTENSIONS = new Set([
  '.safetensors', '.gguf', '.ckpt', '.bin', '.pt', '.pth', '.onnx', '.yaml', '.json',
]);

const CATEGORIES = [
  'checkpoints',
  'diffusion_models',
  'unet',
  'text_encoders',
  'tokenizers',
  'vae',
  'loras',
  'controlnet',
  'upscalers',
  'embeddings',
  'clip_vision',
  'style_models',
];

/** Scan a ComfyUI-style models directory for local weights. */
export function scanModelDir(modelDir) {
  const result = {};
  if (!modelDir || !fs.existsSync(modelDir)) return result;
  for (const category of CATEGORIES) {
    const dir = path.join(modelDir, category);
    if (!fs.existsSync(dir)) continue;
    try {
      const files = fs.readdirSync(dir, { withFileTypes: true })
        .filter(e => e.isFile() && MODEL_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
        .map(e => e.name)
        .sort();
      if (files.length) result[category] = files;
    } catch { /* unreadable directory, skip */ }
  }
  return result;
}

/** Deterministic hash → 32-bit unsigned integer. */
function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTES = [
  { name: 'golden hour', top: '#201528', mid: '#a34f3c', bottom: '#f0b56c', glow: '#ffd99a', ridge: '#1b1422', accent: '#ffcf87' },
  { name: 'neo-noir', top: '#080c18', mid: '#18314a', bottom: '#2d5d6e', glow: '#7fd8d0', ridge: '#060a12', accent: '#5ce1e6' },
  { name: 'cyber neon', top: '#140722', mid: '#4b1455', bottom: '#a3246b', glow: '#ff70b8', ridge: '#0c0616', accent: '#ff77c8' },
  { name: 'emerald dusk', top: '#0b1b18', mid: '#1d4a3d', bottom: '#6ea37a', glow: '#c8e6a0', ridge: '#081310', accent: '#b6e39c' },
  { name: 'deep space', top: '#050711', mid: '#1b2249', bottom: '#51437d', glow: '#a8b6ff', ridge: '#04050d', accent: '#9fb4ff' },
  { name: 'crimson stage', top: '#16080d', mid: '#5c1524', bottom: '#c05242', glow: '#ffb08a', ridge: '#10060a', accent: '#ff9e7d' },
];

function pickPalette(prompt, rand) {
  const p = String(prompt || '').toLowerCase();
  if (/noir|rain|detective|night|city|film/.test(p)) return PALETTES[1];
  if (/neon|cyber|synth|retro|future/.test(p)) return PALETTES[2];
  if (/forest|jungle|mountain|nature|green|valley/.test(p)) return PALETTES[3];
  if (/space|star|galaxy|planet|cosmic|moon/.test(p)) return PALETTES[4];
  if (/sunset|golden|desert|warm|dusk|amber/.test(p)) return PALETTES[0];
  if (/drama|red|crimson|stage|theater/.test(p)) return PALETTES[5];
  return PALETTES[Math.floor(rand() * PALETTES.length)];
}

function esc(str) {
  return String(str).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[c]);
}

function ridgePath(w, h, baseline, amp, rand, steps = 14) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const x = (w * i) / steps;
    const wave = Math.sin(i * 0.9 + rand() * 2) * amp;
    const y = baseline + wave + (rand() - 0.5) * amp * 0.8;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return `M0,${h} L${pts.join(' L')} L${w},${h} Z`;
}

/**
 * Render a deterministic, cinematic "concept frame" SVG used only when no
 * diffusion engine is reachable. Clearly labelled as preview art, never passed
 * off as model output.
 */
export function renderConceptFrame(spec, { index = 0 } = {}) {
  const seed = Number.isFinite(Number(spec.seed)) && Number(spec.seed) >= 0
    ? Number(spec.seed)
    : hash32(`${spec.prompt || ''}:${index}`);
  const rand = mulberry32(seed + index * 7919);
  const palette = pickPalette(spec.prompt, rand);
  const width = Math.max(320, Math.min(2048, Number(spec.width) || 1024));
  const height = Math.max(240, Math.min(2048, Number(spec.height) || 576));
  const id = `c${(seed ^ (index * 2654435761)) >>> 0}`;

  const glowX = width * (0.25 + rand() * 0.5);
  const glowY = height * (0.22 + rand() * 0.28);
  const glowR = Math.min(width, height) * (0.28 + rand() * 0.22);
  const horizon = height * (0.52 + rand() * 0.14);

  const ridges = [0, 1, 2].map(layer => {
    const baseline = horizon + layer * height * 0.09;
    const amp = height * (0.075 - layer * 0.018);
    const opacity = (0.35 + layer * 0.22).toFixed(2);
    return `<path d="${ridgePath(width, height, baseline, amp, rand)}" fill="${palette.ridge}" opacity="${opacity}"/>`;
  }).join('\n    ');

  const stars = Array.from({ length: 36 }, () => {
    const x = (rand() * width).toFixed(1);
    const y = (rand() * horizon * 0.9).toFixed(1);
    const r = (0.5 + rand() * 1.6).toFixed(1);
    const o = (0.15 + rand() * 0.55).toFixed(2);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" opacity="${o}"/>`;
  }).join('');

  const streaks = Array.from({ length: 5 }, () => {
    const x = (rand() * width).toFixed(1);
    const y = (height * (0.12 + rand() * 0.5)).toFixed(1);
    const len = (width * (0.12 + rand() * 0.32)).toFixed(1);
    const o = (0.06 + rand() * 0.12).toFixed(2);
    return `<line x1="${x}" y1="${y}" x2="${(Number(x) + Number(len)).toFixed(1)}" y2="${y}" stroke="${palette.accent}" stroke-width="${(0.6 + rand() * 1.4).toFixed(1)}" opacity="${o}"/>`;
  }).join('');

  const caption = esc((spec.prompt || 'Untitled scene').trim().slice(0, 88));
  const kindLabel = spec.mode === 'video' ? 'MOTION' : (spec.mode === 'edit' ? 'EDIT' : 'STILL');
  const recipeTag = spec.recipe ? `  ·  ${String(spec.recipe).toUpperCase()}` : '';
  const meta = `SEED ${seed}  ·  ${width}×${height}  ·  ${kindLabel}${recipeTag}  ·  ${palette.name.toUpperCase()}`;
  const bar = Math.round(height * 0.055);
  const fontSize = Math.max(16, Math.round(width / 46));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${palette.top}"/>
      <stop offset="55%" stop-color="${palette.mid}"/>
      <stop offset="100%" stop-color="${palette.bottom}"/>
    </linearGradient>
    <radialGradient id="${id}-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${palette.glow}" stop-opacity="0.85"/>
      <stop offset="45%" stop-color="${palette.glow}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${palette.glow}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-vignette" cx="50%" cy="50%" r="72%">
      <stop offset="50%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.62"/>
    </radialGradient>
    <filter id="${id}-grain">
      <feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="3" seed="${seed % 9973}"/>
      <feColorMatrix type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.11"/></feComponentTransfer>
    </filter>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#${id}-sky)"/>
  ${stars}
  <circle cx="${glowX.toFixed(1)}" cy="${glowY.toFixed(1)}" r="${glowR.toFixed(1)}" fill="url(#${id}-glow)"/>
  ${streaks}
  ${ridges}
  <rect width="${width}" height="${height}" fill="url(#${id}-vignette)"/>
  <rect width="${width}" height="${height}" filter="url(#${id}-grain)" opacity="0.55"/>
  <rect width="${width}" height="${bar}" y="0" fill="#05060a"/>
  <rect width="${width}" height="${bar}" y="${height - bar}" fill="#05060a"/>
  <text x="${width * 0.045}" y="${(height - bar * 0.36).toFixed(1)}" fill="#f5efe2" font-family="Georgia, 'Times New Roman', serif" font-size="${fontSize}" letter-spacing="0.5">${caption}</text>
  <text x="${width * 0.045}" y="${(bar * 0.68).toFixed(1)}" fill="${palette.accent}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${Math.max(10, fontSize * 0.52)}" letter-spacing="2">HOLYai0wood · CONCEPT PREVIEW</text>
  <text x="${width * 0.955}" y="${(bar * 0.68).toFixed(1)}" text-anchor="end" fill="#b8bcc8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${Math.max(9, fontSize * 0.46)}" letter-spacing="1">${esc(meta)}</text>
</svg>`;
  return { buffer: Buffer.from(svg, 'utf8'), mimeType: 'image/svg+xml', ext: 'svg' };
}
