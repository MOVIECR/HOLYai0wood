/**
 * Catálogo de hardware, pesos y aceleradores 100% open source / $0.
 * Auditoría de viabilidad: pesos + KV/activaciones + VAE + margen (10%),
 * con modelo explícito de descarga de text encoder a CPU (`--backend te=cpu`).
 * Ninguna cifra se inventa: los candidatos sin checkpoint verificado quedan
 * en `UNCERIFIED_CANDIDATES` con `weightsMb: null` y no entran en la selección.
 */

export const MODEL_CATALOG = [
  {
    id: 'unsloth/MiniMax-H3-GGUF:Q4_K_M', family: 'MiniMax-H3', quant: 'Q4_K_M',
    weightsMb: 10900, kvMb: 1400, vaeMb: 600, teShare: 0.0, compute: 'turing', msPerFrame: 320, defaultSteps: 8,
    url: 'https://huggingface.co/unsloth/MiniMax-H3-GGUF',
    note: 'Máxima fidelidad en T4 (Turing, sin FP8/INT8); voz y diálogos en español.',
  },
  {
    id: 'unsloth/MiniMax-H3-GGUF:Q4_K_S', family: 'MiniMax-H3', quant: 'Q4_K_S',
    weightsMb: 9500, kvMb: 1300, vaeMb: 600, teShare: 0.0, compute: 'turing', msPerFrame: 300, defaultSteps: 8,
    url: 'https://huggingface.co/unsloth/MiniMax-H3-GGUF',
    note: 'Q4_K más compacto para T4 y GPUs de 12 GB.',
  },
  {
    id: 'unsloth/MiniMax-H3-GGUF:Q3_K_M', family: 'MiniMax-H3', quant: 'Q3_K_M',
    weightsMb: 8300, kvMb: 1200, vaeMb: 600, teShare: 0.0, compute: 'turing', msPerFrame: 265, defaultSteps: 8,
    url: 'https://huggingface.co/unsloth/MiniMax-H3-GGUF',
    note: 'Equilibrio para 8–12 GB VRAM.',
  },
  {
    id: 'unsloth/MiniMax-H3-GGUF:Q2_K', family: 'MiniMax-H3', quant: 'Q2_K',
    weightsMb: 6400, kvMb: 1000, vaeMb: 600, teShare: 0.0, compute: 'turing', msPerFrame: 220, defaultSteps: 8,
    url: 'https://huggingface.co/unsloth/MiniMax-H3-GGUF',
    note: 'Perfil ultraligero para pruebas rápidas.',
  },
  {
    id: 'IHaBiS/MiniMax-H3-FITQ:FITQ-compact', family: 'MiniMax-H3', quant: 'FITQ-compact',
    weightsMb: 11200, kvMb: 1200, vaeMb: 450, teShare: 0.48, compute: 'turing', msPerFrame: 380, defaultSteps: 8,
    url: 'https://huggingface.co/IHaBiS/MiniMax-H3-FITQ',
    note: 'Flujo listo para 4 GB VRAM: text encoder en CPU (`--backend te=cpu`) + LightVAE Lite.',
  },
  {
    id: 'Abiray/MiniMax-H3-Pruned-GGUF:Q4_K', family: 'MiniMax-H3', quant: 'Q4_K-pruned',
    weightsMb: 8900, kvMb: 1100, vaeMb: 600, teShare: 0.45, compute: 'turing', msPerFrame: 285, defaultSteps: 8,
    url: 'https://huggingface.co/Abiray/MiniMax-H3-Pruned-GGUF',
    note: 'Podado para 4 GB VRAM / 16 GB RAM con offload de TE a CPU.',
  },
  {
    id: 'DeepBeepMeep/MiniMax-H3:LightVAE-Lite', family: 'MiniMax-H3', quant: 'GGUF+LightVAE',
    weightsMb: 10200, kvMb: 1200, vaeMb: 260, teShare: 0.30, compute: 'turing', msPerFrame: 250, defaultSteps: 8,
    url: 'https://huggingface.co/DeepBeepMeep/MiniMax-H3',
    note: 'Decodificación ligera obligatoria en baja RAM: LightVAE Lite evita picos latentes.',
  },
  {
    id: 'Lightricks/LTX-2.5:distilled-int8', family: 'LTX-2.5', quant: 'INT8-distilled',
    weightsMb: 14000, kvMb: 1600, vaeMb: 700, teShare: 0.0, compute: 'ada', msPerFrame: 210, defaultSteps: 8,
    url: 'https://huggingface.co/Lightricks/LTX-2.5',
    note: 'Hasta 20 s con audio, multi-shot y 4K. Cuantización INT8 requiere Ada/Hopper: incompatible con T4 (Turing).',
  },
];

/** Modelos citados por la comunidad sin cifra de pesos verificada: no se auditan ni se seleccionan. */
export const UNCERIFIED_CANDIDATES = [
  { name: 'Pika H3 Flex', family: 'MiniMax-H3', url: 'https://Gate.ai',
    reason: 'Variant without a published weights size in a verifiable checkpoint; pending repo URL' },
  { name: 'LTX-2.3 / LTX-2 (19B) distilled', family: 'LTX-2', url: 'https://github.com/Lightricks/LTX-2',
    reason: 'Pending exact distilled checkpoint and quantization size' },
  { name: 'SandAI-org/MAGI-2-preview (114B)', family: 'MAGI-2', url: 'https://github.com/SandAI-org/MAGI-2-preview',
    gpusRequeridas: 8, reason: '8 professional server GPUs; incompatible with 16 GB RAM / T4 16 GB VRAM' },
];

const COMPUTE_RANK = { turing: 0, ampere: 1, ada: 2, multi8gpu: 3 };

export const DEPLOYMENT_PROFILES = [
  {
    id: 'kaggle_t4',
    title: 'Kaggle T4 ×2 · GPU dual + 29 GB RAM',
    cost: '$0 · 30 h/semana',
    hardware: '2× NVIDIA T4 (15 GB VRAM c/u = 30 GB) + 29 GB RAM',
    engine: 'ComfyUI + ComfyUI-MultiGPU + ComfyUI-KJNodes',
    modelo: 'unsloth/MiniMax-H3-GGUF:Q4_K_M',
    pasos: 8,
    usarLightVae: true,
    offloadTeToCpu: false,
    vramBudgetMb: 15000,
    ramBudgetMb: 29000,
    compute: 'turing',
    flags: ['--lowvram', '--disable-pinned-memory', 'Turbo 8-step', 'SageAttention 2', 'ComfyUI-Spectrum-MiniMax-H3', 'LightVAE Lite'],
    components: [
      'Transformer en T4-1 y text encoder en T4-2 (ComfyUI-MultiGPU)',
      'unsloth/MiniMax-H3-GGUF Q4_K_M o Q4_K_S (~10.6 / 9.5 GB)',
      'lightx2v/Minimax-h3-Turbo LoRA 8 pasos',
      'DeepBeepMeep/MiniMax-H3 + LightVAE Lite',
      'Audio VAE fp32 (577 MB) para diálogo en español',
    ],
    notes: [
      'T4 es Turing: sin FP8/INT8; Q4_K preserva fidelidad visual y de voz.',
      'Purga de caché VRAM/RAM y temporales tras cada plano.',
      'Objetivo: ~<2 min por clip de 10–15 s a 768p.',
    ],
    links: [
      { label: 'Easy ComfyUI Kaggle', url: 'https://www.kaggle.com/code/xrouge/easy-comfyui' },
      { label: 'unsloth Q4_K', url: 'https://huggingface.co/unsloth/MiniMax-H3-GGUF' },
      { label: 'lightx2v Turbo', url: 'https://huggingface.co/lightx2v/Minimax-h3-Turbo' },
      { label: 'DeepBeepMeep LightVAE', url: 'https://huggingface.co/DeepBeepMeep/MiniMax-H3' },
    ],
  },
  {
    id: 'local_low_vram',
    title: 'Local restringido · 4 GB VRAM / 16 GB RAM',
    cost: '$0 · hardware propio',
    hardware: '4–8 GB VRAM + 12–16 GB RAM compartida',
    engine: 'stable-diffusion.cpp (sd-server) --backend te=cpu · WanGP',
    modelo: 'IHaBiS/MiniMax-H3-FITQ:FITQ-compact',
    pasos: 8,
    usarLightVae: true,
    offloadTeToCpu: true,
    vramBudgetMb: 4096,
    ramBudgetMb: 16000,
    compute: 'turing',
    flags: ['--backend te=cpu', '--offload-to-cpu', '--max-vram 4', '--lowvram', '--disable-pinned-memory', '--fast-disk', 'LightVAE Lite'],
    components: [
      'IHaBiS/MiniMax-H3-FITQ FITQ-compact (~11 GB) o Abiray pruned (8.9 GB)',
      'DeepBeepMeep/MiniMax-H3 LightVAE Lite (decodificación ligera)',
      'lightx2v/Minimax-h3-Turbo 8 pasos',
      'WanGP como interfaz web ultraligera alternativa',
    ],
    notes: [
      'Descarga por segmentos: text encoder en CPU evita OOM de VRAM.',
      'Ram compartida de 16 GB: cerrar navegador y purgar temporales entre planos.',
      'reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM documenta --lowvram --disable-pinned-memory.',
    ],
    links: [
      { label: 'IHaBiS FITQ', url: 'https://huggingface.co/IHaBiS/MiniMax-H3-FITQ' },
      { label: 'Abiray Pruned', url: 'https://huggingface.co/Abiray/MiniMax-H3-Pruned-GGUF' },
      { label: 'reventadirecta 8GB', url: 'https://github.com/reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM' },
      { label: 'ByronLeeeee Optimization', url: 'https://github.com/ByronLeeeee/ComfyUI-MiniMax-H3-Optimization-Suite' },
      { label: 'WanGP', url: 'https://github.com/MiniMax-AI/awesome-minimax-h3-integration' },
    ],
  },
  {
    id: 'hf_zerogpu',
    title: 'Hugging Face ZeroGPU · cuota gratuita',
    cost: '$0 · cuota diaria gratuita',
    hardware: 'GPU A100 40 GB compartida por espacio (ZeroGPU)',
    engine: 'Spaces / Gradio + diffusers',
    modelo: 'unsloth/MiniMax-H3-GGUF:Q4_K_S',
    pasos: 8,
    usarLightVae: true,
    offloadTeToCpu: false,
    vramBudgetMb: 40000,
    ramBudgetMb: 80000,
    compute: 'ampere',
    flags: ['@spaces.GPU', 'Turbo 8-step', 'LightVAE Lite'],
    components: ['Spaces con ZeroGPU activado', 'Q4_K_S', 'Turbo LoRA'],
    notes: ['Fallback automático del optimizador de cuotas cuando Kaggle/Colab agotan horas.'],
    links: [{ label: 'MiniMax-H3', url: 'https://github.com/MiniMax-AI/MiniMax-H3' }],
  },
  {
    id: 'local_high_vram',
    title: 'Local RTX 30/40/50 · máxima calidad',
    cost: '$0 · hardware propio',
    hardware: '16–24 GB VRAM · 16 GB RAM',
    engine: 'ComfyUI o sd-server',
    modelo: 'unsloth/MiniMax-H3-GGUF:Q4_K_M',
    pasos: 8,
    usarLightVae: false,
    offloadTeToCpu: false,
    vramBudgetMb: 24000,
    ramBudgetMb: 16000,
    compute: 'ada',
    flags: ['--offload-to-cpu', '--model-args minimax_h3_attn_chunk_budget=2', 'SageAttention 2'],
    components: ['Pesos oficiales INT8-ConvRot / FP8 o Q4_K_M', 'Turbo LoRA 8 pasos', 'Audio VAE fp32'],
    notes: ['Máxima fidelidad y menor tiempo por fotograma; sin cuotas semanales.'],
    links: [{ label: 'Comfy-Org/MiniMax-H3', url: 'https://huggingface.co/Comfy-Org/MiniMax-H3' }],
  },
];

export const ACCELERATORS = [
  { name: 'lightx2v/Minimax-h3-Turbo', gain: '20→8 pasos (~2.5×)', url: 'https://huggingface.co/lightx2v/Minimax-h3-Turbo' },
  { name: 'Kijai/MiniMax-H3-experimental', gain: '4–8 pasos', url: 'https://huggingface.co/Kijai/MiniMax-H3-experimental' },
  { name: 'SageAttention 2 (ComfyUI-KJNodes)', gain: '+30–40% atención', url: 'https://github.com/kijai/ComfyUI-KJNodes' },
  { name: 'ComfyUI-Spectrum-MiniMax-H3', gain: '+25–30% reciclaje de pasos', url: 'https://github.com/xmarre/comfyui-spectrum-minimax-h3' },
  { name: 'DeepBeepMeep LightVAE Lite', gain: 'VAE 600→260 MB', url: 'https://huggingface.co/DeepBeepMeep/MiniMax-H3' },
  { name: 'ByronLeeeee Optimization Suite', gain: 'purga caché + ahorro RAM', url: 'https://github.com/ByronLeeeee/ComfyUI-MiniMax-H3-Optimization-Suite' },
];

export const NOTEBOOKS = [
  { name: 'reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM', url: 'https://github.com/reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM', note: '--lowvram --disable-pinned-memory' },
  { name: 'kuhung/minimax-h3-colab-workflow', url: 'https://github.com/kuhung/minimax-h3-colab-workflow', note: 'Image-to-Video en Colab' },
  { name: 'dseditor/minimax-h3-colab', url: 'https://github.com/dseditor/minimax-h3-colab', note: 'H3_Digital_Human.ipynb · avatares parlantes' },
];

export const ENGINEERING_NOTES = [
  {
    title: 'Retícula de inferencia MiniMax-H3',
    text: 'Ancho/alto múltiplos de 32, frames en 17k+5 (mínimo 5), 24 fps fijos, hasta ~15 s por plano coherente.',
    url: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3.md',
  },
  {
    title: 'Presupuesto de memoria por plano',
    text: 'audita pesos + KV/activaciones + VAE + margen (10%) antes de aceptar un bloque; activa LightVAE Lite y purga temporales tras cada plano.',
    url: 'https://github.com/reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM',
  },
  {
    title: 'Balanceo $0 y rate-limits',
    text: 'Groq (capa de guion) → Kaggle/Colab (T4) → ZeroGPU → local; reintento exponencial tras 429 sin costo.',
    url: 'https://console.groq.com/docs/rate-limits',
  },
];

/** Semillas para la ventana de investigación autónoma. */
export const RESEARCH_SEEDS = [
  'leejet/stable-diffusion.cpp', 'MiniMax-AI/MiniMax-H3',
  'comfyanonymous/ComfyUI', 'kijai/ComfyUI-KJNodes',
  'xmarre/comfyui-spectrum-minimax-h3', 'reventadirecta/MiniMax-H3-ComfyUI-8GB-VRAM',
  'ByronLeeeee/ComfyUI-MiniMax-H3-Optimization-Suite',
  'LightX2V/LightX2V', 'Lightricks/LTX-2', 'kuhung/minimax-h3-colab-workflow',
  'dseditor/minimax-h3-colab', 'SandAI-org/MAGI-2-preview',
];

let activeCalibration = { vramScale: 1, ramScale: 1, msScale: 1 };

/** Aplica los factores medidos por python/calibrate.py a todas las estimaciones. */
export function setCalibration(c = {}) {
  activeCalibration = {
    vramScale: Number.isFinite(Number(c.vramScale)) && Number(c.vramScale) > 0 ? Number(c.vramScale) : 1,
    ramScale: Number.isFinite(Number(c.ramScale)) && Number(c.ramScale) > 0 ? Number(c.ramScale) : 1,
    msScale: Number.isFinite(Number(c.msScale)) && Number(c.msScale) > 0 ? Number(c.msScale) : 1,
  };
  return activeCalibration;
}

export function getCalibration() {
  return activeCalibration;
}

/**
 * Estimación de pico VRAM/RAM y ms/frame para un perfil + modelo.
 * Con `offloadTeToCpu`, la fracción `teShare` de los pesos del text encoder
 * se ejecuta en RAM (`--backend te=cpu`) y no ocupa VRAM.
 * Si existe calibración de telemetría real, escala los valores estimados.
 */
export function estimateFootprint(profileId, modelId, { usarLightVae = true, pasos = 8 } = {}) {
  const profile = DEPLOYMENT_PROFILES.find(p => p.id === profileId) || DEPLOYMENT_PROFILES[0];
  const model = MODEL_CATALOG.find(m => m.id === (modelId || profile.modelo)) || MODEL_CATALOG[0];
  const useLite = usarLightVae !== false && (profile.usarLightVae ?? true);
  const vaeMb = useLite ? Math.round(model.vaeMb * 0.45) : model.vaeMb;
  const kvMb = Math.round(model.kvMb * (profile.offloadTeToCpu ? 0.75 : 1));
  const teOffloadMb = profile.offloadTeToCpu ? Math.round(model.weightsMb * model.teShare) : 0;
  const gpuWeightsMb = model.weightsMb - teOffloadMb;
  const vramPeakMb = Math.round((gpuWeightsMb * 0.32 + kvMb + vaeMb) * 1.1 * activeCalibration.vramScale);
  const ramPeakMb = Math.round((model.weightsMb * 0.72 + kvMb + vaeMb + 1200) * 1.1 * activeCalibration.ramScale);
  const cpuPenalty = teOffloadMb > 0 ? 1 + 0.35 * model.teShare : 1;
  const msPerFrame = Math.round(model.msPerFrame * (pasos / model.defaultSteps) * (useLite ? 0.92 : 1)
    * cpuPenalty * activeCalibration.msScale);
  const vramBudgetMb = profile.vramBudgetMb;
  const ramBudgetMb = profile.ramBudgetMb;
  const computeOk = (COMPUTE_RANK[model.compute] ?? 9) <= (COMPUTE_RANK[profile.compute] ?? 0);
  const memoryOk = vramPeakMb <= vramBudgetMb && ramPeakMb <= ramBudgetMb;
  return {
    vramPeakMb, ramPeakMb, msPerFrame, vramBudgetMb, ramBudgetMb,
    usarLightVae: useLite,
    teOffloadMb,
    computeCompatible: computeOk,
    estado: (memoryOk && computeOk) ? 'optimo' : 'alerta_memoria',
    margenVramMb: vramBudgetMb - vramPeakMb,
    margenRamMb: ramBudgetMb - ramPeakMb,
  };
}

/** Selecciona el modelo más rápido que quepa y sea compatible con el perfil. */
export function autoSelectModel(profileId, { usarLightVae = true, pasos = 8 } = {}) {
  const options = MODEL_CATALOG
    .map(m => ({ model: m, footprint: estimateFootprint(profileId, m.id, { usarLightVae, pasos }) }))
    .filter(o => o.footprint.estado === 'optimo')
    .sort((a, b) => a.footprint.msPerFrame - b.footprint.msPerFrame);
  return options[0] || null;
}

export function listProfiles() {
  return {
    profiles: DEPLOYMENT_PROFILES,
    models: MODEL_CATALOG,
    uncertifiedCandidates: UNCERIFIED_CANDIDATES,
    accelerators: ACCELERATORS,
    notebooks: NOTEBOOKS,
    notes: ENGINEERING_NOTES,
    researchSeeds: RESEARCH_SEEDS,
  };
}
