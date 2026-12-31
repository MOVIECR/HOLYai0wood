// Cerebro Orquestador CPU · profesionales MoA cuando no hay GPU
// 12 h de CPU (Colab) sin contar GitHub Actions / Hugging Face.
// Etapas desacopladas con contratos JSON y puente al Cerebro Vigía GPU.

import { detectLocalCompute } from './compute_registry.js';

export const ESPECIALISTAS = [
  { id: 'guionista', rol: 'Guionista', tarea: 'estructura dramática, diálogo en español, continuidad Elena/Clara' },
  { id: 'director_arte', rol: 'Director de Arte', tarea: 'B/N + rojo saturado, 35mm, iluminación nocturna fría' },
  { id: 'disenador_sonoro', rol: 'Diseñador Sonoro', tarea: 'WAV sintetizado, ambiente, diálogo y $0.00' },
  { id: 'auditor_tecnico', rol: 'Auditor Técnico', tarea: 'huella weights+KV+VAE, benchmark CPU real y gate de 12 h' },
];

export function buildCpuPlan({ hardware = detectLocalCompute(), benchmark = null,
  horas = 12, proyecto = 'Romero en ruinas' } = {}) {
  const ms = benchmark?.ms_por_frame_medido ?? null;
  const frames6 = 6 * 226;
  const horasNecesarias6 = ms ? Number((frames6 * ms / 3600000).toFixed(2)) : null;
  const viable6 = ms ? (horasNecesarias6 <= horas) : null;
  const modo = benchmark?.modo || 'sin_benchmark';
  const inferenciaReal = Boolean(benchmark?.inferencia_real);
  return {
    cerebro: 'orquestador_cpu',
    proyecto,
    backend_activo: 'colab_cpu_12h',
    presupuesto_usd: 0.0,
    horas_cpu: horas,
    hardware_detectado: hardware,
    profesionales: ESPECIALISTAS,
    benchmark: benchmark ? {
      modo: benchmark.modo,
      inferencia_real: benchmark.inferencia_real,
      ms_por_frame_medido: ms,
      ram_pico_mb_medido: benchmark.ram_pico_mb_medido ?? null,
      frames_viables_en_presupuesto: benchmark.frames_viables_en_presupuesto ?? null,
    } : null,
    decision: {
      seis_planos_viables_en_cpu: viable6,
      horas_estimadas_6_planos: horasNecesarias6,
      inferencia_real: inferenciaReal,
      modo_entrega: !inferenciaReal || viable6 === false
        ? 'storyboard_concept_frames_y_paquete_gpu'
        : (viable6 === true ? 'render_cpu_completo' : 'pendiente_de_benchmark'),
      razon: !inferenciaReal
        ? `El benchmark midió ${modo} (composición de concept frames), no inferencia: no se finge render neuronal en CPU.`
        : (viable6 === false
          ? `6 planos requerirían ${horasNecesarias6} h > ${horas} h disponibles.`
          : (viable6 === true ? 'Inferencia CPU medida dentro del presupuesto de 12 h.' : 'Ejecuta python/cpu_benchmark.py primero.')),
    },
    etapas: [
      { id: 1, nombre: 'Ideación y contrato MoA', agente: 'Guionista + Director de Arte + Auditor Técnico',
        entrada: 'brief', salida: 'guion_produccion.json', estado: 'listo',
        comando: 'python3 python/pipeline.py --brief data/brief_demo.json --out guion_produccion.json' },
      { id: 2, nombre: 'Benchmark CPU de 1 frame', agente: 'Auditor Técnico',
        entrada: 'hardware real', salida: 'data/cpu_benchmark.json', estado: 'listo',
        comando: 'python3 python/cpu_benchmark.py --engine-cmd "" --out data/cpu_benchmark.json' },
      { id: 3, nombre: 'Gate de viabilidad 12 h', agente: 'Auditor Técnico',
        entrada: 'data/cpu_benchmark.json', salida: 'decision', estado: 'listo',
        regla: '6 * 226 * ms_por_frame <= 12 * 3600 * 1000' },
      { id: 4, nombre: 'Render CPU o concept frames', agente: 'Director de Arte + Diseñador Sonoro',
        entrada: 'guion_produccion.json + decision', salida: 'data/demo/romero_en_ruinas_demo.mp4', estado: 'listo',
        comando: 'python3 scripts/build_demo_film.py --contract guion_produccion.json --out data/demo/romero_en_ruinas_demo.mp4' },
      { id: 5, nombre: 'Telemetría estimado vs medido', agente: 'Auditor Técnico',
        entrada: 'mediciones CPU reales', salida: 'data/colab_real/guion_produccion.telemetria.jsonl', estado: 'listo',
        comando: 'python3 scripts/receive_telemetry.py --inputs data/colab_real' },
      { id: 6, nombre: 'Paquete de entrega GPU + Vigía', agente: 'Auditor Técnico',
        entrada: 'contrato + prompts + semillas', salida: 'GPU-ready', estado: 'listo',
        comando: 'bash scripts/kaggle-env.sh node scripts/watchdog.mjs --interval-sec 300 --max-hours 12' },
    ],
    vigia_gpu: { archivo: 'src/watchdog.js', cli: 'scripts/watchdog.mjs',
      estado: 'data/watchdog.json', fuente: 'kaggle_api' },
    recursos_externos: {
      github_actions: 'https://github.com/MOVIECR/HOLYai0wood/actions (CPU + puente Kaggle)',
      hugging_face: 'ZeroGPU/Spaces requiere token HF propio; sin token no se inventa acceso',
    },
  };
}
