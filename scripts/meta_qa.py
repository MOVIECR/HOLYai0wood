#!/usr/bin/env python3
"""Meta-QA: QA sobre el propio QA. Audita que qc_video.json sea completo,
consistente y calibrado: cobertura (todo MP4 tiene veredicto), regresión
(el AB2 bueno debe seguir limpio; el kf02 malo debe seguir marcado),
consistencia interna (ruido_medio == promedio de frames) y orden esperado
de similitudes. Score 0-100. Nunca rompe el bot."""
import json
import pathlib
import statistics
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
QC = ROOT / 'data' / 'produccion' / 'qc_video.json'
OUT = ROOT / 'data' / 'produccion' / 'meta_qa.json'
PATRONES = ['data/modal_real/*.mp4', 'data/demo/modal_kf01_anim.mp4',
            'data/demo/ab*.mp4', 'data/demo/master_*.mp4']
PROBLEMAS_CONOCIDOS = {'ruido_alto', 'no_respeta_keyframe', 'detalle_bajo',
                       'movimiento_bajo', 'color_deriva', 'parpadeo'}


def main():
    hallazgos = []
    try:
        qc = json.loads(QC.read_text())
        videos = qc.get('videos', [])
    except Exception as e:  # noqa: BLE001
        videos = []
        hallazgos.append({'nivel': 'critico', 'detalle': f'qc_video.json ilegible: {e}'})
    en_qc = {v.get('archivo') for v in videos}
    en_disco = set()
    for pat in PATRONES:
        for p in ROOT.glob(pat):
            en_disco.add(str(p.relative_to(ROOT)))
    for f in sorted(en_disco - en_qc):
        hallazgos.append({'nivel': 'critico', 'detalle': f'SIN VEREDICTO: {f} no está en qc_video.json'})
    por_nombre = {pathlib.Path(v.get('archivo', '')).name: v for v in videos}
    ab2 = por_nombre.get('ab2_kf15_fase2.mp4')
    if ab2 is not None and ab2.get('problemas'):
        hallazgos.append({'nivel': 'critico', 'detalle': f"REGRESIÓN: el AB2 bueno ahora marca {ab2.get('problemas')} (umbral corrido)"})
    kf02 = por_nombre.get('shot_01.mp4')
    if kf02 is not None and not kf02.get('problemas'):
        hallazgos.append({'nivel': 'critico', 'detalle': 'REGRESIÓN: el kf02 malo ahora pasa limpio (umbral laxo)'})
    for v in videos:
        frames = v.get('frames') or []
        if frames and v.get('ruido_residuo_medio') is not None:
            real = round(statistics.mean(f['ruido_residuo'] for f in frames), 2)
            if abs(real - v['ruido_residuo_medio']) > 0.05:
                hallazgos.append({'nivel': 'aviso', 'detalle': f"{v.get('archivo')}: ruido_medio no cuadra ({v['ruido_residuo_medio']} vs {real})"})
        for p in (v.get('problemas') or []):
            if p not in PROBLEMAS_CONOCIDOS:
                hallazgos.append({'nivel': 'aviso', 'detalle': f"{v.get('archivo')}: problema desconocido '{p}'"})
    sims = {n: (v.get('similitud_keyframe') or {}).get('diff_media')
            for n, v in por_nombre.items()}
    if None not in (sims.get('ab2_kf15_fase2.mp4'), sims.get('ab_kf15_mejorado.mp4'), sims.get('shot_01.mp4')):
        if not (sims['ab2_kf15_fase2.mp4'] < sims['ab_kf15_mejorado.mp4'] < sims['shot_01.mp4']):
            hallazgos.append({'nivel': 'aviso', 'detalle': 'Orden de similitudes inesperado (AB2 < AB1 < kf02 roto)'})
    edad_h = (time.time() - QC.stat().st_mtime) / 3600 if QC.exists() else 999
    if edad_h > 26:
        hallazgos.append({'nivel': 'aviso', 'detalle': f'QC viejo: {edad_h:.0f}h sin correr (el bot debería refrescarlo cada tick)'})
    criticos = sum(1 for h in hallazgos if h['nivel'] == 'critico')
    avisos = sum(1 for h in hallazgos if h['nivel'] == 'aviso')
    score = max(0, 100 - 25 * criticos - 8 * avisos)
    salida = {
        'generado': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'ok': criticos == 0,
        'score': score,
        'videos_auditados': len(videos),
        'videos_en_disco': len(en_disco),
        'hallazgos': hallazgos,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(salida, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'ok': salida['ok'], 'score': score, 'hallazgos': len(hallazgos)}))


if __name__ == '__main__':
    main()
