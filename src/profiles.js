/**
 * Deployment profiles for MiniMax-H3 / LLaDA-Image, zero-cost oriented.
 * Sources: user-supplied architecture brief, awesome-minimax-H3,
 * minimax-h3-16gb, Mago Studio open-source model comparison.
 */

export const DEPLOYMENT_PROFILES = [
  {
    id: 'sdcpp-local',
    title: 'HOLYai0wood local · stable-diffusion.cpp (sd-server)',
    cost: '$0 · equipo propio',
    hardware: '4–16 GB VRAM + 12–32 GB RAM (CPU offload)',
    engine: 'sd-server (C++ nativo,.sin Python)',
    components: [
      'unsloth/MiniMax-H3-GGUF Q4_K_S (18.49 GB) o Q4_K_M',
      'IHaBiS/MiniMax-H3-FITQ FITQ-compact (~11 GB, flujo 4 GB VRAM)',
      'Abiray/MiniMax-H3-Pruned-GGUF (~8.9 GB)',
      'Text encoder Qwen3-VL-32B MiniMax-H3 o P-H3-Image 4B',
      'minimax_h3_video_vae_fp16 + audio_vae_fp32 (577 MB)',
      'LightX2V Turbo LoRA 8 pasos (structured `lora` field)',
    ],
    flags: ['--offload-to-cpu', '--max-vram 6', '--fast-disk', '--model-args minimax_h3_attn_chunk_budget=0.25'],
    notes: [
      'Recomendado para cualquier contenido restringido: ejecuta 100% en tu máquina, sin depender de políticas de terceros.',
      'Q4_K_M/Q4_K_S equilibran calidad visual y de voz en español en GPUs Turing (T4) sin FP8/INT8.',
      'Audio VAE fp32 permite diálogos y sincronización labial; 24 fps fijos y frames en retícula 17k+5.',
    ],
    links: [
      { label: 'unsloth/MiniMax-H3-GGUF', url: 'https://huggingface.co/unsloth/MiniMax-H3-GGUF' },
      { label: 'IHaBiS/MiniMax-H3-FITQ', url: 'https://huggingface.co/IHaBiS/MiniMax-H3-FITQ' },
      { label: 'lightx2v/Minimax-h3-Turbo', url: 'https://huggingface.co/lightx2v/Minimax-h3-Turbo' },
      { label: 'awesome-minimax-H3', url: 'https://github.com/wildminder/awesome-minimax-H3' },
    ],
  },
  {
    id: 'kaggle-comfyui',
    title: 'Kaggle T4 ×2 + ComfyUI-MultiGPU (solo uso permitido / SFW)',
    cost: '$0 · 30 h/semana',
    hardware: '2× NVIDIA T4 (15 GB c/u, 30 GB combinados) + 29 GB RAM',
    engine: 'ComfyUI + ComfyUI-MultiGPU + ComfyUI-KJNodes',
    components: [
      'unsloth/MiniMax-H3-GGUF Q4_K_M o Q4_K_S (Turing no soporta FP8/INT8)',
      'lightx2v/Minimax-h3-Turbo LoRA 8 pasos',
      'SageAttention 2 vía ComfyUI-KJNodes',
      'Audio VAE fp32 (577 MB)',
      'División: transformer en T4-1, text encoder en T4-2',
    ],
    flags: ['ComfyUI-MultiGPU', 'Turbo 8-step', 'SageAttention 2', 'Audio VAE fp32'],
    notes: [
      '⚠️ Kaggle prohíbe NSFW y contenido sexualmente explícito en Notebooks, Datasets y Modelos (Community Guidelines + AUP): usar solo para pruebas técnicas o proyectos SFW.',
      'Adecuado para validar prompts, prueba de cuantizaciones y flujos de audio en español antes de migrar a equipo propio.',
    ],
    links: [
      { label: 'Easy ComfyUI Kaggle', url: 'https://www.kaggle.com/code/xrouge/easy-comfyui' },
      { label: 'ComfyUI', url: 'https://github.com/comfyanonymous/ComfyUI' },
      { label: 'ComfyUI-KJNodes', url: 'https://github.com/kijai/ComfyUI-KJNodes' },
      { label: 'Kaggle Community Guidelines', url: 'https://www.kaggle.com/community-guidelines' },
    ],
  },
  {
    id: 'notebooks-colab',
    title: 'Notebooks listos (Colab / Kaggle · una celda)',
    cost: '$0 (capas gratuitas)',
    hardware: 'T4 gratuita + Google Drive para autoguardado',
    engine: 'ComfyUI notebooks + Turbo preconfigurado',
    components: [
      'kuhung/minimax-h3-colab-workflow (autoguardado Drive + Turbo)',
      'dseditor/minimax-h3-colab (I2V y avatares parlantes)',
      'WanGP vía MiniMax-AI/awesome-minimax-h3-integration',
    ],
    flags: ['Turbo preconfigurado', 'Autoguardado Google Drive'],
    notes: [
      'Mismas restricciones de políticas de plataforma que Kaggle/Colab para contenido adulto.',
      'Útiles para prototipar rápido y exportar el workflow a tu instalación local.',
    ],
    links: [
      { label: 'kuhung/minimax-h3-colab-workflow', url: 'https://github.com/kuhung/minimax-h3-colab-workflow' },
      { label: 'dseditor/minimax-h3-colab', url: 'https://github.com/dseditor/minimax-h3-colab' },
      { label: 'MiniMax-AI/awesome-minimax-h3-integration', url: 'https://github.com/MiniMax-AI/awesome-minimax-h3-integration' },
    ],
  },
  {
    id: 'high-quality-gpu',
    title: 'Máxima calidad · GPU moderna (L4 / RTX 30–50)',
    cost: 'hardware propio',
    hardware: '16–24 GB+ VRAM',
    engine: 'ComfyUI o sd-server',
    components: [
      'Comfy-Org/MiniMax-H3 INT8-ConvRot (~31.7 GB) o FP8-Scaled pruned (~19.5 GB)',
      'Qwen3-VL-32B MiniMax-H3 + visión',
      'Video VAE fp16 + Audio VAE fp32',
    ],
    flags: ['--offload-to-cpu', '--model-args minimax_h3_attn_chunk_budget=2'],
    notes: [
      'Mejor fidelidad de rostros y audio estéreo; 15 s de coherencia según el modelo.',
      'Revisar licencia de MiniMax-H3 (restricciones territoriales en US/UE/UK/Corea del Sur).',
    ],
    links: [
      { label: 'Comfy-Org/MiniMax-H3', url: 'https://huggingface.co/Comfy-Org/MiniMax-H3' },
      { label: 'Mago Studio · comparativa', url: 'https://www.mago.studio/open-source-ai-video-generator' },
      { label: 'MiniMax-H3 model card', url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3' },
    ],
  },
];

export const PLATFORM_NOTES = [
  {
    title: 'Política de contenido en plataformas gratuitas',
    text: 'Kaggle y Google Colab prohíben NSFW / contenido sexualmente explícito y pueden suspender cuentas. Para producción adulta usa equipo propio o un proveedor que permita explícitamente ese contenido, y respeta la licencia del modelo y la legislación local.',
    url: 'https://www.kaggle.com/community-guidelines',
  },
  {
    title: 'Licencia de MiniMax-H3',
    text: 'Es open-weights con licencia propia y cláusulas territoriales: en EE. UU., UE, Reino Unido y Corea del Sur se requiere solicitar licencia a MiniMax. Verifica también las condiciones de uso del modelo antes de cualquier producción.',
    url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3',
  },
  {
    title: 'Límites técnicos reales',
    text: 'MiniMax-H3 corre a 24 fps fijos con frames en retícula 17k+5 y tamaños múltiplos de 32; acepta hasta ~15 s de coherencia. LightX2V Turbo (4/8 pasos) y SageAttention 2 aceleran la inferencia sin cambiar la retícula.',
    url: 'https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3.md',
  },
];

export function listProfiles() {
  return { profiles: DEPLOYMENT_PROFILES, notes: PLATFORM_NOTES };
}
