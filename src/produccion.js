// Estado de producción «Pura vida, maldita muerte» para HOLYai0wood Studio.
// Sin dependencias: inventaria keyframes/guiones/videos del repo, normaliza
// los runs de GitHub Actions (Modal/Kaggle) con ETA honesta y costo estimado,
// y publica el casting + modelos en paralelo + estado del bot por turnos.
import fs from 'node:fs';
import path from 'node:path';
import { resumenDirector } from './director.js';

export const CAST_PURA_VIDA = [
  {
    nombre: 'Rome (el usuario)',
    rol: 'Protagonista absoluto',
    nota: 'Rostro real de sus fotos de referencia, abrigo gótico negro de cuero repujado y machete. Frío, seco, con corazón: el héroe que cobra la cuenta del fin del mundo.',
  },
  {
    nombre: 'Doña María, la dueña de la soda',
    rol: 'MILF tica, reina de la cocina',
    nota: 'Hermosa, cálida y mandona: blusa roja, aretes de oro y cuchillo de cocina junto al casado humeante. Ella decide quién come y quién sale corriendo.',
  },
  {
    nombre: 'Zombis femeninas',
    rol: 'Sexy y podridas al mismo tiempo',
    nota: 'Glamour roto bajo la lluvia: vestido negro hecho trizas, piel pálida y mojada, maquillaje de terror cinematográfico. Bellas hasta en la pudrición (kf09, kf12).',
  },
  {
    nombre: 'Contingente gótico femenino',
    rol: 'Hermosas y guerreras',
    nota: 'Modelos ticas góticas con presencia de editorial: defienden la soda y el cafetal con Rome al amanecer (kf05).',
  },
  {
    nombre: 'La horda',
    rol: 'La presa eterna',
    nota: 'Decenas caminando en círculos en la neblina como en presa un viernes: sin saber para dónde van. Gore a todo color, sin blanco y negro, al máximo que el sistema permita.',
  },
];

export const MODELOS_PARALELO = [
  {
    nombre: 'MiniMax-H3 GGUF Q4_K_M · sd.cpp 1352',
    donde: 'Modal A100-80GB',
    resolucion: '1344×768 · 141 frames · 28 pasos',
    estado: 'activo · master',
    nota: 'FL2VA imagen→video desde keyframes. Máxima potencia por defecto; precio oficial $0.000747/s.',
  },
  {
    nombre: 'MiniMax-H3 GGUF Q4_K_M · sd.cpp',
    donde: 'Kaggle T4×2',
    resolucion: '768×448 · 56 frames · 28 pasos',
    estado: 'activo · paralelo',
    nota: 'La cola del bot despacha un plano a la vez cuando hay slot GPU. $0 de bolsillo por cuota.',
  },
  {
    nombre: 'MiniMax-H3 GGUF Q2_K_M',
    donde: 'Kaggle T4×2 (prueba)',
    resolucion: '768×448 · 56 frames',
    estado: 'en cola de pruebas',
    nota: 'Más liviano y rápido: candidato para cubrir muchos planos mientras el Q4_K_M hace los masters.',
  },
  {
    nombre: 'VAE fp16 completo, sin tiling',
    donde: 'Modal A100-80GB (diagnóstico)',
    resolucion: '1344×768',
    estado: 'diagnóstico A/B',
    nota: 'Si la textura pictórica persiste, se prueba decode completo contra el tiled/light actual.',
  },
  {
    nombre: 'flow_shift FL2VA = 1 (euler/discrete, 28 pasos)',
    donde: 'Modal A100-80GB (diagnóstico)',
    resolucion: '1344×768',
    estado: 'diagnóstico A/B',
    nota: 'El shift 12 es de texto→video; en imagen→video se compara contra shift 1 para respetar más el keyframe.',
  },
  {
    nombre: 'Fábrica de keyframes hiperrealistas',
    donde: 'Agente de imagen + referencias de Rome',
    resolucion: '2048×1152 → 1344×768 / 768×448',
    estado: 'activo',
    nota: 'Prompts EN cortos cinematográficos: el keyframe manda y el motor solo lo anima con movimiento y diálogo.',
  },
];

const META_RUN = {
  modal: {
    titulo: 'Modal A100-80GB',
    detalle: 'i2v FL2VA · 1344×768 · 141 frames · 28 pasos',
    ventanaTotalMin: [18, 40],
    precioUsdS: 0.000747,
  },
  kaggle: {
    titulo: 'Kaggle T4×2',
    detalle: 'i2v FL2VA · 768×448 · 56 frames · 28 pasos',
    ventanaTotalMin: [45, 150],
    precioUsdS: 0,
  },
};

function leerJson(ruta, fallback) {
  try {
    return JSON.parse(fs.readFileSync(ruta, 'utf8'));
  } catch {
    return fallback;
  }
}

function listar(dir, regex) {
  try {
    return fs.readdirSync(dir)
      .filter((nombre) => regex.test(nombre))
      .sort()
      .map((nombre) => {
        const full = path.join(dir, nombre);
        let bytes = 0;
        let mtime = null;
        try {
          const st = fs.statSync(full);
          bytes = st.size;
          mtime = st.mtime.toISOString();
        } catch { /* best effort */ }
        return { nombre, bytes, mtime };
      });
  } catch {
    return [];
  }
}

function minutosEntre(desdeIso, hastaMs) {
  const t = Date.parse(desdeIso || '');
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round(((hastaMs - t) / 60000) * 10) / 10);
}

export function normalizarRun(run, tipo, nowMs) {
  const meta = META_RUN[tipo] || META_RUN.modal;
  const transcurrido = minutosEntre(run.createdAt, nowMs);
  let eta = null;
  if (run.status === 'completed') eta = [0, 0];
  else if (transcurrido != null) {
    eta = [
      Math.max(0, Math.round(meta.ventanaTotalMin[0] - transcurrido)),
      Math.max(0, Math.round(meta.ventanaTotalMin[1] - transcurrido)),
    ];
  }
  const costo = meta.precioUsdS > 0 && transcurrido != null
    ? Math.round(transcurrido * 60 * meta.precioUsdS * 10000) / 10000
    : 0;
  return {
    tipo,
    titulo: meta.titulo,
    detalle: meta.detalle,
    run_id: run.databaseId ?? null,
    estado: run.status || 'desconocido',
    conclusion: run.conclusion || null,
    url: run.url || null,
    creado_en: run.createdAt || null,
    actualizado_en: run.updatedAt || null,
    transcurrido_min: transcurrido,
    ventana_total_min: meta.ventanaTotalMin,
    eta_restante_min: eta,
    progreso_pct: null, // GitHub no expone el % interno del render: barra indeterminada
    costo_estimado_usd: costo,
  };
}

const VIDEOS = [
  { ruta: ['data', 'demo', 'modal_kf01_anim.mp4'], etiqueta: 'Animación i2v KF01 · la soda con Rome (141 frames)', url: '/api/prueba/video' },
  { ruta: ['data', 'demo', 'pura_vida_corto.mp4'], etiqueta: 'Corto Kaggle · 9 planos (prueba de pipeline)', url: '/api/pura-vida/video' },
  { ruta: ['data', 'demo', 'romero_en_ruinas_demo.mp4'], etiqueta: 'Demo «Romero en ruinas»', url: '/api/demo/video' },
  { ruta: ['data', 'modal_real', 'shot_01.mp4'], etiqueta: 'MP4 crudo del último render Modal', url: null },
];

export function buildProduccionEstado({
  root = process.cwd(),
  now = new Date(),
  runsModal = [],
  runsKaggle = [],
} = {}) {
  const nowMs = now.getTime();
  const cola = leerJson(path.join(root, 'data', 'produccion', 'cola.json'), { items: [] });
  const tituloPara = (kfId) => {
    const hit = (cola.items || []).find(
      (it) => it.id && (kfId === it.id || kfId.startsWith(`${it.id}_`)),
    );
    return hit?.titulo || kfId;
  };

  const keyframes = listar(path.join(root, 'data', 'keyframes'), /_1344\.jpg$/)
    .map((kf) => {
      const id = kf.nombre.replace(/_1344\.jpg$/, '');
      return {
        ...kf,
        id,
        titulo: tituloPara(id),
        url: `/api/produccion/keyframe/${encodeURIComponent(kf.nombre)}`,
      };
    });

  const guiones = listar(root, /^guion_.*\.json$/)
    .map((g) => {
      const data = leerJson(path.join(root, g.nombre), {});
      const escena = (data.escenas || [])[0] || {};
      return {
        archivo: g.nombre,
        proyecto_id: data.proyecto_id || null,
        escenas: (data.escenas || []).length,
        pasos: data.configuracion_hardware?.pasos_inferencia ?? null,
        imagen: escena.imagen || null,
      };
    });

  const producciones = VIDEOS.map((v) => {
    const full = path.join(root, ...v.ruta);
    let bytes = 0;
    let mtime = null;
    try {
      const st = fs.statSync(full);
      bytes = st.size;
      mtime = st.mtime.toISOString();
    } catch { /* no cosechado aún */ }
    return { etiqueta: v.etiqueta, url: v.url, existe: bytes > 0, bytes, mtime };
  });

  const itemsCola = cola.items || [];
  return {
    generado_en: now.toISOString(),
    rama: process.env.HOLY_BRANCH || 'arena/d26a3883-holyai0wood',
    obra: 'Pura vida, maldita muerte',
    lema: 'Cine con corazón, escrito por humanos: Romero × Tarantino × Coppola × Kubrick. Gore a todo color, sin blanco y negro.',
    runs: {
      modal: (runsModal || []).map((r) => normalizarRun(r, 'modal', nowMs)),
      kaggle: (runsKaggle || []).map((r) => normalizarRun(r, 'kaggle', nowMs)),
    },
    producciones,
    keyframes: { total: keyframes.length, items: keyframes },
    guiones,
    cast: CAST_PURA_VIDA,
    modelos: MODELOS_PARALELO,
    director: {
      ...resumenDirector(),
      qc: leerJson(path.join(root, 'data', 'produccion', 'qc.json'), null),
      qcVideo: leerJson(path.join(root, 'data', 'produccion', 'qc_video.json'), null),
      sugerencias: leerJson(path.join(root, 'data', 'produccion', 'sugerencias.json'), null),
    },
    audio: {
      genera_audio: true,
      evidencia: 'modal_kf01_anim.mp4 trae pista AAC estéreo 48 kHz con audio no silencioso (media −17,8 dB, pico −3,6 dB).',
      nota: 'MiniMax-H3 genera audio+video en conjunto. El JSON ya trae dialogo_audio y desde hoy pipeline.py/modal_h3.py lo inyectan al prompt como línea hablada en español; la dicción exacta se valida toma por toma.',
    },
    bot: {
      ventana_cr: cola.ventana_bot_cr || '08:00-18:00 America/Costa_Rica',
      nota: cola.nota || '',
      pendientes: itemsCola.filter((it) => it.estado === 'pendiente').length,
      siguiente: itemsCola.find((it) => it.estado === 'pendiente') || null,
      items: itemsCola,
    },
    costos: {
      modal_a100_usd_s: 0.000747,
      starter_incluido_usd: 30,
      kaggle_usd: 0,
      nota: 'Cuentas claras: Kaggle $0 por cuota; Modal se descuenta del crédito Starter ($30/mes) y el estimado de cada run va en su tarjeta.',
    },
  };
}
