#!/usr/bin/env node
// Guionista en jefe: crea guiones cinematográficos persuasivos 24/7 con la
// idea oscura (Romero/Coppola, toque LaVey) + una enseñanza tejida en el
// drama, detalles costarricenses reales y pack SEO para posicionar en
// Google. Consume las tendencias del Científico de Datos y enriquece cada
// toma con la Orquesta (foto+audio). Determinista por fecha: si el bot
// corre dos veces el mismo día, no duplica la idea del día.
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
// Semilla determinista por día (mulberry32)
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

function generarIdea(fecha, tendencias) {
  const r = rngDia(fecha);
  const lugar = pick(LUGARES_CR, r);
  const amenaza = pick(AMENAZAS, r);
  const objeto = pick(OBJETOS, r);
  const leccion = pick(LECCIONES_OSCURAS, r);
  const topTema = tendencias?.top_tendencia || 'cine_zombie_horror';
  const beats = [
    { beat: 'APERTURA', texto: `Amanecer en ${lugar}. Rome entra como quien ya perdió todo menos el respeto por el ritual.` },
    { beat: 'MUNDO', texto: `Doña María gobierna el mostrador: café, pinto y reglas que nadie cuestiona… todavía.` },
    { beat: 'AMENAZA', texto: `Afuera, ${amenaza}. La niebla trae el sonido antes que las siluetas.` },
    { beat: 'PRUEBA', texto: `Rome carga ${objeto} y decide quedarse a defender un desayuno y una promesa.` },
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
    ...idea.beats.map((b) => `**${b.beat}:** ${b.texto}`),
    '',
    `**Rome:** “${idea.dialogo_rome}”`,
    `**Doña María:** “${idea.dialogo_dona_maria}”`,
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
