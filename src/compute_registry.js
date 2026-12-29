// Registro honesto de cómputo $0 · sin inventar acceso ni GPU
import fs from 'node:fs';
import os from 'node:os';

export const BACKENDS = [
  { id: 'colab_cpu_12h', label: 'Google Colab · CPU (12 h)', kind: 'cpu',
    vram_mb: 0, ram_mb: 13000, max_hours: 12, cost_usd: 0,
    entry: 'https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_CPU_12H.ipynb',
    nota: 'Sesión CPU ilimitada 12 h; ideal para guion MoA, storyboard, benchmark y armado de paquete GPU' },
  { id: 'colab_t4', label: 'Google Colab · T4 GPU', kind: 'gpu',
    vram_mb: 15360, ram_mb: 13000, max_hours: 12, cost_usd: 0,
    entry: 'https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_H3_T4.ipynb',
    nota: 'Entorno → T4 GPU; cuota dinámica NO publicada (puede devolver "Cannot connect to GPU backend due to usage limits"); CPU sigue disponible' },
  { id: 'kaggle_t4', label: 'Kaggle · T4×2 GPU', kind: 'gpu',
    vram_mb: 30720, ram_mb: 29000, max_hours: 9, cost_usd: 0,
    entry: 'https://www.kaggle.com/code/andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2',
    nota: 'Requiere liberar las 2 sesiones batch GPU ocupadas; API verificada' },
  { id: 'github_actions_cpu', label: 'GitHub Actions · CPU', kind: 'cpu',
    vram_mb: 0, ram_mb: 7000, max_hours: 6, cost_usd: 0,
    entry: 'https://github.com/MOVIECR/HOLYai0wood/actions',
    nota: 'Runner ubuntu-latest (2 vCPU / 7 GB), puente Kaggle ya active; sin GPU' },
  { id: 'hf_zerogpu', label: 'Hugging Face · ZeroGPU', kind: 'gpu',
    vram_mb: 48000, ram_mb: 0, max_hours: 0, cost_usd: 0,
    entry: 'https://huggingface.co/docs/hub/en/spaces-zerogpu',
    nota: 'RTX Pro 6000 Blackwell (48 GB large / 96 GB xlarge), solo Gradio @spaces.GPU; 5 min/día cuenta gratis (2 min anónimo), @spaces.GPU(duration=...) por llamada; requiere cuenta verificada >30 días para alojar' },
  { id: 'paperspace_free', label: 'Paperspace Gradient · M4000 gratis', kind: 'gpu',
    vram_mb: 8192, ram_mb: 0, max_hours: 6, cost_usd: 0,
    entry: 'https://www.paperspace.com/pricing',
    nota: 'Notebooks en workspace privado, 5 GB storage, apagado automático 6 h, cola compartida; 8 GB VRAM insuficiente para MiniMax-H3 completo' },
  { id: 'lightning_cpu', label: 'Lightning AI · Studio CPU gratis', kind: 'cpu',
    vram_mb: 0, ram_mb: 16000, max_hours: 4, cost_usd: 0,
    entry: 'https://lightning.ai/pricing',
    nota: '1 Studio 4 vCPU / 16 GB 24/7 con reinicio cada 4 h; GPU desde ~$0,55/h de pago' },
  { id: 'modal_starter', label: 'Modal Starter · $30/mes créditos (RESERVA)', kind: 'creditos',
    reserva: 'solo si Kaggle no está disponible',
    vram_mb: 0, ram_mb: 0, max_hours: 0, cost_usd: 30,
    entry: 'https://modal.com/pricing',
    nota: 'Starter incluye $30/mes de cómputo (verificado en modal.com/pricing): T4 ~$0,54/h, L4 ~$0,74/h + CPU/RAM por segundo. Ruta lista en scripts/modal_h3.py: token solo en ~/.modal.toml (nunca en el chat); pesos 25,6 GB en Volumen persistente. POLÍTICA (usuario, dic 2026): RESERVA — no disparar Modal mientras Kaggle T4x2 esté disponible; solo si Kaggle no está disponible' },
  { id: 'local_cpu', label: 'CPU local', kind: 'cpu',
    vram_mb: 0, ram_mb: 0, max_hours: 0, cost_usd: 0,
    entry: 'scripts/cpu_benchmark.py',
    nota: 'Cores/RAM reales detectados al ejecutar' },
  { id: 'local_gpu', label: 'GPU local NVIDIA', kind: 'gpu',
    vram_mb: 0, ram_mb: 0, max_hours: 0, cost_usd: 0,
    entry: 'scripts/probe-hardware.sh',
    nota: 'Solo si nvidia-smi y /dev/nvidia* existen' },
];

function memTotalMb() {
  try {
    const info = fs.readFileSync('/proc/meminfo', 'utf8');
    const m = info.match(/MemTotal:\s+(\d+)\s+kB/);
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch { return null; }
}

export function detectLocalCompute() {
  const cores = os.cpus().length;
  const ramMb = memTotalMb();
  const gpuDevices = fs.existsSync('/dev/nvidia0') || fs.existsSync('/dev/dri');
  return {
    cores,
    ram_mb: ramMb,
    gpu_disponible: gpuDevices,
    presupuesto_usd: 0,
  };
}

export function listBackends(env = process.env) {
  const local = detectLocalCompute();
  return BACKENDS.map(b => ({
    ...b,
    detectado_local: b.id === 'local_cpu' ? local : null,
    token_configurado: b.id === 'kaggle_t4'
      ? Boolean(env.KAGGLE_API_TOKEN || fs.existsSync(`${os.homedir()}/.kaggle/access_token`))
      : b.id === 'hf_zerogpu' ? Boolean(env.HF_TOKEN || env.HUGGINGFACE_TOKEN) : null,
  }));
}
