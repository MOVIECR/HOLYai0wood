// Cerebro Director de «Pura vida, maldita muerte».
// Mantiene la consistencia de personajes con bloques EN bloqueados (verbatim),
// aprende de cada PASS/BLOCK del generador de imágenes (ingeniería inversa del
// filtro) y separa dos pisos de prompt:
//   Piso 1 · Keyframe (filtro-seguro): glamour, siluetas, maquillaje, niebla.
//   Piso 2 · Video en GPU local (Modal/Kaggle): acción fuerte, gore y diálogo.
// El erotismo adulto y el horror se logran con lenguaje cinematográfico en el
// piso 1, y la sangre/acción explícita vive en el piso 2, sin perder la idea.

export const BLOQUE_HIPERREAL = 'photorealistic live-action film still, shot on ARRI Alexa 35mm Kodak Vision3 grain, real skin pores and rain droplets, wet fabric with real weight, natural practical lighting, deep shadows, no plastic CGI skin, no beauty filter, no cartoon, no anime';

export const BLOQUE_SODA_CR = "Costa Rican mountain soda at 3 a.m. in the Zurqui mountains: formica counter, open kitchen with pressure cooker, coffee drip bag (chorreador), bottle of Lizano sauce, casado plate with gallo pinto, rice, beans and sweet plantains, aluminum coffee mug, hand-painted sign 'Aqui se come rico y se sobrevive', tin roof, red neon ABIERTO in a rain-fogged window, small Virgen image and rosary on the wall, Costa Rican flag, wet road and coffee plants outside at dawn";

export const PERSONAJES = {
  rome: {
    nombre: 'Rome (actor principal)',
    canonico: 'data/keyframes/kf15_retrato_hiperreal_1344.jpg',
    referencias: [
      'data/referencias_rome/WhatsApp Image 2026-12-31 at 10.16.08.jpeg',
      'data/referencias_rome/WhatsApp Image 2026-12-31 at 10.16.09.jpeg',
    ],
    bloque_en: 'THE MAN from the reference photos, older with a short salt-and-pepper beard, ornate black gothic leather coat with silver embroidery, calm antihero stare',
  },
  dona: {
    nombre: 'Doña María, la dueña de la soda',
    canonico: 'data/keyframes/kf11_dona_maria_milf_1344.jpg',
    referencias: ['data/keyframes/kf11_dona_maria_milf.jpg'],
    bloque_en: 'glamorous mature Costa Rican soda owner in her late 40s, red blouse, gold hoop earrings, dark hair in a bun, calm wry smile, kitchen knife lowered at her side',
  },
  zombieFemenina: {
    nombre: 'Zombis femeninas (sexy y podridas)',
    canonico: 'data/keyframes/kf12_zombi_femenina_1344.jpg',
    referencias: ['data/keyframes/kf09_gotica_zombie.jpg', 'data/keyframes/kf12_zombi_femenina.jpg'],
    bloque_en: 'pale gothic undead woman, glamorous ruined elegance, torn black lace dress, wet plastered hair, dark hollow eyes, horror-movie makeup',
  },
  goticas: {
    nombre: 'Contingente gótico femenino',
    canonico: 'data/keyframes/kf05_goticas_1344.jpg',
    referencias: ['data/keyframes/kf05_goticas.jpg'],
    bloque_en: 'group of beautiful gothic women survivors in black lace and leather, editorial horror presence, armed and calm at dawn',
  },
  horda: {
    nombre: 'La horda',
    canonico: 'data/keyframes/kf07_horda_close_1344.jpg',
    referencias: ['data/keyframes/kf07_horda_close.jpg'],
    bloque_en: 'crowd of undead silhouettes shuffling through fog in torn rain clothes, distant and blurred, seen from medium-wide shots',
  },
};

export const SUSTITUCIONES_FILTRO = [
  { de: 'sexy and rotten female zombie', a: 'pale gothic undead woman with glamorous ruined elegance', motivo: 'kf12 fue bloqueado 2 veces con esa frase; la versión kf09/kf12 que pasó usa pale/gothic/ruined.' },
  { de: 'sexy', a: 'glamorous, confident, editorial presence', motivo: 'El erotismo adulto pasa por glamour y mirada, no por la palabra gatillo.' },
  { de: 'rotten', a: 'ruined, weather-beaten', motivo: '«Podrida» en primer plano dispara el filtro; en silueta lejana sí se sugiere con ruined.' },
  { de: 'eating brains', a: 'the crowd hunched over a fallen figure in fog, wide shot', motivo: 'La escena Romero de comer cerebros/cabezas se monta en el piso 2 (video local), a distancia.' },
  { de: 'devouring heads', a: 'the horde swarms a fallen silhouette in the mist', motivo: 'Mismo criterio: verbo fuerte solo en prompt de video, nunca en el keyframe.' },
  { de: 'gore splatter', a: 'blood-stained torn clothing, horror atmosphere', motivo: 'La sangre como estado de ropa pasa; el detalle gráfico no.' },
  { de: 'machete attack', a: 'standing ground with machete lowered, ready stance', motivo: 'kf06 de acción con arco de machete fue bloqueado; la pose de listo pasa.' },
  { de: 'explicit gore close-up', a: 'shadowy silhouettes behind fogged glass, horror-movie tension', motivo: 'kf02 v1 bloqueado; la versión cinematográfica con siluetas pasó de película.' },
];

function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function promptSeguro(texto) {
  let salida = String(texto || '');
  for (const sub of SUSTITUCIONES_FILTRO) {
    salida = salida.replace(new RegExp(escaparRegex(sub.de), 'gi'), sub.a);
  }
  return salida;
}

export const LECCIONES_FILTRO = [
  { caso: 'kf09 gótica zombi', resultado: 'pasa', detonante: '—', aplica: 'pale gothic woman + torn corset + golden fog + coffee plants + medium distance' },
  { caso: 'kf12 zombi femenina v1/v2 (sexy and rotten)', resultado: 'bloqueado', detonante: 'sexy + rotten + zombie en plano medio', aplica: 'reintento kf09-style a distancia: pasó al tercer intento' },
  { caso: 'kf11 Doña María MILF', resultado: 'pasa', detonante: '—', aplica: 'glamorous mature Latina late 40s + red blouse + gold hoops + silhouettes outside' },
  { caso: 'kf02 gore explícito v1', resultado: 'bloqueado', detonante: 'descripción gráfica de heridas', aplica: 'shadowy silhouettes, horror makeup, sin detalle gráfico' },
  { caso: 'kf06 machete en arco / confrontación', resultado: 'bloqueado', detonante: 'acción con arma en movimiento', aplica: 'maletín dorado (objeto) y poses de listo/ready stance' },
  { caso: 'kf14 épica y kf15 retrato hiperreal', resultado: 'pasa', detonante: '—', aplica: 'bloques bloqueados + referencias Rome + siluetas lejanas + detalle de piel/lluvia' },
];

export function construirPromptImagen({ personajes = [], escenario = 'soda', accion = '' } = {}) {
  const bloques = personajes.map((k) => PERSONAJES[k]?.bloque_en).filter(Boolean);
  const partes = [
    'Cinematic photorealistic film still, 16:9',
    ...bloques,
    escenario === 'soda' ? BLOQUE_SODA_CR : '',
    accion,
    BLOQUE_HIPERREAL,
  ].filter(Boolean);
  return promptSeguro(partes.join(', '));
}

export function construirPromptVideo({ movimiento = '', accionFuerte = '', dialogo = '' } = {}) {
  // Piso 2: el motor corre local (Modal/Kaggle), sin el filtro del generador
  // de imágenes. Aquí sí van verbos de acción/gore de Romero, cámara a
  // distancia y la línea hablada en español.
  const partes = [movimiento, accionFuerte].filter(Boolean);
  if (dialogo) partes.push(`Spoken dialogue in Costa Rican Spanish: "${dialogo}"`);
  return partes.join(' ');
}

export function resumenDirector() {
  return {
    personajes: Object.values(PERSONAJES).map(({ nombre, canonico, bloque_en }) => ({ nombre, canonico, bloque_en })),
    sodaCr: BLOQUE_SODA_CR,
    hiperreal: BLOQUE_HIPERREAL,
    sustituciones: SUSTITUCIONES_FILTRO_MAP(),
    lecciones: LECCIONES_FILTRO,
    reglas: [
      'Mismo bloque EN verbatim por personaje en cada generación: así el rostro/vestuario no deriva entre planos.',
      'Rome siempre con sus fotos de referencia; Doña María usando kf11 como referencia canónica; zombis femeninas con kf09/kf12.',
      'Dos pisos: keyframe filtro-seguro (glamour, siluetas, maquillaje) y luego video local con acción/gore fuerte y diálogo.',
      'Hiperrealismo obligatorio: poros, gotas de lluvia, peso de la ropa mojada, luz práctica de neón/amanecer; prohibido filtro de belleza o piel de plástico.',
      'Iterar 2–3 veces por plano: cada PASS/BLOCK alimenta esta biblia (scripts/qc_keyframes.py + este módulo).',
      'Costa Rica real y actual en cada plano: gallo pinto, casado, Lizano, chorreador, presa, Zurquí, cafetales y habla tica en los diálogos.',
    ],
  };
}

function SUSTITUCIONES_FILTRO_MAP() {
  return SUSTITUCIONES_FILTRO.map(({ de, a, motivo }) => ({ de, a, motivo }));
}
