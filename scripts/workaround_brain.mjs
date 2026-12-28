#!/usr/bin/env node
// Cerebro Workaround · diagnostica trabas, investiga en GitHub, aplica plan A/B/C e informa.
// Uso:
//   node scripts/workaround_brain.mjs                  Sonda + diagnóstico + investigación + informe + memoria
//   node scripts/workaround_brain.mjs --launch         Además ejecuta el plan elegido (B: relevo GitHub Actions)
//   node scripts/workaround_brain.mjs --json           Salida JSON completa (diagnóstico + GitHub + informe)
//   node scripts/workaround_brain.mjs --sesiones 0     Evidencia: sesiones GPU Kaggle ocupadas (0 = sin bloqueo)
//   node scripts/workaround_brain.mjs --colab agotada  Evidencia: cuota GPU Colab
//   --no-github / --no-memoria / --ref <rama>          Ajustes
import { spawnSync } from 'node:child_process';
import {
  CEREBRO_WORKAROUND, sondarRed, diagnosticar, investigarGithub,
  informeCierre, registrarHallazgos, guardarEstado,
} from '../src/workaround_brain.js';

const args = process.argv.slice(2);
const flag = n => args.includes(n);
const val = (n, def = null) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : def; };

if (flag('--help') || flag('-h')) {
  console.log(`${CEREBRO_WORKAROUND.nombre} (${CEREBRO_WORKAROUND.autonomia})
${CEREBRO_WORKAROUND.papel}
  (sin flags)       Sonda de red + diagnóstico + investigación GitHub + informe + memoria TSV
  --launch          Ejecuta el plan elegido (B = gh workflow run run-kaggle.yml; A/C solo imprime el comando)
  --json            Salida JSON en vez del informe legible
  --sesiones N      Sesiones GPU batch ocupadas en Kaggle según evidencia (0 = liberado)
  --colab agotada   Cuota GPU Colab según evidencia
  --no-github       Omite la investigación en GitHub API
  --no-memoria      No escribe en CEREBRO/memoria.tsv
  --ref <rama>      Rama del relevo Actions (default: arena/d26a3883-holyai0wood)
Límites: ${CEREBRO_WORKAROUND.limites.join(' · ')}`);
  process.exit(0);
}

function ghDisponible() {
  const r = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8', timeout: 20000 });
  return r.status === 0;
}

const sondas = await sondarRed();
const ghOk = ghDisponible();
const sesionesArg = val('--sesiones', null);
const diagnostico = diagnosticar({
  sondas,
  ghDisponible: ghOk,
  sesionesKaggle: sesionesArg === null ? null : Number(sesionesArg),
  cuotaColab: val('--colab', null),
});

const aplicado = [];
if (flag('--launch')) {
  const egress = diagnostico.hallazgos.find(h => h.traba_id === 'egress_sandbox_bloqueado');
  const plan = egress?.plan_elegido;
  if (plan?.letra === 'B') {
    const ref = val('--ref', 'arena/d26a3883-holyai0wood');
    const r = spawnSync('gh', ['workflow', 'run', 'run-kaggle.yml', '--ref', ref],
      { encoding: 'utf8', timeout: 60000 });
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    if (r.status === 0) {
      aplicado.push(`Plan B (relevo GitHub Actions) lanzado en ${ref}: ${out.split('\n').pop()}`);
    } else {
      aplicado.push(`Plan B FALLÓ al lanzar workflow: ${out.slice(0, 300)}`);
    }
  } else if (plan) {
    aplicado.push(`Plan ${plan.letra} elegido manualmente (no bloqueante desde CLI): ${plan.accion}`);
  }
}

const investigacion = flag('--no-github') ? null : await investigarGithub();
if (!flag('--no-memoria')) registrarHallazgos(diagnostico.hallazgos);

const informe = informeCierre({ hallazgos: diagnostico.hallazgos, aplicado });
guardarEstado({ diagnostico, investigacion_github: investigacion, informe_cierre: informe });

if (flag('--json')) {
  console.log(JSON.stringify({
    cerebro: CEREBRO_WORKAROUND.nombre, autonomia: CEREBRO_WORKAROUND.autonomia,
    sondas, gh_disponible: ghOk, diagnostico, investigacion_github: investigacion,
    aplicado, informe_cierre: informe,
  }, null, 2));
} else {
  console.log(informe);
  if (investigacion) {
    console.log('\nINVESTIGACIÓN GITHUB API (issues/releases):');
    for (const c of investigacion) {
      console.log(`- [${c.etiqueta}] total=${c.total ?? 'error'}${c.error ? ` error=${c.error}` : ''}`);
      for (const i of c.items || []) console.log(`  · ${i.titulo} (${i.estado}) — ${i.url}`);
    }
  }
}
