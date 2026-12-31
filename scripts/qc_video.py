#!/usr/bin/env python3
"""Cerebro QA de video: analiza cada MP4 que sale de Modal/Kaggle.

Extrae frames al 5%/50%/95% y mide luminancia, energía de bordes (detalle),
residuo de ruido (frame - versión suavizada: alto = grano pictórico tipo
pincelada), saturación, movimiento entre frames y similitud del primer
frame contra su keyframe. Emite veredicto + recomendaciones de corrección
para la siguiente iteración y escribe data/produccion/qc_video.json.

Uso: python3 scripts/qc_video.py [video.mp4 ...] [--keyframe=ruta]
Requiere Pillow y un ffmpeg (PATH, FFMPEG_BIN o imageio-ffmpeg). Sin
dependencias degrada a {error: ...} sin romper el bot.
"""
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

try:
    from PIL import Image, ImageChops, ImageFilter, ImageStat
except Exception:  # pragma: no cover - el bot sigue sin Pillow
    print(json.dumps({'error': 'sin_pillow'}))
    sys.exit(0)

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'produccion' / 'qc_video.json'

MAPA_KEYFRAME = {
    'modal_kf01_anim.mp4': 'data/keyframes/kf01_soda_rome_1344.jpg',
    'shot_01.mp4': 'data/keyframes/kf02_carretera_zombis_1344.jpg',
    'ab_kf15_mejorado.mp4': 'data/keyframes/kf15_retrato_hiperreal_1344.jpg',
    'ab2_kf15_fase2.mp4': 'data/keyframes/kf15_retrato_hiperreal_1344.jpg',
    'master_kf11_dona_maria.mp4': 'data/keyframes/kf11_dona_maria_milf_1344.jpg',
}

RECOMENDACIONES = {
    'ruido_alto': 'Probar flow_shift=1 + img_cfg>=2 (anclar al keyframe) y prompt visual mas corto; si persiste, VAE fp32 y/o cuantizacion Q8 en A100.',
    'no_respeta_keyframe': 'El primer frame no calca el keyframe: subir img_cfg, acortar el prompt a solo movimiento y verificar que init_image sea exactamente 1344x768.',
    'detalle_bajo': 'Detalle perdido: bajar resolucion interna a 864x480 de prueba (receta oficial FL2VA) o subir pasos a 28 con euler por defecto (sin scheduler discrete).',
    'movimiento_bajo': 'Casi estatico: prompt de movimiento mas explicito (push-in + accion secundaria) o mas frames (141).',
    'color_deriva': 'La paleta se despega del keyframe: subir img_cfg, bajar txt_cfg a 1.0 y recortar el prompt a accion+camara (sin adjetivos de color nuevos).',
    'parpadeo': 'Flicker de luminancia entre frames: bajar movimiento de camara, subir pasos a 35 en Q8_0 y evitar tiling VAE temporal (sin_tiling_vae=true).',
    'morphing_temporal': 'Saltos de flujo optico entre frames consecutivos (morphing): subir pasos a 35, bajar movimiento de camara y prompt de movimiento mas continuo.',
    'identidad_perdida': 'Rostro no coincide con el canonico (coseno < 0.65): subir img_cfg y usar el keyframe 1344 canonico exacto como init_image.',
}


def buscar_ffmpeg() -> str | None:
    for cand in [shutil.which('ffmpeg'), '/tmp/pydeps/imageio_ffmpeg/binaries/ffmpeg-linux-x86_64-v9.0.2']:
        if cand and pathlib.Path(cand).exists():
            return cand
    ruta = pathlib.Path('/tmp/pydeps/imageio_ffmpeg/binaries')
    if ruta.exists():
        found = sorted(ruta.glob('ffmpeg-*'))
        if found:
            return str(found[0])
    try:
        import imageio_ffmpeg  # type: ignore
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def duracion_y_stream(ffmpeg: str, video: pathlib.Path):
    r = subprocess.run([ffmpeg, '-hide_banner', '-i', str(video)], capture_output=True, text=True)
    txt = r.stderr or ''
    m = re.search(r'Duration: (\d+):(\d+):([\d.]+)', txt)
    dur = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else None
    stream = re.search(r'Video:.*', txt)
    return dur, (stream.group(0).strip()[:160] if stream else None)


def metricas_frame(ruta: pathlib.Path) -> dict:
    im = Image.open(ruta).convert('RGB')
    gris = im.convert('L')
    suave = gris.filter(ImageFilter.GaussianBlur(1.2))
    residuo = ImageChops.difference(gris, suave)
    sat = im.convert('HSV')
    return {
        'luminancia': round(ImageStat.Stat(gris).mean[0], 1),
        'bordes': round(ImageStat.Stat(gris.filter(ImageFilter.FIND_EDGES)).mean[0], 2),
        'ruido_residuo': round(ImageStat.Stat(residuo).mean[0], 2),
        'saturacion': round(ImageStat.Stat(sat).mean[1], 1),
    }


def diff_entre(a: pathlib.Path, b: pathlib.Path) -> float:
    ia = Image.open(a).convert('L').resize((160, 90))
    ib = Image.open(b).convert('L').resize((160, 90))
    return round(ImageStat.Stat(ImageChops.difference(ia, ib)).mean[0], 2)


def similitud_keyframe(frame: pathlib.Path, keyframe: pathlib.Path) -> float | None:
    if not keyframe.exists():
        return None
    ia = Image.open(frame).convert('L').resize((160, 90))
    ib = Image.open(keyframe).convert('L').resize((160, 90))
    return round(ImageStat.Stat(ImageChops.difference(ia, ib)).mean[0], 2)


def histograma_color(ruta: pathlib.Path):
    im = Image.open(ruta).convert('RGB').resize((80, 45))
    hist = [0] * 64
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b = px[x, y]
            hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)] += 1
    total = sum(hist) or 1
    return [h / total for h in hist]


def divergencia_hist(a, b):
    return round(sum((x - y) ** 2 / (x + y + 1e-9) for x, y in zip(a, b)) / 2, 4)


def _stats_pares(pares):
    """pares: lista de listas de magnitudes por par consecutivo."""
    if not pares:
        return {'metodo': 'sin_pares', 'magnitud_media': None, 'magnitud_std': None, 'salto_max_relativo': None, 'pares': 0}
    medias = [sum(m) / len(m) for m in pares if m]
    todas = [x for m in pares for x in m]
    media = sum(todas) / len(todas)
    std = (sum((x - media) ** 2 for x in todas) / len(todas)) ** 0.5
    saltos = [abs(medias[i] - medias[i - 1]) / (medias[i - 1] + 1.0) for i in range(1, len(medias))]  # +1px: cuantico del bloque
    return {
        'magnitud_media': round(media, 3),
        'magnitud_std': round(std, 3),
        'salto_max_relativo': round(max(saltos), 3) if saltos else 0.0,
        'pares': len(pares),
    }


def flujo_optico(rutas):
    """Flujo denso Farneback (OpenCV) si esta; si no, proxy por bloques SAD
    con Pillow (sin dependencias). Picos de varianza = morphing temporal."""
    if len(rutas) < 2:
        return {'metodo': 'sin_pares_consecutivos'}
    try:
        import cv2  # type: ignore
        import numpy as np  # type: ignore
        prev = None
        pares = []
        for r in rutas:
            arr = np.asarray(Image.open(r).convert('L').resize((320, 180)), dtype='uint8')
            if prev is not None:
                flujo = cv2.calcOpticalFlowFarneback(prev, arr, None, 0.5, 3, 15, 3, 5, 1.2, 0)
                mag = np.sqrt(flujo[..., 0] ** 2 + flujo[..., 1] ** 2)
                pares.append([float(x) for x in mag[::8, ::8].ravel()])
            prev = arr
        out = _stats_pares(pares)
        out['metodo'] = 'farneback_opencv'
        return out
    except Exception:
        pass
    # Proxy CPU: block matching 16x16, busqueda +-3 px, SAD sobre 192x108.
    W, H, B, R = 192, 108, 16, 3
    prev = Image.open(rutas[0]).convert('L').resize((W, H)).tobytes()
    pares = []
    for r in rutas[1:]:
        cur = Image.open(r).convert('L').resize((W, H)).tobytes()
        mags = []
        for by in range(0, H - B + 1, B):
            for bx in range(0, W - B + 1, B):
                mejor, mv = None, (0, 0)
                for dy in range(-R, R + 1):
                    for dx in range(-R, R + 1):
                        cx, cy = bx + dx, by + dy
                        if cx < 0 or cy < 0 or cx + B > W or cy + B > H:
                            continue
                        sad = 0
                        for yy in range(B):
                            fila_p = (by + yy) * W + bx
                            fila_c = (cy + yy) * W + cx
                            sad += sum(abs(prev[fila_p + xx] - cur[fila_c + xx]) for xx in range(B))
                        if mejor is None or sad < mejor:
                            mejor, mv = sad, (dx, dy)
                mags.append((mv[0] ** 2 + mv[1] ** 2) ** 0.5)
        pares.append(mags)
        prev = cur
    out = _stats_pares(pares)
    out['metodo'] = 'bloques_sad_pillow'
    return out


def identidad_facial(frame: pathlib.Path, keyframe: pathlib.Path):
    """Similitud coseno de embeddings (InsightFace buffalo_l, CPU) contra el
    canonico. Guarded: sin insightface/modelo no bloquea el QC."""
    try:
        from insightface.app import FaceAnalysis  # type: ignore
        import cv2  # type: ignore
        import numpy as np  # type: ignore
    except Exception:
        return {'ok': False, 'razon': 'insightface_no_disponible'}
    try:
        app = FaceAnalysis(name='buffalo_l', providers=['CPUExecutionProvider'])
        app.prepare(ctx_id=-1, det_size=(640, 640))

        def emb(ruta):
            img = cv2.imread(str(ruta))
            caras = app.get(img) if img is not None else []
            if not caras:
                return None
            v = np.asarray(max(caras, key=lambda c: (c.bbox[2] - c.bbox[0]) * (c.bbox[3] - c.bbox[1])).embedding, dtype=float)
            n = float(np.linalg.norm(v))
            return v / n if n > 0 else None

        a, b = emb(frame), emb(keyframe)
        if a is None or b is None:
            return {'ok': False, 'razon': 'sin_rostro_detectable'}
        return {'ok': True, 'similitud_coseno': round(float(a @ b), 4), 'umbral': 0.65}
    except Exception as e:  # noqa: BLE001
        return {'ok': False, 'razon': f'error:{type(e).__name__}'}


def analizar(ffmpeg: str, video: pathlib.Path, keyframe_nom: str | None, tmp: pathlib.Path) -> dict:
    dur, stream = duracion_y_stream(ffmpeg, video)
    fracciones = [0.05, 0.5, 0.95]
    rutas = []
    for i, frac in enumerate(fracciones):
        t = max(0.1, (dur or 5) * frac)
        out = tmp / f'{video.stem}_{i}.jpg'
        subprocess.run([ffmpeg, '-y', '-ss', f'{t:.2f}', '-i', str(video), '-frames:v', '1', '-q:v', '3', str(out)],
                       capture_output=True)
        rutas.append(out)
    frames = [metricas_frame(r) for r in rutas]
    # Frames CONSECUTIVOS (~0.3 s) para flujo optico: los 3 frames sparse
    # del QC clasico estan muy lejos entre si y el flujo no diria nada.
    tseq = max(0.1, (dur or 5) * 0.05)
    subprocess.run([ffmpeg, '-y', '-ss', f'{tseq:.2f}', '-i', str(video), '-vf', 'fps=6', '-frames:v', '10',
                    '-q:v', '4', str(tmp / f'{video.stem}_seq%d.jpg')], capture_output=True)
    seq_rutas = sorted(tmp.glob(f'{video.stem}_seq*.jpg'))
    flujo = flujo_optico(seq_rutas) if len(seq_rutas) >= 2 else {'metodo': 'sin_pares_consecutivos'}
    movimiento = round((diff_entre(rutas[0], rutas[1]) + diff_entre(rutas[1], rutas[2])) / 2, 2)
    kf_rel = keyframe_nom or MAPA_KEYFRAME.get(video.name)
    sim = similitud_keyframe(rutas[0], ROOT / kf_rel) if kf_rel else None
    kf_metricas = metricas_frame(ROOT / kf_rel) if kf_rel and (ROOT / kf_rel).exists() else None
    hist_div = None
    if kf_rel and (ROOT / kf_rel).exists():
        hist_div = divergencia_hist(histograma_color(rutas[0]), histograma_color(ROOT / kf_rel))
    lums = [f['luminancia'] for f in frames]
    lum_media = (sum(lums) / len(lums)) or 1
    flicker = round((abs(lums[0] - lums[1]) + abs(lums[1] - lums[2])) / 2 / lum_media, 4)
    ruido_medio = round(sum(f['ruido_residuo'] for f in frames) / len(frames), 2)
    problemas = []
    if ruido_medio > 14 or (kf_metricas and ruido_medio > max(6.0, kf_metricas['ruido_residuo'] * 2.2)):
        problemas.append('ruido_alto')
    if sim is not None and sim > 18:
        problemas.append('no_respeta_keyframe')
    bordes_medios = sum(f['bordes'] for f in frames) / len(frames)
    if bordes_medios < 6 or (kf_metricas and bordes_medios < kf_metricas['bordes'] * 0.6):
        problemas.append('detalle_bajo')
    # Textura pictorica: el video tiene MUCHAS mas aristas que la foto y aun
    # asi no se parece a ella (pincelada de bordes sinteticos, no detalle real).
    if kf_metricas and bordes_medios > kf_metricas['bordes'] * 1.35 and 'ruido_alto' not in problemas:
        problemas.append('ruido_alto')
    if movimiento < 1.5:
        problemas.append('movimiento_bajo')
    if hist_div is not None and hist_div > 0.30:
        problemas.append('color_deriva')
    if flicker > 0.18:
        problemas.append('parpadeo')
    if (flujo.get('salto_max_relativo') or 0) > 2.2 and (flujo.get('magnitud_std') or 0) > 0.6:
        problemas.append('morphing_temporal')
    identidad = None
    if kf_rel and (ROOT / kf_rel).exists():
        identidad = identidad_facial(rutas[0], ROOT / kf_rel)
        if identidad.get('ok') and identidad.get('similitud_coseno') is not None and identidad['similitud_coseno'] < 0.65:
            problemas.append('identidad_perdida')
    return {
        'archivo': str(video.relative_to(ROOT)) if video.is_relative_to(ROOT) else video.name,
        'duracion_s': round(dur, 2) if dur else None,
        'stream': stream,
        'frames': frames,
        'ruido_residuo_medio': ruido_medio,
        'movimiento': movimiento,
        'parpadeo_relativo': flicker,
        'color_divergencia': hist_div,
        'flujo_optico': flujo,
        'identidad_facial': identidad,
        'similitud_keyframe': {'keyframe': kf_rel, 'diff_media': sim},
        'keyframe_metricas': kf_metricas,
        'problemas': problemas,
        'recomendaciones': [RECOMENDACIONES[p] for p in problemas],
    }


def main() -> None:
    ffmpeg = buscar_ffmpeg()
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    kf_arg = next((a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--keyframe=')), None)
    if not ffmpeg:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps({'error': 'sin_ffmpeg', 'videos': []}, ensure_ascii=False, indent=2) + '\n')
        print('QC video: sin ffmpeg, omitido')
        return
    if args:
        videos = [pathlib.Path(a) for a in args]
    else:
        videos = []
        for patron in ['data/modal_real/*.mp4', 'data/demo/modal_kf01_anim.mp4', 'data/demo/ab*.mp4', 'data/demo/master_*.mp4']:
            videos.extend(sorted(ROOT.glob(patron)))
    with tempfile.TemporaryDirectory() as td:
        tmp = pathlib.Path(td)
        resultados = [analizar(ffmpeg, v, kf_arg, tmp) for v in videos if v.exists()]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({'videos': resultados}, ensure_ascii=False, indent=2) + '\n')
    for r in resultados:
        print(f"{r['archivo']}: ruido={r['ruido_residuo_medio']} mov={r['movimiento']} sim={r['similitud_keyframe']['diff_media']} problemas={r['problemas'] or 'ninguno'}")


if __name__ == '__main__':
    main()
