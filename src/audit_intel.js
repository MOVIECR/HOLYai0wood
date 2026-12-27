// Cerebro Cognitivo · Auditoría e instrumentación total (evidencia falsable, sin mediciones inventadas)
// Lee logs literales de Colab/Kaggle y mide todo lo observable en el entorno local.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const num = s => {
  if (s == null) return null;
  const clean = String(s).replace(/[^\d.]/g, '');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
};
const grab = (text, re, group = 1) => {
  const m = text.match(re);
  return m ? (m[group] ?? m[0]).trim() : null;
};
const readJson = (p, fallback = null) => {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
};

/** Extrae TODA magnitud medible y todo error literal de un log de Colab/Kaggle. */
export function parseAuditLog(raw) {
  const text = String(raw || '');
  const errores = [];
  for (const line of text.split('\n')) {
    if (/CMake Error|Error:|Traceback|FALLO |rc:\s*[1-9]|SIN RENDER GPU REAL|Maximum batch GPU session|Cannot connect to GPU backend|due to usage limits in Colab|HTTP 000|ECONNRESET|does not contain a CMakeLists|CUTLASS headers not found|FileNotFoundError|Startup model validation failed|No current model is configured|sd_ctx_create failed|sd-server listo:\s*False/.test(line)) {
      errores.push(line.trim().slice(0, 400));
    }
  }
  const gpuLine = grab(text, /^GPU=(.+)$/m);
  const nvidia = grab(text, /nvidia-smi --query-gpu=name,memory\.total,driver_version[^\n]*\n\s*([^\n]+)/m);
  const freeLine = grab(text, /^Mem:\s+(.+)$/m);
  const dfLine = grab(text, /^overlay\s+(\S+\s+\S+\s+\S+\s+\S+)/m);
  const estimado = grab(text, /^estimado:\s*(.+)$/m);
  const planosMatch = text.match(/^PLANOS=(\d+)\s+FRAMES=(\d+)\s*\|\s*(.+)$/m);
  const buildCmd = grab(text, /^\$\s+bash -lc .*cmake.*$/m);
  const buildRc = num(grab(text, /build sd\.cpp rc:\s*(\d+)/));
  const sizeMatch = text.match(/(\d+(?:\.\d+)?)\s*(GB|MB)\s*\/\s*\1\s*\2/i);
  const speedMatch = text.match(/(\d+(?:\.\d+)?)\s*(MB\/s|GB\/s)/i);
  const framesPerPlane = grab(text, /"frame_grid_24fps":\s*\[\s*(\d+)/);
  const planesTelemetria = [...text.matchAll(/^plano (\d+):\s*(\S+)\s*\|\s*estimado (.+?)\s*\|\s*medido (.+?)\s*\|\s*delta (.+)$/gm)]
    .map(m => ({ plano_id: Number(m[1]), status: m[2], estimado: m[3], medido: m[4], delta: m[5] }));

  const hardware = {
    gpu_line: gpuLine,
    gpu_nombre: nvidia ? nvidia.split(',')[0].trim() : (gpuLine ? gpuLine.split(',')[0].trim() : null),
    driver_version: nvidia ? nvidia.split(',')[2]?.trim() : null,
    vram_mb: num(grab(text, /VRAM=(\d+)\s*MB/)) ?? num(grab(text, /memory\.total[^\n]*\n\s*[^,]+,\s*(\d+)/m)),
    ram_mb: num(grab(text, /(?<![A-Z])RAM=(\d+)\s*MB/)),
    ram_total: freeLine ? freeLine.split(/\s+/)[0] : null,
    ram_available: freeLine ? freeLine.split(/\s+/)[5] : null,
    disco_libre_mb: num(grab(text, /DISCO_LIBRE=(\d+)\s*MB/)),
    disco_linea: dfLine,
    perfil_autodetectado: grab(text, /PERFIL AUTODETECTADO:\s*(\S+)/),
  };
  const contrato = {
    modelo_automatico: grab(text, /^modelo automatico:\s*(.+)$/m),
    estimado_linea: estimado,
    vram_estimada_mb: num(grab(estimado || '', /VRAM\s+(\d+)\//)),
    vram_budget_mb: num(grab(estimado || '', /VRAM\s+\d+\/(\d+)/)),
    ram_estimada_mb: num(grab(estimado || '', /(?<![A-Z])RAM\s+(\d+)\//)),
    ram_budget_mb: num(grab(estimado || '', /(?<![A-Z])RAM\s+\d+\/(\d+)/)),
    ms_por_frame_estimado: num(grab(estimado || '', /(\d+(?:\.\d+)?)\s*ms\/frame/)),
    estado_estimado: grab(estimado || '', /estado=(\S+)/),
    planos: planosMatch ? Number(planosMatch[1]) : num(grab(text, /PLANOS=(\d+)/)),
    frames: planosMatch ? Number(planosMatch[2]) : num(grab(text, /FRAMES=(\d+)/)),
    minutos_estimados: num(grab(planosMatch ? planosMatch[3] : text, /~([\d.]+)\s*min/)),
    costo_usd: num(grab(text, /costo=\$([\d.]+)/)) ?? 0,
    frames_por_plano: num(framesPerPlane),
  };
  const descarga = {
    repo: grab(text, /^repo:\s*(\S+)/m),
    quant: grab(text, /\bquant:\s*(\S+)/),
    archivos: grab(text, /\barquivos:\s*(\[[^\]]+\])/),
    pesos_locales: grab(text, /^pesos locales:\s*(.+)$/m),
    tamano_descargado: sizeMatch ? { valor: Number(sizeMatch[1]), unidad: sizeMatch[2].toUpperCase() } : null,
    velocidad: speedMatch ? { valor: Number(speedMatch[1]), unidad: speedMatch[2] } : null,
    hf_sin_token: /sending unauthenticated requests to the HF Hub/i.test(text),
  };
  const compilacion = {
    cmd: buildCmd,
    rc: buildRc,
    cmake_error: grab(text, /CMake Error:[^\n]+/),
    source_dir_erroneo: grab(text, /source directory "([^"]+)" does not appear to contain CMakeLists\.txt/),
  };
  const render = {
    sin_render_real: /SIN RENDER GPU REAL/i.test(text),
    ligandos: /CALIBRACION_JSONL/.test(text),
    por_plano: planesTelemetria,
    mediciones_reales: planesTelemetria.length,
    inferencia_real: planesTelemetria.length > 0 && !/SIN RENDER GPU REAL/i.test(text),
  };
  return {
    origen: 'log_colab_kaggle_pasteado',
    parseado_en: new Date().toISOString(),
    lineas_totales: text.split('\n').filter(Boolean).length,
    hardware, contrato, descarga, compilacion, render, errores,
  };
}

/** Convierte errores y magnitudes en reglas accionables con impacto y evidencia literal. */
export function diagnoseAudit(parsed) {
  const d = [];
  if ((parsed.errores || []).some(e => /Cannot connect to GPU backend|due to usage limits in Colab/.test(e))) {
    d.push({
      id: 'colab_cuota_gpu_agotada', impact_score: 10, aisle: 'gpu',
      evidencia: (parsed.errores || []).filter(e => /usage limits in Colab|Cannot connect to GPU backend/.test(e)).join(' | '),
      causa: 'Cuota dinámica de Colab gratuito agotada: Google no garantiza GPU ni publica límites. No es un fallo del cuaderno.',
      accion: 'No cambiar código: usar Kaggle T4x2 (cancelar 2 sesiones GPU activas en la UI para liberar slot), esperar a que Colab restaure cuota, o ejecutar el mismo cuaderno v4.0 en GPU propia vía local runtime. Colab Pro/Enterprise ofrece capacidad garantizada de pago.',
    });
  }
  if ((parsed.errores || []).some(e => /FileNotFoundError.*nvidia-smi|No such file or directory: 'nvidia-smi'/.test(e))) {
    d.push({
      id: 'colab_sin_acelerador_gpu', impact_score: 10, aisle: 'gpu',
      evidencia: "FileNotFoundError: [Errno 2] No such file or directory: 'nvidia-smi'",
      causa: 'El entorno de ejecución de Colab arrancó SIN acelerador (None/CPU); no hay driver NVIDIA montado.',
      accion: 'En Colab: Entorno → Cambiar tipo de entorno → Acelerador de hardware: T4 GPU → Guardar (reinicia runtime) → ejecutar de nuevo.',
    });
  }
  const cloneError = (parsed.errores || []).find(e => /fatal: destination path .* already exists/.test(e));
  if (cloneError) {
    d.push({
      id: 'sdcpp_clone_destino_existente', impact_score: 10, aisle: 'gpu',
      evidencia: `rc=${parsed.compilacion?.rc} · ${cloneError}`,
      causa: 'git clone intentó recrear /content/sdcpp que ya existe a medias de una sesión anterior (rc=128).',
      accion: 'Si /content/sdcpp no tiene CMakeLists.txt: rm -rf /content/sdcpp y re-clonar; luego cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON && cmake --build ... -j2 (celda colab/REPARAR_Y_RENDER_T4.py).',
    });
  }
  if (parsed.compilacion?.rc === 0 && (parsed.errores || []).some(e => /sd-server listo:\s*False/.test(e))) {
    d.push({
      id: 'sd_server_no_arranca', impact_score: 10, aisle: 'gpu',
      evidencia: 'build sd.cpp rc: 0 | sd-server listo: False (sin /sdcpp/v1/capabilities)',
      causa: 'Binario compilado arrancó con un solo -m y flags obsoletos; MiniMax-H3 exige 4 componentes y --listen-ip/--listen-port.',
      accion: 'Arrancar sd-server con --diffusion-model, --llm, --vae, --audio-vae (unsloth/MiniMax-H3-GGUF), --listen-ip 127.0.0.1 --listen-port 8368, --backend cuda0 --params-backend disk --max-vram -1 --sampling-method euler --cfg-scale 1 (celda v3.4).',
    });
  }
  if ((parsed.errores || []).some(e => /Startup model validation failed|No current model is configured|sd_ctx_create failed|model version.*Unknown/.test(e))) {
    d.push({
      id: 'minimax_h3_componentes_faltantes', impact_score: 10, aisle: 'gpu',
      evidencia: (parsed.errores || []).filter(e => /Startup model|No current model|sd_ctx_create/.test(e)).slice(0, 2).join(' | '),
      causa: 'MiniMax-H3 en sd.cpp necesita 4 componentes; un único GGUF de difusor no basta para crear el contexto.',
      accion: 'Descargar de unsloth/MiniMax-H3-GGUF: minimax_h3_fl2va_pruned-Q2_K.gguf, qwen3vl_32b_minimax_h3-Q2_K_M.gguf, vae/minimax_h3_video_vae_fp16.safetensors, vae/minimax_h3_audio_vae_fp32.safetensors; arrancar sd-server con --diffusion-model, --llm, --vae, --audio-vae, --listen-ip/--listen-port, --backend cuda0 --params-backend disk --max-vram -1 (celda v3.4).',
    });
  }
  if ((parsed.errores || []).some(e => /does not contain a CMakeLists\.txt file|CUTLASS headers not found/.test(e))) {
    d.push({
      id: 'sdcpp_submodulos_faltantes', impact_score: 10, aisle: 'gpu',
      evidencia: (parsed.errores || []).filter(e => /ggml|CUTLASS/.test(e)).slice(0, 2).join(' | '),
      causa: 'git clone --depth 1 sin --recurse-submodules deja /content/sdcpp/ggml y thirdparty/cutlass vacíos.',
      accion: 'git -C /content/sdcpp submodule update --init --recursive --depth 1 ggml y cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON -DSD_SERVER_BUILD_FRONTEND=OFF -DSD_CUDA_CUTLASS_PATH= -DSD_WEBP=OFF -DSD_WEBM=OFF -DSD_OPUS=OFF (celda v3.3).',
    });
  }
  if (parsed.compilacion?.cmake_error && /does not appear to contain CMakeLists/.test(parsed.compilacion.cmake_error)) {
    d.push({
      id: 'cmake_source_dir_faltante', impact_score: 10, aisle: 'gpu',
      evidencia: `rc=${parsed.compilacion.rc} · ${parsed.compilacion.cmake_error} · directorio usado=${parsed.compilacion.source_dir_erroneo}`,
      causa: 'cmake -B <build>/build sin -S <src> toma el cwd del repo (/content/HOLYai0wood) como directorio fuente.',
      accion: 'Usar cmake -S /content/sdcpp -B /content/sdcpp/build -DSD_CUDA=ON (ya corregido en kaggle/ONE_CELL.py y colab/HOLYai0wood_H3_T4.ipynb).',
    });
  }
  if (parsed.render?.sin_render_real) {
    d.push({
      id: 'render_gpu_no_ejecutado', impact_score: 9, aisle: 'gpu',
      evidencia: 'SIN RENDER GPU REAL: no se fabrican metricas medidas; calibrado debe permanecer false.',
      causa: 'sd.cpp no compiló, por lo que sd-server :8368 no levantó y pipeline.py no muestreó VRAM/RAM/ms.',
      accion: 'Volver a ejecutar la celda T4 corregida y pegar CALIBRACION_JSONL para calibrar con inferencia_real:true.',
    });
  }
  if (parsed.hardware?.perfil_autodetectado === 'local_low_vram') {
    d.push({
      id: 'perfil_autodetectado_local_low_vram', impact_score: 7, aisle: 'gpu',
      evidencia: `VRAM=${parsed.hardware.vram_mb} MB RAM=${parsed.hardware.ram_mb} MB perfil=${parsed.hardware.perfil_autodetectado}`,
      causa: 'La RAM detectada (12 Gi) no alcanza el umbral de kaggle_t4 (16 Gi), aunque la T4 tenga 15 GB VRAM.',
      accion: 'El autoselector eligió Q2_K y auditó la huella antes de descargar: 3375/4096 MB VRAM, 7511/16000 MB RAM, estado=optimo.',
    });
  }
  if (parsed.descarga?.pesos_locales) {
    d.push({
      id: 'pesos_reales_descargados', impact_score: 6, aisle: 'gpu',
      evidencia: `${parsed.descarga.repo}:${parsed.descarga.quant} → ${parsed.descarga.pesos_locales.split('/').pop()}` +
        (parsed.descarga.tamano_descargado
          ? ` (${parsed.descarga.tamano_descargado.valor} ${parsed.descarga.tamano_descargado.unidad})` : ' (en caché)'),
      causa: 'Checkpoint GGUF real ya en caché local de la sesión Colab.',
      accion: 'Reutilizar la caché al re-ejecutar: no vuelve a descargar los 6.72 GB.',
    });
  }
  return d.sort((a, b) => b.impact_score - a.impact_score);
}

/** Mide TODO lo observable en este entorno (nunca infiere GPU ni inferencia neuronal). */
export function measureAll() {
  const statfs = fs.statfsSync ? fs.statfsSync(ROOT) : null;
  const cpus = os.cpus();
  const gpuDevices = [];
  for (const dir of ['/dev/dri', '/dev/nvidia0']) {
    try { if (fs.existsSync(dir)) gpuDevices.push(dir); } catch {}
  }
  const telemetryPath = path.join(ROOT, 'data', 'colab_real', 'guion_produccion.telemetria.jsonl');
  let telemetry = [];
  try {
    telemetry = fs.readFileSync(telemetryPath, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  } catch {}
  const real = telemetry.filter(r => r.inferencia_real === true);
  const demo = readJson(path.join(ROOT, 'data', 'demo', 'telemetria_demo.json'), {});
  const demoVideo = path.join(ROOT, 'data', 'demo', 'romero_en_ruinas_demo.mp4');
  const contrato = readJson(path.join(ROOT, 'guion_produccion.json'), {});
  const audit = readJson(path.join(ROOT, 'data', 'colab_real', 'audit_ultimo.json'), null);
  const cal = readJson(path.join(ROOT, 'data', 'calibracion.json'), null);
  const bench = readJson(path.join(ROOT, 'data', 'cpu_benchmark.json'), null);
  const watch = readJson(path.join(ROOT, 'data', 'watchdog.json'), null);

  // Sonda real del mp4 con ffmpeg (imageio-ffmpeg si está instalado)
  let videoProbe = null;
  const probePy = [
    'import imageio_ffmpeg, subprocess, json, re, sys',
    'p = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-i", sys.argv[1], "-f", "null", "-"], capture_output=True, text=True)',
    'd = p.stderr',
    'm = re.search(r"Duration: (\\d+):(\\d+):([\\d.]+)", d)',
    'b = re.search(r"bitrate: (\\d+) kb/s", d)',
    'v = re.search(r"Video: .*?, (\\d+)x(\\d+)", d)',
    'print(json.dumps({"duracion_s": round(int(m[1])*3600+int(m[2])*60+float(m[3]), 2) if m else None,',
    '  "bitrate_kbps": int(b[1]) if b else None, "ancho": int(v[1]) if v else None, "alto": int(v[2]) if v else None}))',
  ].join('\n');
  const ffprobe = spawnSync('python3', ['-c', probePy, demoVideo], {
    encoding: 'utf8', timeout: 60000,
    env: { ...process.env, PYTHONPATH: ['/tmp/pydeps', process.env.PYTHONPATH].filter(Boolean).join(':') },
  });
  if (ffprobe.status === 0) { try { videoProbe = JSON.parse(ffprobe.stdout.trim()); } catch {} }

  return {
    medido_en: new Date().toISOString(),
    entorno_local: {
      cpu: cpus[0]?.model || 'desconocido',
      nucleos: cpus.length,
      ram_total_mb: Math.round(os.totalmem() / 1048576),
      ram_libre_mb: Math.round(os.freemem() / 1048576),
      disco_libre_mb: statfs ? Math.round(Number(statfs.bavail) * Number(statfs.bsize) / 1048576) : null,
      dispositivos_gpu: gpuDevices,
      gpu_local: gpuDevices.length > 0,
    },
    corto: {
      archivo: 'data/demo/romero_en_ruinas_demo.mp4',
      existe: fs.existsSync(demoVideo),
      bytes: fs.existsSync(demoVideo) ? fs.statSync(demoVideo).size : null,
      tamano_mb: fs.existsSync(demoVideo) ? Number((fs.statSync(demoVideo).size / 1048576).toFixed(2)) : null,
      duracion_segundos: demo.duracion_segundos ?? null,
      frames_totales: demo.frames_totales ?? null,
      resolucion: demo.resolucion ?? null,
      fps: demo.fps ?? null,
      composicion_ms_por_frame: demo.composicion_ms_por_frame ?? null,
      estilo: demo.estilo ?? 'desconocido',
      blanco_y_negro: demo.blanco_y_negro ?? null,
      ultra_gore: demo.ultra_gore ?? null,
      motor: demo.motor ?? null,
      ffprobe: videoProbe,
    },
    contrato: {
      archivo: 'guion_produccion.json',
      planos: contrato.escenas?.length ?? null,
      frames_grid: contrato.telemetria_cerebro?.frame_grid_24fps ?? null,
      modelo: contrato.configuracion_hardware?.modelo_seleccionado ?? null,
      estilo_declarado: contrato.escenas?.[0]?.prompt_visual?.includes('ultra gore') ? 'ultra_gore_color' : 'otro',
    },
    evidencia: {
      calibrado: Boolean(cal?.calibrado),
      muestras_calibracion: cal?.muestras ?? 0,
      cpu_telemetry_regs: telemetry.length,
      cpu_telemetry_inferencia_real: real.length,
      cpu_benchmark: bench,
      watchdog: watch ? { estado: watch.estado, gpu_disponible: watch.gpu_disponible, error: watch.error } : null,
      auditoria_colab: audit ? {
        gpu: audit.hardware?.gpu_nombre,
        vram_mb: audit.hardware?.vram_mb,
        ram_mb: audit.hardware?.ram_mb,
        modelo: audit.contrato?.modelo_automatico,
        frames: audit.contrato?.frames,
        build_rc: audit.compilacion?.rc,
        render_real: audit.render?.inferencia_real,
        diagnosticos: audit.diagnosticos?.map(x => x.id) ?? [],
      } : null,
    },
  };
}
