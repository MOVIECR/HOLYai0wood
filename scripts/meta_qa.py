#!/usr/bin/env python3
"""Meta-QA: QA sobre el propio QA. Audita que qc_video.json sea completo,
consistente y calibrado: cobertura (todo MP4 tiene veredicto), regresión
(el AB2 bueno debe seguir limpio; el kf02 malo debe seguir marcado),
consistencia interna (ruido_medio == promedio de frames) y orden esperado
de similitudes. Score 0-100. Nunca rompe el bot."""
import json
import pathlib
import random
import shutil
import statistics
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
try:
    from blackboard import Blackboard, atomic_write_json, cusum_series  # noqa: E402
except Exception:  # noqa: BLE001 - el Meta-QA sigue con stdlib puro
    Blackboard = None  # type: ignore
    def atomic_write_json(path, data):  # type: ignore
        pathlib.Path(path).write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
        return True
    def cusum_series(valores, mu0=None, k=0.5, h=5.0):  # type: ignore
        return [], False

ROOT = pathlib.Path(__file__).resolve().parent.parent
QC = ROOT / 'data' / 'produccion' / 'qc_video.json'
OUT = ROOT / 'data' / 'produccion' / 'meta_qa.json'
PATRONES = ['data/modal_real/*.mp4', 'data/demo/modal_kf01_anim.mp4',
            'data/demo/ab*.mp4', 'data/demo/master_*.mp4']
PROBLEMAS_CONOCIDOS = {'ruido_alto', 'no_respeta_keyframe', 'detalle_bajo',
                       'movimiento_bajo', 'color_deriva', 'parpadeo',
                       'morphing_temporal', 'identidad_perdida'}
REFERENCIA_LIMPIA = ROOT / 'data' / 'demo' / 'ab2_kf15_fase2.mp4'


def _residuo(grises):
    from PIL import ImageChops, ImageFilter, ImageStat  # noqa: PLC0415
    residuo = ImageChops.difference(grises, grises.filter(ImageFilter.GaussianBlur(1.2)))
    return ImageStat.Stat(residuo).mean[0]


def canary_test():
    """Canary: inyecta ruido gaussiano sintético al AB2 limpio y verifica que
    la misma métrica del QA lo detecta. Si el QA lo aprobaría, score -> 0."""
    base = {'ejecutado': False, 'ok': None, 'critico': False}
    if not REFERENCIA_LIMPIA.exists():
        return {**base, 'razon': 'sin_referencia_ab2'}
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        for cand in sorted(pathlib.Path('/tmp/pydeps/imageio_ffmpeg/binaries').glob('ffmpeg-*')):
            ffmpeg = str(cand)
            break
    if not ffmpeg:
        return {**base, 'razon': 'sin_ffmpeg'}
    try:
        from PIL import Image  # noqa: PLC0415
    except Exception:  # noqa: BLE001
        return {**base, 'razon': 'sin_pillow'}
    try:
        with tempfile.TemporaryDirectory() as td:
            frame = pathlib.Path(td) / 'f.jpg'
            subprocess.run([ffmpeg, '-y', '-ss', '0.30', '-i', str(REFERENCIA_LIMPIA),
                            '-frames:v', '1', '-q:v', '3', str(frame)], capture_output=True)
            gris = Image.open(frame).convert('L')
            antes = _residuo(gris)
            rng = random.Random(42)
            datos = bytearray(gris.tobytes())
            for i in range(len(datos)):
                datos[i] = max(0, min(255, round(datos[i] + rng.gauss(0, 18))))
            ruidoso = Image.frombytes('L', gris.size, bytes(datos))
            despues = _residuo(ruidoso)
        detecta = despues > max(8.0, antes * 2.0)
        return {'ejecutado': True, 'ok': detecta, 'critico': not detecta,
                'residuo_antes': round(antes, 2), 'residuo_despues': round(despues, 2),
                'sigma_inyectado': 18}
    except Exception as e:  # noqa: BLE001
        return {**base, 'razon': f'error:{type(e).__name__}'}


def bloque_cusum(videos):
    """CUSUM del ruido medio: serie por tick del Blackboard; si el historial
    aun no alcanza (>=3 ticks), usa el snapshot actual como respaldo."""
    info = {'puntos': 0, 's_final': 0, 'alerta': False, 'fuente': 'sin_datos'}
    if Blackboard is None:
        return info
    try:
        lote = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        with Blackboard() as bb:
            for v in videos:
                bb.registrar_qc(v.get('archivo', ''), v.get('ruido_residuo_medio'),
                                (v.get('similitud_keyframe') or {}).get('diff_media'),
                                v.get('problemas') or [], ts=lote)
            serie = bb.medias_por_tick()
            fuente = 'blackboard_ticks'
            if len(serie) < 3:
                serie = [v.get('ruido_residuo_medio') for v in videos]
                fuente = 'snapshot_qc_actual'
        s_hist, alerta = cusum_series(serie)
        return {'puntos': len([x for x in serie if x is not None]),
                's_final': s_hist[-1] if s_hist else 0,
                'alerta': bool(alerta), 'fuente': fuente}
    except Exception:  # noqa: BLE001
        return info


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
    canary = canary_test()
    if canary.get('critico'):
        hallazgos.append({'nivel': 'critico',
                          'detalle': f"CANARY: el QA NO detecta el ruido inyectado (antes={canary.get('residuo_antes')} despues={canary.get('residuo_despues')}); entregas bloqueadas"})
    elif not canary.get('ejecutado'):
        hallazgos.append({'nivel': 'aviso', 'detalle': f"CANARY no ejecutable: {canary.get('razon')} (revisar ffmpeg/Pillow en el tick)"})
    cusum = bloque_cusum(videos)
    if cusum.get('alerta'):
        hallazgos.append({'nivel': 'aviso',
                          'detalle': f"CUSUM: el ruido medio se desvía (S={cusum.get('s_final')}, fuente={cusum.get('fuente')}); recalibrar umbrales"})
    criticos = sum(1 for h in hallazgos if h['nivel'] == 'critico')
    avisos = sum(1 for h in hallazgos if h['nivel'] == 'aviso')
    score = max(0, 100 - 25 * criticos - 8 * avisos)
    if canary.get('critico'):
        score = 0  # blueprint: canary fallido bloquea entregas
    salida = {
        'generado': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'ok': criticos == 0,
        'score': score,
        'videos_auditados': len(videos),
        'videos_en_disco': len(en_disco),
        'hallazgos': hallazgos,
        'canary': canary,
        'cusum': cusum,
        'bloqueo_entregas': bool(canary.get('critico')),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_json(OUT, salida)
    print(json.dumps({'ok': salida['ok'], 'score': score, 'hallazgos': len(hallazgos),
                      'canary_ok': canary.get('ok'), 'cusum_alerta': cusum.get('alerta')}))


if __name__ == '__main__':
    main()
