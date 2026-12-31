#!/usr/bin/env python3
"""Pre-Flight Contract: valida scene_spec.json ANTES de encender una GPU.

El Bocetista + Orquesta Foto/Audio + Director firman el contrato; este
validador lo rechaza en CPU (ms) si la temperatura de color no casa con la
paleta del storyboard, si el prompt viene vacío o si falta el negativo.
Un contrato inválido jamás llega a Kaggle/Modal ($0 gastado en rechazo).

Entrada: data/produccion/scene_spec.json (lo genera bocetista.mjs)
Salida:  data/produccion/scene_spec_validacion.json + exit 1 si hay errores.
Solo stdlib.
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from blackboard import atomic_write_json, read_json  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SPEC = ROOT / 'data' / 'produccion' / 'scene_spec.json'
OUT = ROOT / 'data' / 'produccion' / 'scene_spec_validacion.json'
HEX = re.compile(r'^#[0-9a-fA-F]{6}$')


def _rgb(hexcol):
    return tuple(int(hexcol[i:i + 2], 16) for i in (1, 3, 5))


def validar_escena(e):
    errores = []
    eid = e.get('id') or f"plano{e.get('plano', '?')}"
    for campo in ('plano', 'beat', 'prompt_en', 'negativo', 'foto', 'audio'):
        if campo not in e:
            errores.append(f'{eid}: falta campo {campo}')
    if len(str(e.get('prompt_en', ''))) < 40:
        errores.append(f'{eid}: prompt_en demasiado corto (<40 chars)')
    neg = str(e.get('negativo', '')).lower()
    if 'deformed' not in neg or 'blurry' not in neg:
        errores.append(f'{eid}: negativo incompleto (debe traer deformed/blurry)')
    foto = e.get('foto') or {}
    temp_k = foto.get('temp_k')
    if not isinstance(temp_k, (int, float)) or not (2200 <= float(temp_k) <= 8000):
        errores.append(f'{eid}: temp_k fuera de rango 2200-8000 ({temp_k})')
    lente = foto.get('lente_mm')
    if not isinstance(lente, (int, float)) or not (14 <= float(lente) <= 200):
        errores.append(f'{eid}: lente_mm fuera de rango 14-200 ({lente})')
    if not re.match(r'^f/\d+(\.\d+)?$', str(foto.get('apertura', ''))):
        errores.append(f"{eid}: apertura inválida ({foto.get('apertura')})")
    paleta = foto.get('paleta') or []
    if len(paleta) != 3 or not all(HEX.match(str(c)) for c in paleta):
        errores.append(f'{eid}: paleta debe ser 3 colores #RRGGBB ({paleta})')
    elif isinstance(temp_k, (int, float)):
        # Consistencia Kelvin<->paleta: luz cálida (<=3600K) -> paleta con R>=B;
        # luz fría (>=5200K) -> paleta con B no muy por debajo de R.
        r_medio = sum(_rgb(c)[0] for c in paleta) / 3
        b_medio = sum(_rgb(c)[2] for c in paleta) / 3
        if float(temp_k) <= 3600 and r_medio < b_medio - 15:
            errores.append(f'{eid}: {temp_k}K cálido pero paleta fría (R {r_medio:.0f} < B {b_medio:.0f})')
        if float(temp_k) >= 5200 and b_medio < r_medio - 40:
            errores.append(f'{eid}: {temp_k}K frío pero paleta cálida (B {b_medio:.0f} << R {r_medio:.0f})')
    audio = e.get('audio') or {}
    mezcla = audio.get('mezcla') or {}
    if 'LUFS' not in str(mezcla.get('loudness_integrado', '')):
        errores.append(f'{eid}: mezcla sin objetivo LUFS')
    loud = audio.get('loudnorm') or {}
    if loud.get('pasada2') and 'loudnorm' not in str(loud['pasada2']):
        errores.append(f'{eid}: loudnorm pasada2 mal formado')
    return errores


def validar(spec):
    errores = []
    escenas = spec.get('escenas') if isinstance(spec, dict) else None
    if not escenas:
        return ['scene_spec sin escenas[]']
    for e in escenas:
        errores.extend(validar_escena(e))
    return errores


def main():
    spec = read_json(SPEC, None)
    if spec is None:
        salida = {'ok': False, 'errores': ['scene_spec.json ilegible o ausente'], 'escenas': 0}
        atomic_write_json(OUT, salida)
        print(json.dumps({'ok': False, 'errores': 1}))
        return 1
    errores = validar(spec)
    salida = {
        'generado': spec.get('generado'),
        'ok': not errores,
        'escenas': len(spec.get('escenas', [])),
        'hash_contrato': spec.get('hash_contrato'),
        'errores': errores,
    }
    atomic_write_json(OUT, salida)
    print(json.dumps({'ok': salida['ok'], 'escenas': salida['escenas'], 'errores': len(errores)}))
    return 0 if salida['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
