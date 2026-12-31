#!/usr/bin/env python3
"""QC técnico de keyframes para el Cerebro Director.

Mide por cada *_1344.jpg: resolución, luminancia media, contraste, energía
de bordes (proxy de nitidez/detalle) y saturación media. Escribe
data/produccion/qc.json, que el Studio muestra junto a la biblia visual.
Requiere Pillow (pip install pillow). Uso: python3 scripts/qc_keyframes.py
"""
import json
import pathlib

from PIL import Image, ImageFilter, ImageStat

ROOT = pathlib.Path(__file__).resolve().parent.parent
KF_DIR = ROOT / 'data' / 'keyframes'
OUT = ROOT / 'data' / 'produccion' / 'qc.json'


def medir(ruta: pathlib.Path) -> dict:
    im = Image.open(ruta).convert('RGB')
    gris = im.convert('L')
    bordes = gris.filter(ImageFilter.FIND_EDGES)
    hsv = im.convert('HSV')
    stat_l = ImageStat.Stat(gris)
    stat_e = ImageStat.Stat(bordes)
    stat_s = ImageStat.Stat(hsv)
    return {
        'archivo': ruta.name,
        'ancho': im.width,
        'alto': im.height,
        'luminancia': round(stat_l.mean[0], 1),
        'contraste': round(stat_l.stddev[0], 1),
        'bordes': round(stat_e.mean[0], 2),
        'saturacion': round(stat_s.mean[1], 1),
    }


def main() -> None:
    items = [medir(p) for p in sorted(KF_DIR.glob('*_1344.jpg'))]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'items': items}, ensure_ascii=False, indent=2) + '\n')
    mejor = max(items, key=lambda x: x['bordes'], default=None)
    peor = min(items, key=lambda x: x['bordes'], default=None)
    print(f"QC: {len(items)} keyframes | mayor detalle: {mejor and mejor['archivo']} ({mejor and mejor['bordes']})"
          f" | menor: {peor and peor['archivo']} ({peor and peor['bordes']}) -> {OUT}")


if __name__ == '__main__':
    main()
