#!/usr/bin/env python3
"""Cerebro de tendencias (ciencia de datos): mide señales reales del mundo
(GitHub, Hugging Face, Hacker News) por tema, les saca momentum con
normalización z-score y una probabilidad logística de que el tema siga
creciendo. Salida: data/produccion/tendencias.json. Nunca crashea el bot:
sin red en sandbox escribe ok=false con el motivo y sale 0 (en GitHub
Actions sí hay red abierta y produce datos reales). Solo stdlib."""
import json
import math
import os
import statistics
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'data' / 'produccion' / 'tendencias.json'
HIST = ROOT / 'data' / 'produccion' / 'tendencias_historial.json'
UA = {'User-Agent': 'HOLYai0wood-Tendencias/1.0'}
TOPICS = {
    'cine_zombie_horror': ['zombie horror film', 'horror movie'],
    'video_ia_generativo': ['AI video generation', 'text-to-video diffusion'],
    'minimax_h3': ['MiniMax H3', 'stable-diffusion.cpp minimax'],
    'cine_tico': ['Costa Rica cinema', 'cine costarricense'],
    'filosofia_oscura': ['dark philosophy', 'occult cinema'],
    'diffusion_modelos': ['image-to-video FL2VA', 'flow matching video'],
}


def get_json(url, timeout=10):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8', 'replace'))


def detectar_ruptura(serie):
    """PELT (ruptures) sobre la serie historica de la señal top: separa
    picos de un solo dia de cambios estructurales de media. Guarded: sin
    ruptures usa un fallback de ventanas (primera mitad vs ultimos 3)."""
    vals = [float(v) for v in serie if v is not None]
    if len(vals) < 8:
        return {'metodo': 'historial_insuficiente', 'puntos': len(vals), 'rupturas': [], 'cambio_estructural': None}
    try:
        import ruptures  # type: ignore
        bkps = ruptures.Pelt(model='rbf', min_size=2).fit(vals).predict(pen=5)
        rupturas = [int(b) for b in bkps if int(b) < len(vals)]
        return {'metodo': 'pelt_rbf', 'puntos': len(vals), 'rupturas': rupturas,
                'cambio_estructural': bool(rupturas)}
    except Exception:  # noqa: BLE001
        mitad = max(1, len(vals) // 2)
        m_media = statistics.mean(vals[:mitad])
        m_final = statistics.mean(vals[-3:])
        return {'metodo': 'fallback_ventanas', 'puntos': len(vals), 'rupturas': [],
                'cambio_estructural': abs(m_final - m_media) > 1.5,
                'media_base': round(m_media, 3), 'media_final': round(m_final, 3)}


def logistic(x):
    return 1.0 / (1.0 + math.exp(-x))


def main():
    ahora = time.time()
    temas = {}
    errores = []
    for clave, queries in TOPICS.items():
        hn_pts, gh_stars, hf_dl, hits = 0, 0, 0, 0
        for q in queries:
            try:
                hn = get_json('https://hn.algolia.com/api/v1/search?' + urllib.parse.urlencode(
                    {'query': q, 'tags': 'story', 'hitsPerPage': 5}))
                hn_pts += sum((h.get('points') or 0) for h in hn.get('hits', []))
                hits += len(hn.get('hits', []))
            except Exception as e:  # noqa: BLE001
                errores.append(f'hn:{q}:{e}')
            try:
                gh = get_json('https://api.github.com/search/repositories?' + urllib.parse.urlencode(
                    {'q': q, 'sort': 'stars', 'per_page': 3}))
                gh_stars += sum((i.get('stargazers_count') or 0) for i in gh.get('items', []))
            except Exception as e:  # noqa: BLE001
                errores.append(f'gh:{q}:{e}')
        try:
            hf = get_json('https://huggingface.co/api/models?' + urllib.parse.urlencode(
                {'search': queries[0], 'sort': 'downloads', 'direction': -1, 'limit': 3}))
            hf_dl += sum((m.get('downloads') or 0) for m in (hf if isinstance(hf, list) else []))
        except Exception as e:  # noqa: BLE001
            errores.append(f'hf:{clave}:{e}')
        senal = math.log1p(hn_pts) * 2.0 + math.log1p(gh_stars) + math.log1p(hf_dl)
        temas[clave] = {'senal_cruda': round(senal, 3), 'hn_puntos': hn_pts,
                        'github_estrellas_top': gh_stars, 'hf_descargas_top': hf_dl,
                        'hits_hn': hits}
    valores = [t['senal_cruda'] for t in temas.values()]
    ok = any(v > 0 for v in valores)
    mu = statistics.mean(valores) if valores else 0.0
    sd = statistics.pstdev(valores) if len(valores) > 1 else 1.0
    sd = sd or 1.0
    for t in temas.values():
        z = (t['senal_cruda'] - mu) / sd
        t['momentum_z'] = round(z, 3)
        t['prob_crecimiento_30d'] = round(logistic(1.6 * z), 3)
    ranking = sorted(temas.items(), key=lambda kv: -kv[1]['prob_crecimiento_30d'])
    salida = {
        'generado': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(ahora)),
        'ok': ok,
        'metodo': 'señal=log(hn)+log(github)+log(hf); z-score entre temas; P=logística(1.6z)',
        'temas': temas,
        'top_tendencia': ranking[0][0] if ranking and ok else None,
        'errores': list(dict.fromkeys(errores))[:8],
    }
    # Historial persistente para PELT: una entrada por tick (solo si hay señal).
    try:
        historial = json.loads(HIST.read_text(encoding='utf-8')) if HIST.exists() else []
        if not isinstance(historial, list):
            historial = []
    except Exception:  # noqa: BLE001
        historial = []
    if ok and salida['top_tendencia']:
        historial.append({'generado': salida['generado'], 'top_tendencia': salida['top_tendencia'],
                          'senal_top': ranking[0][1]['senal_cruda']})
        historial = historial[-500:]
    salida['ruptura_pelt'] = detectar_ruptura([h.get('senal_top') for h in historial])
    salida['historial_puntos'] = len(historial)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(salida, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    try:
        HIST.write_text(json.dumps(historial, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    except Exception:  # noqa: BLE001
        pass
    print(json.dumps({'ok': ok, 'top_tendencia': salida['top_tendencia'],
                      'prob_top': ranking[0][1]['prob_crecimiento_30d'] if ranking and ok else None,
                      'ruptura_pelt': salida['ruptura_pelt'], 'errores': salida['errores'][:3]}))


if __name__ == '__main__':
    main()
