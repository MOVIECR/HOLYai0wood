// Cerebro Workaround HOLYai0wood · investiga trabas, elige plan A/B/C y cierra con informe
// Libre albedrío ACOTADO: decide y aplica con las herramientas del repo, pero nunca gasta
// dinero (presupuesto_usado_usd = 0), nunca inventa calibración/inferencia_real, y nunca
// expone credenciales. Investiga en GitHub API (issues/releases) y sondea la red local;
// los hallazgos de Hugging Face/Google llegan como evidencia registrada por el agente.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addMemory } from './cognitive_brain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKAROUND_STATE = path.join(ROOT, 'data', 'workaround_brain.json');

export const CEREBRO_WORKAROUND = {
  nombre: 'Cerebro Workaround HOLYai0wood',
  papel: 'Detecta trabas, busca workaround en GitHub/Hugging Face/Google, elige plan A/B/C, '
    + 'aplica el viable con las herramientas del repo y cierra cada conversación con informe.',
  autonomia: 'acotada',
  limites: [
    'prioridad de cómputo: Kaggle T4×2 (gratis) primero; Modal/fal.ai SOLO como reserva si Kaggle no está disponible',
    'presupuesto_usado_usd = 0 (sin gasto sin orden explícita del usuario)',
    'jamás calibrado:true ni inferencia_real:true sin telemetría real medida',
    'credenciales solo en secretos del entorno (~/.kaggle, GitHub Secrets), nunca en logs ni en el repo',
    'sin blanco y negro: el corto es a todo color (ultra gore incluido)',
  ],
  canales_investigacion: [
    'GitHub API: issues/releases (api.github.com, accesible desde el sandbox)',
    'Hugging Face: modelos/spaces/ZeroGPU (lectura vía herramientas web del agente)',
    'Google/web: búsqueda del agente con evidencia citada',
    'sondas de red locales: DNS/TCP/TLS a Kaggle, HF y GitHub',
  ],
};

export const HOSTS_SONDA = [
  'https://api.kaggle.com',
  'https://www.kaggle.com/mcp',
  'https://huggingface.co',
  'https://api.github.com',
];

// Cada traba trae siempre Plan A (directo), Plan B (relevo) y Plan C (alternativa remota).
export const TRABAS = [
  {
    id: 'egress_sandbox_bloqueado',
    titulo: 'Salida a kaggle.com bloqueada en el sandbox (ECONNRESET pre-TLS, allowlist de plataforma)',
    planes: [
      { letra: 'A', nombre: 'API directa', herramienta: 'scripts/kaggle_api.mjs',
        accion: 'node scripts/kaggle_api.mjs run --update andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2 --wait-min 180 --slot-wait-min 120' },
      { letra: 'B', nombre: 'Relevo GitHub Actions', herramienta: '.github/workflows/run-kaggle.yml',
        accion: 'gh workflow run run-kaggle.yml --ref arena/d26a3883-holyai0wood (el runner de GitHub sí llega a api.kaggle.com; el cómputo pesado ocurre en la Kaggle T4×2: 2×16 GB VRAM, 29–30 GB RAM, 4 vCPU)' },
      { letra: 'C', nombre: 'MCP remoto + navegador automatizado', herramienta: 'scripts/kaggle_mcp.mjs · Playwright/Selenium',
        accion: 'MCP https://www.kaggle.com/mcp con Bearer KGAT y/o navegador; dentro del sandbox comparten el mismo gateway (probado: CDN de Playwright y destino bloqueados), útiles desde una PC con salida libre' },
    ],
  },
  {
    id: 'kaggle_sesiones_gpu_ocupadas',
    titulo: 'Kaggle: Maximum batch GPU session count of 2 reached (sin slot T4×2)',
    planes: [
      { letra: 'A', nombre: 'Cancelar sesiones en la UI', herramienta: 'ui de Kaggle',
        accion: 'Cancelar las ejecuciones activas en Kaggle → la API pública no expone kernel_session_id por slug para cancel_notebook_session' },
      { letra: 'B', nombre: 'Esperar slot con reintentos', herramienta: 'src/watchdog.js · --slot-wait-min',
        accion: 'El Vigía/--slot-wait-min reintentan el push sobre el MISMO kernel hasta que Kaggle libere una sesión batch GPU' },
      { letra: 'C', nombre: 'Sesión interactiva MCP', herramienta: 'scripts/kaggle_mcp.mjs create',
        accion: 'Probar create_notebook_session (MCP) con machine_shape NvidiaTeslaT4: las sesiones interactivas no consumen el cupo batch' },
    ],
  },
  {
    id: 'colab_cuota_gpu_agotada',
    titulo: 'Colab: Cannot connect to GPU backend due to usage limits (cuota GPU no publicada)',
    planes: [
      { letra: 'A', nombre: 'Kaggle T4×2 v4.0', herramienta: 'kaggle/holyai0wood_h3_t4.ipynb',
        accion: 'Mismo cuaderno v4.0 en Kaggle (cuota independiente, ~30 h/semana, reset sábado 00:00 UTC)' },
      { letra: 'B', nombre: 'Esperar reposición', herramienta: 'Colab CPU 12 h',
        accion: 'Seguir en Colab CPU (guion/auditoría/demo) hasta que la cuota GPU gratuita se reponga' },
      { letra: 'C', nombre: 'Render pagado opt-in (solo con orden explícita)', herramienta: 'scripts/render_fal_h3.py',
        accion: 'fal.ai MiniMax-H3 con FAL_KEY propia (~$3,60/60 s a 768P); NO se ejecuta sin aprobación (límite $0 vigente)' },
    ],
  },
  {
    id: 'hf_inference_sin_gratis',
    titulo: 'Hugging Face Inference API sin crédito gratis (HTTP 402); ZeroGPU limitado por día',
    planes: [
      { letra: 'A', nombre: 'ZeroGPU en Gradio', herramienta: 'Hugging Face Spaces',
        accion: 'Espacio con @spaces.GPU (RTX Pro 6000 48/96 GB): 5 min/día cuenta gratis para UN plano corto de prueba' },
      { letra: 'B', nombre: 'Pesos GGUF en Kaggle/Colab', herramienta: 'unsloth/MiniMax-H3-GGUF',
        accion: 'Descargar los 4 componentes (25,6 GB) dentro de la GPU gratuita y renderizar in situ con sd-server' },
      { letra: 'C', nombre: 'Space propio', herramienta: 'huggingface.co/spaces',
        accion: 'Alojar Space Gradio propio con ZeroGPU (requiere cuenta verificada >30 días) y llamarlo por API de Gradio' },
    ],
  },
  {
    id: 'sdserver_build_lento',
    titulo: 'Compilar sd.cpp CUDA tarda 15–30 min en 2 núcleos y parece colgado',
    planes: [
      { letra: 'A', nombre: 'Binario precompilado CUDA12', herramienta: 'kaggle/ONE_CELL.py (v4.0)',
        accion: 'Descargar release oficial master-1339-75c49f8 (~1,18 GB, ~20 s) y arrancar sd-server sin compilar' },
      { letra: 'B', nombre: 'Reutilizar build existente', herramienta: '/content/sdcpp/build/bin/sd-server',
        accion: 'Si la carpeta persiste entre celdas, reusar el binario ya compilado en vez de reconstruir' },
      { letra: 'C', nombre: 'Build en vivo fallback', herramienta: 'cmake -S … -B … -DSD_CUDA=ON',
        accion: 'Compilar solo si el precompilado falta, con streaming tee|grep para ver progreso real' },
    ],
  },
];

export function trabaPorId(id) {
  return TRABAS.find(t => t.id === id) || null;
}

export async function sondarHost(url, { fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  let host = url;
  try { host = new URL(url).host; } catch { /* url cruda */ }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method: 'GET', signal: controller.signal });
    return { host, ok: res.status < 500, status: res.status, error: null };
  } catch (err) {
    const code = err?.cause?.code || err?.name || 'ERR';
    return { host, ok: false, status: null, error: `${code}: ${String(err?.message || err).slice(0, 140)}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function sondarRed({ hosts = HOSTS_SONDA, fetchImpl, timeoutMs } = {}) {
  const out = [];
  for (const h of hosts) out.push(await sondarHost(h, { fetchImpl, timeoutMs }));
  return out;
}

// Libre albedrío acotado: A si hay salida directa, B si hay relevo (gh), C en último caso.
export function elegirPlan(traba, { egressKaggleOk = false, ghDisponible = false } = {}) {
  if (!traba) return null;
  if (egressKaggleOk) return traba.planes[0];
  if (ghDisponible) return traba.planes[1];
  return traba.planes[2];
}

function hallazgo(traba, estado, evidencia, ctx) {
  return { traba_id: traba.id, titulo: traba.titulo, estado, evidencia, plan_elegido: elegirPlan(traba, ctx) };
}

export function diagnosticar({ sondas = [], ghDisponible = false, sesionesKaggle = null, cuotaColab = null } = {}) {
  const ctx = {
    egressKaggleOk: sondas.some(s => s.host.includes('kaggle') && s.ok),
    ghDisponible: Boolean(ghDisponible),
  };
  const hallazgos = [];
  const egress = trabaPorId('egress_sandbox_bloqueado');
  hallazgos.push(hallazgo(
    egress,
    ctx.egressKaggleOk ? 'sin_sintoma' : 'activa',
    ctx.egressKaggleOk
      ? 'Kaggle responde desde este entorno (salida directa viable)'
      : `Sondas: ${sondas.map(s => `${s.host}=${s.ok ? `OK(${s.status})` : `FALLA ${s.error}`}`).join('; ') || 'sin sondas'}`,
    ctx,
  ));
  if (sesionesKaggle !== null && sesionesKaggle !== undefined) {
    hallazgos.push(hallazgo(
      trabaPorId('kaggle_sesiones_gpu_ocupadas'),
      Number(sesionesKaggle) > 0 ? 'activa' : 'sin_sintoma',
      `Sesiones GPU batch ocupadas según última evidencia: ${sesionesKaggle}`,
      ctx,
    ));
  }
  if (cuotaColab) {
    hallazgos.push(hallazgo(
      trabaPorId('colab_cuota_gpu_agotada'),
      cuotaColab === 'agotada' ? 'activa' : 'sin_sintoma',
      `Cuota GPU Colab: ${cuotaColab}`,
      ctx,
    ));
  }
  return { ctx, hallazgos, generado_en: new Date().toISOString() };
}

// Investigación real en GitHub API (único host con salida desde el sandbox además de npm/pypi).
export const CONSULTAS_GITHUB = [
  { q: 'repo:Kaggle/kaggle-cli cancel kernel session is:issue', etiqueta: 'cancelar sesión Kaggle por API' },
  { q: 'repo:leejet/stable-diffusion.cpp minimax h3 is:issue', etiqueta: 'MiniMax-H3 en sd.cpp (CUDA, server)' },
  { q: 'zerogpu repo:gradio-app/gradio is:issue', etiqueta: 'ZeroGPU en Gradio (Hugging Face)' },
];

// Workaround TLS: el fetch de Node no verifica la CA en este sandbox; curl (CA del sistema) sí.
export function curlJson(url) {
  const r = spawnSync('curl', ['-sS', '-m', '20',
    '-H', 'User-Agent: HOLYai0wood-WorkaroundBrain/1.0',
    '-H', 'Accept: application/vnd.github+json', url], { encoding: 'utf8', timeout: 25000 });
  if (r.status !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

export async function investigarGithub({ fetchImpl = globalThis.fetch, consultas = CONSULTAS_GITHUB, curlImpl = curlJson } = {}) {
  const out = [];
  for (const c of consultas) {
    const url = `https://api.github.com/search/issues?q=${encodeURIComponent(c.q)}&per_page=3`;
    try {
      const res = await fetchImpl(url, {
        headers: { 'User-Agent': 'HOLYai0wood-WorkaroundBrain/1.0', 'Accept': 'application/vnd.github+json' },
      });
      const data = await res.json().catch(() => ({}));
      out.push({
        consulta: c.q, etiqueta: c.etiqueta, total: data.total_count ?? null,
        items: (data.items || []).map(i => ({ titulo: i.title, url: i.html_url, estado: i.state })),
      });
    } catch (err) {
      const code = String(err?.cause?.code || err?.message || err);
      const data0 = /UNABLE_TO_VERIFY_LEAF_SIGNATURE|certificate/i.test(code) ? curlImpl(url) : null;
      const data = data0 && !('total_count' in data0) ? null : data0;
      if (data) {
        out.push({
          consulta: c.q, etiqueta: c.etiqueta, total: data.total_count ?? null, via: 'curl (fallback TLS)',
          items: (data.items || []).map(i => ({ titulo: i.title, url: i.html_url, estado: i.state })),
        });
      } else {
        out.push({
          consulta: c.q, etiqueta: c.etiqueta, total: null, items: [],
          error: String(data0?.message || code).slice(0, 160),
        });
      }
    }
  }
  return out;
}

export function informeCierre({ hallazgos = [], aplicado = [], fecha = new Date().toISOString() } = {}) {
  const activas = hallazgos.filter(h => h.estado === 'activa');
  const lines = [
    `## 🧠 Cerebro Workaround · informe de cierre (${fecha})`,
    '',
    `APARECIÓ (${activas.length} trabas activas):`,
    ...(activas.length
      ? activas.map(h => `- ${h.traba_id}: ${h.evidencia} → Plan ${h.plan_elegido.letra} (${h.plan_elegido.nombre})`)
      : ['- ninguna traba activa']),
    '',
    `APLICAMOS (${aplicado.length}):`,
    ...(aplicado.length ? aplicado.map(a => `- ${a}`) : ['- sin acciones aplicadas este ciclo']),
    '',
    'QUEDA:',
    ...(activas.length
      ? activas.map(h => `- [Plan ${h.plan_elegido.letra}] ${h.plan_elegido.accion} (${h.plan_elegido.herramienta})`)
      : ['- seguir iterando: guion → render medido → calibración real']),
  ];
  return lines.join('\n');
}

export function registrarHallazgos(hallazgos, { file, impact_score = 10 } = {}) {
  const resultados = [];
  for (const h of hallazgos.filter(x => x.estado === 'activa')) {
    resultados.push(addMemory({
      contexto: 'workaround',
      regla: `${h.traba_id} => Plan ${h.plan_elegido.letra} ${h.plan_elegido.nombre}: ${h.plan_elegido.accion}`,
      impact_score,
      ...(file ? { file } : {}),
    }));
  }
  return resultados;
}

export function guardarEstado({ diagnostico, investigacion_github = null, informe_cierre = '' } = {}, file = WORKAROUND_STATE) {
  const estado = {
    cerebro: CEREBRO_WORKAROUND.nombre,
    autonomia: CEREBRO_WORKAROUND.autonomia,
    limites: CEREBRO_WORKAROUND.limites,
    generado_en: new Date().toISOString(),
    diagnostico,
    investigacion_github,
    informe_cierre,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(estado, null, 2) + '\n', 'utf8');
  return { file, estado };
}
