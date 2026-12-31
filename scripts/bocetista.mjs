#!/usr/bin/env node
// Bocetista: convierte el guion del día en storyboard visual (SVG generado
// por código: encuadres, tercios, horizonte por tipo de plano, siluetas por
// escala, paleta de luz, notas de cámara) + prompts de imagen listos para
// generar frames reales en Modal/fal/cuando haya motor. Arte automático
// 24/7: cada tick produce bocetos nuevos desde el guion vigente.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return fallback; }
};
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function paleta(luz = '') {
  if (/3200K|tungsteno|cálida/i.test(luz)) return ['#3a2412', '#b06a2c', '#f2c078'];
  if (/niebla|frío|amanecer frío/i.test(luz)) return ['#2e3a42', '#8fa3b0', '#e8ece7'];
  if (/contraluz|dorado/i.test(luz)) return ['#2b2118', '#c98f3d', '#ffe3ae'];
  return ['#333333', '#777777', '#dddddd'];
}
function horizonte(enc = '') {
  if (/primer plano|extremo/i.test(enc)) return 0.42;
  if (/general/i.test(enc)) return 0.62;
  if (/medio/i.test(enc)) return 0.5;
  return 0.55;
}
function escala(enc = '') {
  if (/extremo/i.test(enc)) return 46;
  if (/primer/i.test(enc)) return 34;
  if (/general/i.test(enc)) return 11;
  return 21;
}

function panel(x, y, b, idx) {
  const W = 320, H = 180;
  const [oscuro, medio, claro] = paleta(b.dibujo || '');
  const hy = Math.round(H * horizonte(b.dibujo || ''));
  const r = escala(b.dibujo || '');
  const cx = x + W / 2, cy = y + hy;
  const lineas = [1, 2].map((i) =>
    `<line x1="${x + (W * i) / 3}" y1="${y}" x2="${x + (W * i) / 3}" y2="${y + H}" stroke="#ffffff" stroke-opacity=".35" stroke-dasharray="4 4"/><line x1="${x}" y1="${y + (H * i) / 3}" x2="${x + W}" y2="${y + (H * i) / 3}" stroke="#ffffff" stroke-opacity=".35" stroke-dasharray="4 4"/>`).join('');
  return `
  <g>
    <defs><linearGradient id="g${idx}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${medio}"/><stop offset="1" stop-color="${oscuro}"/>
    </linearGradient></defs>
    <rect x="${x}" y="${y}" width="${W}" height="${H}" fill="url(#g${idx})" stroke="#111" stroke-width="2"/>
    <rect x="${x}" y="${y + hy}" width="${W}" height="${H - hy}" fill="${oscuro}" opacity=".55"/>
    <line x1="${x}" y1="${y + hy}" x2="${x + W}" y2="${y + hy}" stroke="${claro}" stroke-width="1.5"/>
    ${lineas}
    <circle cx="${cx}" cy="${cy - r}" r="${r}" fill="#141414" opacity=".88"/>
    <path d="M ${cx - r * 1.7} ${y + H} Q ${cx} ${cy + r * 0.4} ${cx + r * 1.7} ${y + H} Z" fill="#141414" opacity=".88"/>
    <text x="${x + 8}" y="${y + 16}" font-family="monospace" font-size="12" fill="${claro}">PLANO ${b.plano} · ${esc(b.beat)}</text>
    <text x="${x + 8}" y="${y + H - 18}" font-family="monospace" font-size="10.5" fill="#ffffff">${esc((b.dibujo || '').slice(0, 58))}</text>
    <text x="${x + 8}" y="${y + H - 5}" font-family="monospace" font-size="10.5" fill="#ffffff" opacity=".8">${esc((b.camara || '').slice(0, 58))}</text>
  </g>`;
}

function main() {
  const ideas = leer('data/produccion/guiones_ideas.json', []);
  const idea = ideas[ideas.length - 1];
  if (!idea || !idea.bocetos?.length) {
    console.log(JSON.stringify({ ok: false, motivo: 'sin_guion' }));
    return;
  }
  const cols = 3, pw = 330, ph = 210;
  const filas = Math.ceil(idea.bocetos.length / cols);
  const W = cols * pw + 20, H = 60 + filas * ph + 30;
  const titulo = esc(idea.titulo_interno || 'Storyboard');
  const paneles = idea.bocetos.map((b, i) => panel(10 + (i % cols) * pw, 55 + Math.floor(i / cols) * ph, b, i)).join('\n');
  const [o, m, c] = paleta((idea.bocetos[0]?.dibujo || ''));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#191512"/>
  <text x="12" y="26" font-family="monospace" font-size="17" fill="#f2c078">${titulo}</text>
  <text x="12" y="44" font-family="monospace" font-size="11" fill="#cccccc">Storyboard esquemático · generado por el Bocetista (HOLYai0wood) · ${esc(idea.id)}</text>
  ${paneles}
  <g font-family="monospace" font-size="10" fill="#cccccc">
    <rect x="12" y="${H - 18}" width="26" height="10" fill="${o}"/><text x="44" y="${H - 9}">sombra</text>
    <rect x="110" y="${H - 18}" width="26" height="10" fill="${m}"/><text x="142" y="${H - 9}">luz ambiente</text>
    <rect x="230" y="${H - 18}" width="26" height="10" fill="${c}"/><text x="262" y="${H - 9}">brillo clave</text>
  </g>
</svg>`;
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'bocetos_hoy.svg'), svg + '\n');
  const prompts = idea.bocetos.map((b) => ({
    plano: b.plano, beat: b.beat,
    prompt_en: `Cinematic film still, ${b.dibujo}. Scene: ${(idea.beats[b.plano - 1]?.texto || '').slice(0, 220)}. Photorealistic, shallow depth of field, Costa Rica dawn light.`,
    negativo: 'cartoon, CGI game look, deformed hands, extra fingers, blurry, watermark, text',
    audio: b.sonido,
  }));
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'prompts_imagen.json'),
    JSON.stringify({ generado: new Date().toISOString(), idea: idea.id, prompts }, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, paneles: idea.bocetos.length, svg: 'data/produccion/bocetos_hoy.svg' }));
}

main();
