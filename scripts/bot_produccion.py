#!/usr/bin/env python3
"""Orquestador FSM + Blackboard (bot_produccion.py).

Un tick seguro sobre la pizarra, sin depender de que los cerebros se llamen
entre sí:
1. Inicializa blackboard.db (SQLite WAL).
2. Espeja el ledger tested_models.json (SHA-256) y los brazos Thompson.
3. Corre el Pre-Flight Contract (validar_scene_spec.py) en CPU.
4. Avanza la FSM por escena: spec válida -> DRAFTED (lista para GPU);
   spec inválida -> REJECTED sin gastar GPU.
5. Registra la salud de Gemini en el circuit breaker (3 fallos -> OPEN 30
   min; el sistema sigue con el heurístico local).
6. Exporta blackboard_resumen.json (espejo JSON que viaja en el repo).

Cada paso va envuelto: un cerebro caído jamás tumba el tick. Exit 0 salvo
catástrofe de import. Uso: python3 scripts/bot_produccion.py [--db ruta]
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blackboard import Blackboard, atomic_write_json, read_json  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RESUMEN = ROOT / 'data' / 'produccion' / 'blackboard_resumen.json'


def paso(bb, cerebro, fn):
    try:
        r = fn()
        bb.registrar_resultado_cerebro(cerebro, True)
        return r
    except Exception as e:  # noqa: BLE001
        bb.registrar_resultado_cerebro(cerebro, False, f'{type(e).__name__}: {e}'[:200])
        return None


def main():
    ap = argparse.ArgumentParser(description='Orquestador FSM + Blackboard')
    ap.add_argument('--db', default=None)
    args = ap.parse_args()
    pasos = {}
    with Blackboard(args.db) as bb:
        def espejar_probados():
            ledger = read_json(ROOT / 'data' / 'produccion' / 'tested_models.json', [])
            n = 0
            for x in ledger if isinstance(ledger, list) else []:
                if x.get('hash'):
                    bb.registrar_probado(x['hash'], x.get('modelo_id', ''), x.get('archivo', ''),
                                         x.get('url', ''), x.get('resultado', ''), x.get('guion', ''))
                    n += 1
            return n
        pasos['tested_models_espejados'] = paso(bb, 'probador', espejar_probados) or 0

        def espejar_thompson():
            datos = read_json(ROOT / 'data' / 'produccion' / 'thompson_brazos.json', {})
            brazos = datos.get('brazos', {}) if isinstance(datos, dict) else {}
            for nombre, br in brazos.items():
                bb.set_brazo(nombre, br.get('alpha', 1), br.get('beta', 1))
            return len(brazos)
        pasos['thompson_brazos_espejados'] = paso(bb, 'director', espejar_thompson) or 0

        def correr_validacion():
            r = subprocess.run([sys.executable, str(ROOT / 'scripts' / 'validar_scene_spec.py')],
                               capture_output=True, text=True, timeout=120)
            try:
                return {'ok': r.returncode == 0,
                        'resumen': json.loads((r.stdout or '').strip().splitlines()[-1]) if r.stdout.strip() else {}}
            except Exception:  # noqa: BLE001
                return {'ok': r.returncode == 0, 'resumen': {}}
        validacion = paso(bb, 'bocetista', correr_validacion) or {'ok': False, 'resumen': {}}
        pasos['scene_spec_ok'] = bool(validacion.get('ok'))

        def avanzar_fsm():
            spec = read_json(ROOT / 'data' / 'produccion' / 'scene_spec.json', {})
            escenas = spec.get('escenas', []) if isinstance(spec, dict) else []
            n_ok = 0
            for e in escenas:
                tid = e.get('id') or f"plano{e.get('plano')}"
                bb.upsert_task(tid, escena_id=str(e.get('plano', '')), spec_hash=e.get('spec_hash', ''),
                               payload={'beat': e.get('beat'), 'temp_k': (e.get('foto') or {}).get('temp_k')})
                if validacion.get('ok'):
                    bb.avanzar_a(tid, 'DRAFTED')
                    n_ok += 1
                else:
                    bb.avanzar_a(tid, 'DRAFTED')
                    try:
                        bb.transicionar(tid, 'REJECTED')
                    except ValueError:
                        pass
            return n_ok
        pasos['escenas_drafted'] = paso(bb, 'fsm', avanzar_fsm) or 0

        def salud_gemini():
            datos = read_json(ROOT / 'data' / 'produccion' / 'cerebro_gemini.json', None)
            if not isinstance(datos, dict):
                return 'sin_archivo'
            texto = json.dumps(datos, ensure_ascii=False)
            if datos.get('error') or (datos.get('ok') is False and 'sin_gemini_key' not in texto):
                # Lanzar: el wrapper `paso` registra el fallo EN el circuito.
                raise RuntimeError(str(datos.get('error', 'fallo'))[:160])
            if 'sin_gemini_key' in texto:
                # Circuito: sin key cuenta como fallo -> OPEN tras 3 ticks y
                # el Director sigue con heurísticos locales (nunca se para).
                raise RuntimeError('sin_gemini_key: fallback heuristico local')
            return 'ok'
        pasos['gemini'] = paso(bb, 'cerebro_gemini', salud_gemini) or 'fallo'

        resumen = bb.resumen()
        resumen['pasos'] = pasos
        resumen['scene_spec_validacion'] = read_json(
            ROOT / 'data' / 'produccion' / 'scene_spec_validacion.json', {})
        atomic_write_json(RESUMEN, resumen)
        print(json.dumps({'ok': True, 'tareas_por_estado': resumen['tareas_por_estado'],
                          'modelos_probados': resumen['modelos_probados'],
                          'circuitos_abiertos': resumen['circuitos_abiertos'],
                          'scene_spec_ok': pasos['scene_spec_ok']}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
