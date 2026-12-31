#!/usr/bin/env node
// Guionista en jefe v2: guiones cinematográficos persuasivos 24/7 con la
// idea oscura (Romero/Coppola, toque LaVey), una enseñanza tejida en el
// drama, **anclas de realidad costarricense** (ficción creíble: cada beat
// se apoya en un hecho cultural real) y **humor oscuro** de soda. Pack SEO
// para Google. Determinista por fecha (mulberry32): no duplica la idea del
// día aunque el bot corra cada 5 minutos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { enriquecerGuion } from './cerebro_cine.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (rel, fallback) => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch { return fallback; }
};

const LUGARES_CR = [
  'una soda de carretera en Liberia al amanecer', 'la Interamericana entre niebla',
  'una playa de Guanacaste con las lanchas dormidas', 'el mercado central entre toldos',
  'una pulpería de pueblo con el rótulo despintado', 'la parada del bus San José–Puntarenas',
  'un beneficio de café abandonado', 'la feria del agricultor al amanecer',
];
const AMENAZAS = [
  'la horda que se alimenta en silencio y no corre', 'el silencio que llega antes que el ataque',
  'la sed que vuelve a los muertos cada amanecer', 'el hambre que se hereda como deuda',
];
const OBJETOS = ['un machete con el filo gastado', 'una olla de pinto que nunca se enfría', 'una foto familiar que nadie recuerda', 'la llave de la soda que abre todo menos la salida'];
const LECCIONES_OSCURAS = [
  'La muerte no avisa: cobra. Y cobra en silencio, como la deuda más vieja del pueblo.',
  'El que no corre, se queda en la soda; el que corre sin mirar, tampoco vuelve.',
  'La comunidad se mide en quién reparte el último pinto cuando ya no queda nada.',
  'Todo imperio cae por la puerta de atrás: por el patio, por la cocina, por el hambre.',
  'El ritual protege mientras haya quien lo repita con respeto; sin respeto, es solo teatro.',
];
// Anclas de realidad: hechos culturales verificables de Costa Rica que le
// dan credibilidad total a la ficción (el terror funciona porque el mundo
// es real: la soda, el bus, el pinto, la feria).
const ANCLAS_REALIDAD = [
  { artefacto: 'la soda familiar', hecho: 'la soda es el restaurante pequeño y familiar de pueblo: mostrador largo, cocina a la vista y la familia entera atendiendo (costumbre CR desde siempre)' },
  { artefacto: 'el gallo pinto', hecho: 'el pinto (arroz y frijoles revueltos con culantro y Salsa Lizano) es EL desayuno tico; discutir si lleva huevo es un deporte nacional' },
  { artefacto: 'la Salsa Lizano', hecho: 'la salsa oscura que acompaña el pinto existe desde 1920 y falta en una mesa tica es casi un escándalo' },
  { artefacto: 'el bus interurbano', hecho: 'los buses hacia provincia cumplen ruta toda la madrugada; el chofer conoce a cada pasajero por nombre' },
  { artefacto: 'la feria del agricultor', hecho: 'la feria de madrugada: productores, toldos, y el café que se reparte antes de abrir la venta' },
  { artefacto: 'la pulpería', hecho: 'la pulpería de barrio anota “fío” en una libreta: el crédito del pueblo es papel y confianza' },
  { artefacto: 'Liberia y Guanacaste', hecho: 'Liberia, puerta de Guanacaste: calor, ventolero y amaneceres con olor a café recién chorreado' },
  { artefacto: 'el machete', hecho: 'el machete es herramienta de trabajo del campo tico antes que arma: filo gastado de cortar zacate toda la vida' },
];
const HUMOR_OSCURO = [
  'El zombie llegó a la soda en horas pico: ni modo, tocó hacer fila con un plato de pinto en la mano.',
  'La horda no corre porque sabe que en Costa Rica todo se resuelve esperando… con café.',
  'Doña María no le teme a los muertos: le teme a que no paguen la cuenta.',
  'El apocalipsis agarró a Rome un martes a las 5am. Ni el fin del mundo respeta la madrugona.',
  'Los zombies de Guanacaste no caminan lento por muertos: caminan lento por el sol.',
  'Primero se acaba el café que la horda. Y eso ya es decir mucho.',
];

function rngDia(fecha) {
  let a = 0;
  for (const c of fecha) a = (a * 31 + c.charCodeAt(0)) >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (arr, r) => arr[Math.floor(r() * arr.length)];
const pickN = (arr, n, r) => {
  const copia = [...arr]; const out = [];
  while (out.length < n && copia.length) out.push(copia.splice(Math.floor(r() * copia.length), 1)[0]);
  return out;
};

function generarIdea(fecha, tendencias) {
  const r = rngDia(fecha);
  const lugar = pick(LUGARES_CR, r);
  const amenaza = pick(AMENAZAS, r);
  const objeto = pick(OBJETOS, r);
  const leccion = pick(LECCIONES_OSCURAS, r);
  const anclas = pickN(ANCLAS_REALIDAD, 2, r);
  const humor = pickN(HUMOR_OSCURO, 2, r);
  const topTema = tendencias?.top_tendencia || 'cine_zombie_horror';
  const beats = [
    { beat: 'APERTURA', texto: `Amanecer en ${lugar}. Rome entra como quien ya perdió todo menos el respeto por el ritual.` },
    { beat: 'MUNDO', texto: `Doña María gobierna el mostrador: café, pinto y reglas que nadie cuestiona… todavía.`, ancla: anclas[0].artefacto },
    { beat: 'AMENAZA', texto: `Afuera, ${amenaza}. La niebla trae el sonido antes que las siluetas.` },
    { beat: 'PRUEBA', texto: `Rome carga ${objeto} y decide quedarse a defender un desayuno y una promesa.`, ancla: anclas[1].artefacto },
    { beat: 'GIRO OSCURO', texto: `La enseñanza se cobra su precio: ${leccion}` },
    { beat: 'CLÍMAX', texto: `La horda se alimenta a lo lejos; adentro, dos vivos eligen seguir siendo gente.` },
    { beat: 'PREGUNTA FINAL', texto: `¿Qué queda de un pueblo cuando el único lugar seguro es una soda?` },
  ];
  const bocetos = beats.slice(0, 5).map((b, i) => {
    const e = enriquecerGuion(`${b.texto}`, i % 2 ? 'dona_maria' : 'rome');
    return {
      plano: i + 1, beat: b.beat,
      dibujo: `${e.foto.encuadre} · lente ${e.foto.lente_mm}mm f/${e.foto.apertura} · ${e.foto.luz}`,
      camara: e.foto.movimiento_camara,
      sonido: `${e.audio.ambiente.capas.join(', ')} · voz ${e.audio.voz.tono}`,
    };
  });
  return {
    id: `idea_${fecha}`,
    generado: new Date().toISOString(),
    tendencia_apoyada: topTema,
    titulo_interno: `PURA VIDA, MALDITA MUERTE — ${lugar.split(' en ')[0].toUpperCase()}`,
    beats,
    bocetos,
    anclas_realidad: anclas,
    humor_oscuro: humor,
    dialogo_rome: 'No es una huelga ni un bloqueo. Es una plaga. Y a las plagas se les pone el pecho.',
    dialogo_dona_maria: 'Aquí se come rico… y se sobrevive. Siéntese, mi viejo, que el pinto no se negocia.',
    seo: {
      titulo_google: 'Pura Vida, Maldita Muerte | Cine zombie costarricense hecho con IA',
      descripcion: 'Rome defiende una soda en Liberia mientras la horda despierta entre la niebla. Terror con pinto, machete y filosofía oscura: cine tico hecho con IA.',
      keywords: ['cine zombie costarricense', 'terror hecho con IA', 'Rome soda Liberia', 'cine de autor IA', 'zombis Costa Rica', 'película pinto y machete'],
      hashtags: ['#PuraVidaMalditaMuerte', '#CineTico', '#HorrorConIA'],
    },
    enseñanza: leccion,
  };
}

function main() {
  const tendencias = leer('data/produccion/tendencias.json', null);
  const fecha = new Date().toISOString().slice(0, 10);
  const idea = generarIdea(fecha, tendencias);
  const rel = 'data/produccion/guiones_ideas.json';
  const hist = leer(rel, []);
  const lista = Array.isArray(hist) ? hist.filter((i) => i.id !== idea.id) : [];
  lista.push(idea);
  const recorte = lista.slice(-60);
  fs.mkdirSync(path.join(ROOT, 'data', 'produccion'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(recorte, null, 2) + '\n');
  const md = [
    `# Guion del día — ${fecha}`,
    `**Título interno:** ${idea.titulo_interno}`,
    `**Tendencia apoyada:** ${idea.tendencia_apoyada}`,
    '',
    ...idea.beats.map((b) => `**${b.beat}:** ${b.texto}${b.ancla ? ` _(ancla real: ${b.ancla})_` : ''}`),
    '',
    `**Rome:** “${idea.dialogo_rome}”`,
    `**Doña María:** “${idea.dialogo_dona_maria}”`,
    '',
    '## Anclas de realidad (credibilidad total de la ficción)',
    ...idea.anclas_realidad.map((a) => `- **${a.artefacto}:** ${a.hecho}`),
    '',
    '## Humor oscuro (de soda, de pueblo)',
    ...idea.humor_oscuro.map((h) => `- ${h}`),
    '',
    '## Bocetos (Orquesta de Fotografía + Audio)',
    ...idea.bocetos.map((b) => `- Plano ${b.plano} (${b.beat}): ${b.dibujo} · Cámara: ${b.camara} · Sonido: ${b.sonido}`),
    '',
    '## Pack Google (posicionamiento)',
    `- Título: ${idea.seo.titulo_google}`,
    `- Descripción: ${idea.seo.descripcion}`,
    `- Keywords: ${idea.seo.keywords.join(', ')}`,
    `- Hashtags: ${idea.seo.hashtags.join(' ')}`,
    '',
    `**Enseñanza oscura:** ${idea.enseñanza}`,
  ].join('\n');
  fs.writeFileSync(path.join(ROOT, 'data', 'produccion', 'guion_hoy.md'), md + '\n');
  console.log(JSON.stringify({ ok: true, id: idea.id, tendencia: idea.tendencia_apoyada, ideas_acumuladas: recorte.length }));
}

main();
