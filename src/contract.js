/**
 * Contrato JSON unificado `guion_produccion.json` + auditoría de viabilidad.
 * Todo módulo (Groq, Cerebro, investigación, render) lee y escribe este esquema.
 */

import { estimateFootprint, autoSelectModel, DEPLOYMENT_PROFILES } from './profiles.js';
import { alignH3Frames } from './recipes.js';

export const CONTRACT_VERSION = '1.0';

export function buildContractTemplate(brief = {}) {
  const profile = DEPLOYMENT_PROFILES.find(p => p.id === brief.perfil) || DEPLOYMENT_PROFILES[0];
  const pasos = Number(brief.pasos_inferencia || profile.pasos);
  const usarLightVae = brief.usar_light_vae !== false && Boolean(profile.usarLightVae);
  let modelo = brief.modelo || profile.modelo;
  if (!brief.modelo && estimateFootprint(profile.id, modelo, { usarLightVae, pasos }).estado !== 'optimo') {
    modelo = autoSelectModel(profile.id, { usarLightVae, pasos })?.model.id || modelo;
  }
  return {
    proyecto_id: String(brief.proyecto_id || brief.title || 'holyai0wood_proyecto').trim().replace(/\s+/g, '_').toLowerCase(),
    telemetria_cerebro: {
      estado_sistema: 'optimo',
      herramientas_descubiertas: [],
      presupuesto_usado_usd: 0.0,
    },
    configuracion_hardware: {
      perfil: profile.id,
      modelo_seleccionado: modelo,
      pasos_inferencia: pasos,
      usar_light_vae: usarLightVae,
    },
    escenas: [],
  };
}

export function buildGroqMessages(brief) {
  const template = buildContractTemplate(brief);
  const system = `Eres el Guionista Técnico de HOLYai0wood, un estudio de producción audiovisual automatizada.
Devuelve EXCLUSIVAMENTE un objeto JSON válido (sin markdown, sin comentarios) con este esquema exacto:
{
  "proyecto_id": "string",
  "telemetria_cerebro": {"estado_sistema": "optimo", "herramientas_descubiertas": [], "presupuesto_usado_usd": 0.0},
  "configuracion_hardware": {"perfil": "kaggle_t4|local_low_vram|hf_zerogpu|local_high_vram", "modelo_seleccionado": "string", "pasos_inferencia": 8, "usar_light_vae": true},
  "escenas": [
    {"plano_id": 1, "duracion_segundos": 10, "prompt_visual": "cámara, iluminación, acción, atmósfera",
     "dialogo_audio": {"idioma": "es", "texto": "", "tono": "tenso|susurro|urgente|ambiente"},
     "estado_markov": {"iluminacion": "nocturna_fria", "continuidad_sujeto": "descripcion_fija_del_sujeto"}}
  ]
}
Reglas: 4 a 12 planos; 5 a 15 s por plano; conserva estrictamente personaje, vestuario, iluminación y semilla entre planos coherentes; prompt_visual en español técnico y conciso; dialogo_audio.texto vacío si el usuario no pidió diálogo; presupuesto_usado_usd siempre 0.0.`;
  const user = `Brief del proyecto:
Título: ${brief.title || 'Sin título'}
Género / estilo: ${brief.genre || 'cinematográfico'}
Idioma: ${brief.language || 'es'}
Sinopsis: ${brief.synopsis || brief.prompt || '(sin sinopsis)'}
Tono: ${brief.tone || 'dramático'}
Ubicación/continuidad: ${brief.continuity || '(definir coherencia entre planos)'}
Número de planos: ${brief.numScenes || 6}
Duración objetivo por plano (s): ${brief.clipSeconds || 10}
Hardware: ${template.configuracion_hardware.perfil}
Responde solo con el JSON del contrato.`;
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

/** Guionista determinista local ($0, sin API key) con el mismo contrato. */
export function localScreenplay(brief = {}) {
  const contract = buildContractTemplate(brief);
  const rawScenes = Array.isArray(brief.scenes) && brief.scenes.length
    ? brief.scenes
    : String(brief.synopsis || brief.prompt || '').split(/[.!?\n]+/).map(s => s.trim()).filter(Boolean);
  const count = Math.max(1, Math.min(12, Number(brief.numScenes) || rawScenes.length || 4));
  const clip = Math.max(5, Math.min(15, Number(brief.clipSeconds) || 10));
  const tone = brief.tone || 'dramatico';
  const subject = brief.continuity || brief.subject || 'sujeto_principal';
  const lighting = brief.lighting || 'nocturna_fria';
  const frames = alignH3Frames(Math.round(clip * 24));

  contract.escenas = Array.from({ length: count }, (_, i) => {
    const base = rawScenes[i] || rawScenes[0] || brief.title || 'plano narrativo';
    return {
      plano_id: i + 1,
      duracion_segundos: Number((frames / 24).toFixed(2)),
      prompt_visual: `${base}, plano ${i + 1} de ${count}, cámara continua 24 fps, iluminación ${lighting}, coherencia de personaje ${subject}, estilo ${brief.genre || 'cinematográfico'}, tono ${tone}`,
      dialogo_audio: {
        idioma: brief.language || 'es',
        texto: Array.isArray(brief.dialogue) ? (brief.dialogue[i] || '') : (brief.dialogue || ''),
        tono: tone,
      },
      estado_markov: {
        iluminacion: lighting,
        continuidad_sujeto: subject,
      },
    };
  });
  contract.telemetria_cerebro.herramientas_descubiertas = ['guionista_local:0.0'];
  return contract;
}

/** Extrae el primer objeto JSON de una respuesta de LLM tolerando fences. */
export function parseGroqJson(text) {
  if (typeof text !== 'string') throw new Error('Respuesta de Groq vacía');
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Groq no devolvió un objeto JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** Valida el contrato y añade auditoría de viabilidad + métricas por iteración. */
export function validateContract(input) {
  const errors = [];
  const warnings = [];
  const c = input && typeof input === 'object' ? input : {};

  if (typeof c.proyecto_id !== 'string' || !c.proyecto_id.trim()) {
    errors.push('proyecto_id debe ser un string no vacío');
  }
  const t = c.telemetria_cerebro || {};
  if (!['optimo', 'alerta_memoria', 'actualizando_repos'].includes(t.estado_sistema)) {
    errors.push('telemetria_cerebro.estado_sistema inválido');
  }
  if (Number(t.presupuesto_usado_usd || 0) !== 0) {
    errors.push('presupuesto_usado_usd debe ser 0.0 (viabilidad $0)');
  }
  const h = c.configuracion_hardware || {};
  if (!DEPLOYMENT_PROFILES.some(p => p.id === h.perfil)) {
    errors.push('configuracion_hardware.perfil desconocido');
  }
  if (!Number.isFinite(Number(h.pasos_inferencia)) || Number(h.pasos_inferencia) < 1 || Number(h.pasos_inferencia) > 60) {
    errors.push('pasos_inferencia debe estar entre 1 y 60');
  }
  if (!Array.isArray(c.escenas) || !c.escenas.length) {
    errors.push('escenas debe ser un array con al menos un plano');
  } else {
    c.escenas.forEach((s, i) => {
      if (!Number.isInteger(Number(s.plano_id))) errors.push(`escenas[${i}].plano_id debe ser entero`);
      if (!(Number(s.duracion_segundos) > 0 && Number(s.duracion_segundos) <= 20)) {
        errors.push(`escenas[${i}].duracion_segundos debe estar en (0, 20]`);
      }
      if (typeof s.prompt_visual !== 'string' || !s.prompt_visual.trim()) {
        errors.push(`escenas[${i}].prompt_visual vacío`);
      }
      if (!s.dialogo_audio || typeof s.dialogo_audio !== 'object') {
        errors.push(`escenas[${i}].dialogo_audio ausente`);
      } else if (!['tenso', 'susurro', 'urgente', 'ambiente'].includes(s.dialogo_audio.tono)) {
        warnings.push(`escenas[${i}].dialogo_audio.tono no está en la enumeración sugerida`);
      }
      if (!s.estado_markov || !s.estado_markov.iluminacion || !s.estado_markov.continuidad_sujeto) {
        errors.push(`escenas[${i}].estado_markov incompleto`);
      }
      if (Number(s.duracion_segundos) > 15) {
        warnings.push(`escenas[${i}] supera 15 s: se recomienda dividir para coherencia H3`);
      }
    });
  }

  const footprint = estimateFootprint(h.perfil, h.modelo_seleccionado, {
    usarLightVae: h.usar_light_vae,
    pasos: h.pasos_inferencia,
  });
  if (!footprint.computeCompatible) {
    warnings.push('El modelo requiere una generación de GPU incompatible con el perfil asignado');
  }
  if (footprint.vramPeakMb > footprint.vramBudgetMb || footprint.ramPeakMb > footprint.ramBudgetMb) {
    warnings.push(`Pico estimado supera el presupuesto de memoria (VRAM ${footprint.vramPeakMb}/${footprint.vramBudgetMb} MB, RAM ${footprint.ramPeakMb}/${footprint.ramBudgetMb} MB)`);
  }
  const framesPerScene = (c.escenas || []).map(s => alignH3Frames(Math.round(Number(s.duracion_segundos || 10) * 24)));
  const totalFrames = framesPerScene.reduce((a, b) => a + b, 0);
  const metrics = {
    ...footprint,
    frameGrid24fps: framesPerScene,
    totalFrames,
    estimatedRenderMs: totalFrames * footprint.msPerFrame,
    estimatedRenderMinutes: Number((totalFrames * footprint.msPerFrame / 60000).toFixed(2)),
    presupuesto_usado_usd: 0.0,
  };

  return { valid: errors.length === 0, errors, warnings, metrics, contract: c };
}
