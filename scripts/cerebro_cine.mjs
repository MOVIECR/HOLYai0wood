// Orquesta cinematográfica: Departamento de Fotografía + Ingeniería de Audio.
// Reglas expertas por tipo de escena/personaje que enriquecen cada guion con
// encuadre, lente, luz, voz, ambiente y objetivos de mezcla. Puro código
// declarativo: funciona sin red, sin claves, 24/7 dentro del bot horario.

export const FOTO = {
  retrato_rome: {
    encuadre: 'primer plano extremo → medio',
    lente_mm: 85, temp_k: 3200, apertura: 'f/1.8', profundidad: 'muy corta, fondo cremoso',
    luz: 'ventana lateral amanecer 3200K, relleno cálido bajo',
    movimiento_camara: 'empuje lento 5% en 2.3s, sin pan',
    ratio: '16:9 recorte 864x480 seguro en centro',
  },
  soda_amanecer: {
    encuadre: 'plano medio cerrado',
    lente_mm: 50, temp_k: 3400, apertura: 'f/2.0', profundidad: 'media, vapor visible',
    luz: 'luz de puerta + tungsteno interior, contraste dorado',
    movimiento_camara: 'estático con micro-drift de 2px',
    ratio: '16:9',
  },
  carretera_niebla: {
    encuadre: 'plano general con siluetas',
    lente_mm: 35, temp_k: 5600, apertura: 'f/2.8', profundidad: 'niebla por capas',
    luz: 'amanecer frío tras niebla, siluetas rim',
    movimiento_camara: 'travelling lento hacia el peligro',
    ratio: '16:9',
  },
  horda: {
    encuadre: 'plano general bajo, multitud',
    lente_mm: 24, temp_k: 5800, apertura: 'f/4', profundidad: 'profunda, capas de cuerpos',
    luz: 'contraluz amanecer, polvo en el aire',
    movimiento_camara: 'lento dolly-in, nunca corte seco',
    ratio: '16:9',
  },
  accion: {
    encuadre: 'plano medio a cuerpo entero',
    lente_mm: 28, temp_k: 5600, apertura: 'f/3.2', profundidad: 'media',
    luz: 'exteriores alto contraste, relleno negativo',
    movimiento_camara: 'seguimiento estabilizado, whip-pan solo al golpe',
    ratio: '16:9',
  },
  intimo_dos: {
    encuadre: 'dos personas, contraplano suave',
    lente_mm: 65, temp_k: 3000, apertura: 'f/2.2', profundidad: 'media-corta',
    luz: 'winchester cálido, práctica de soda encendida',
    movimiento_camara: 'estático, respiración de cámara',
    ratio: '16:9',
  },
};

export const AUDIO = {
  voces: {
    rome: { voz: 'masculina grave, seca, centroamericana', tono: 'filosófico y contenido', lufs_objetivo: -16, espacio: 'interior soda con eco corto' },
    dona_maria: { voz: 'femenina madura, fuerte, acento CR', tono: 'autoridad con humor negro', lufs_objetivo: -16, espacio: 'detrás del mostrador, loza cercana' },
    narrador: { voz: 'neutra, documental oscuro', tono: 'profético, pausado', lufs_objetivo: -18, espacio: 'sin reverb, íntima' },
  },
  ambientes: {
    soda: { capas: ['ventilador de techo', 'loza y tazas', 'calle lejana de pueblo', 'cafetalera al fondo'], lufs_objetivo: -20 },
    carretera: { capas: ['niebla sin viento', 'motor apagado', 'grava bajo botas', 'aves que callan'], lufs_objetivo: -21 },
    horda: { capas: ['multitud que mastica en silencio', 'tela mojada', 'respiración irregular'], lufs_objetivo: -19 },
    playa: { capas: ['olas lentas', 'viento en palmas', 'lanchas lejanas'], lufs_objetivo: -20 },
  },
  mezcla: {
    loudness_integrado: '-16 LUFS (web) / -23 LUFS (broadcast-safe)',
    pico_maximo: '-1.5 dBTP',
    rango_dinamico: 'alto: diálogos bajos, golpes de horda con cuerpo',
    regla_oro: 'el silencio antes del golpe vale más que el golpe',
    // EBU R128 en dos pasadas (ffmpeg loudnorm): la 1ª mide, la 2ª normaliza
    // con linear=true para no comprimir. Objetivo web: I=-16, TP=-1.0, LRA=11.
    loudnorm: {
      objetivo: 'I=-16:TP=-1.0:LRA=11',
      pasada1_medicion: 'ffmpeg -i <entrada> -af loudnorm=I=-16:TP=-1.0:LRA=11:print_format=json -f null -',
      pasada2_plantilla: 'loudnorm=I=-16:TP=-1.0:LRA=11:measured_I={input_i}:measured_TP={input_tp}:measured_LRA={input_lra}:measured_thresh={input_thresh}:offset={target_offset}:linear=true',
    },
    // Ducking por sidechain: el ambiente baja ~6 dB cuando entra el diálogo.
    sidechain: {
      origen: 'pista de diálogo', destino: 'ambiente bus/feria/soda', atenuacion_db: -6,
      filtro: 'sidechaincompress=threshold=0.02:ratio=4:attack=10:release=250',
    },
  },
};

const REGLAS = [
  [/horda|alimenta|feeding|swarm/i, ['horda', 'horda']],
  [/carretera|niebla|road|fog|highway/i, ['carretera_niebla', 'carretera']],
  [/accion|pelea|machete|fight|chase/i, ['accion', 'carretera']],
  [/soda|mostrador|counter|dona maria|doña maría/i, ['soda_amanecer', 'soda']],
  [/retrato|rostro|face|rome/i, ['retrato_rome', 'soda']],
  [/playa|beach|mar/i, ['intimo_dos', 'playa']],
];

export function enriquecerGuion(texto = '', sujeto = '') {
  const t = `${texto} ${sujeto}`.toLowerCase();
  for (const [re, [fk, ak]] of REGLAS) {
    if (re.test(t)) {
      return {
        foto: { clave: fk, ...FOTO[fk] },
        audio: {
          voz: AUDIO.voces[sujeto] || AUDIO.voces.rome,
          ambiente: AUDIO.ambientes[ak] || AUDIO.ambientes.soda,
          mezcla: AUDIO.mezcla,
        },
      };
    }
  }
  return {
    foto: { clave: 'intimo_dos', ...FOTO.intimo_dos },
    audio: { voz: AUDIO.voces.rome, ambiente: AUDIO.ambientes.soda, mezcla: AUDIO.mezcla },
  };
}

// Genera el filtro de la pasada 2 desde la medición de la pasada 1
// (input_i, input_tp, input_lra, input_thresh, target_offset de ffmpeg).
export function loudnormDosPasadas(medicion = {}) {
  const requeridos = ['input_i', 'input_tp', 'input_lra', 'input_thresh'];
  if (!requeridos.every((k) => medicion[k] !== undefined)) {
    return { ok: false, motivo: `faltan mediciones: ${requeridos.filter((k) => medicion[k] === undefined).join(',')}` };
  }
  const p2 = AUDIO.mezcla.loudnorm.pasada2_plantilla
    .replace('{input_i}', medicion.input_i).replace('{input_tp}', medicion.input_tp)
    .replace('{input_lra}', medicion.input_lra).replace('{input_thresh}', medicion.input_thresh)
    .replace('{target_offset}', medicion.target_offset ?? 0);
  return { ok: true, pasada1: AUDIO.mezcla.loudnorm.pasada1_medicion, pasada2: p2, sidechain: AUDIO.mezcla.sidechain };
}

export function resumenOrquesta() {
  return {
    departamentos_foto: Object.keys(FOTO),
    voces: Object.keys(AUDIO.voces),
    ambientes: Object.keys(AUDIO.ambientes),
    mezcla: AUDIO.mezcla.loudness_integrado,
    loudnorm_objetivo: AUDIO.mezcla.loudnorm.objetivo,
    sidechain_atenuacion_db: AUDIO.mezcla.sidechain.atenuacion_db,
  };
}
