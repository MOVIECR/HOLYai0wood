# Demo 01 · Romero en ruinas

Película demo generada de extremo a extremo con el contrato `guion_produccion.json`, el Cerebro (MoA de 5 agentes, consenso bayesiano, guarda de Markov, cuota `$0`) y un compositor de concept frames en B/N + rojo saturado, 35mm, 24 fps.

> Motor: PIL + ffmpeg (sin GPU/sd-server). Es una **demo de concepto reproducible**: usa la misma retícula `17k+5`, los mismos planos y la misma telemetría que el pipeline de producción con MiniMax-H3. El render fotorrealista se activa al conectar `sd-server`/ComfyUI con los pesos cuantizados.

## Resultado (verificado)
| Métrica | Valor |
| --- | --- |
| Archivo | `data/demo/romero_en_ruinas_demo.mp4` |
| Duración / resolución | 68,75 s · 768×448 · 24 fps · H.264 + AAC |
| Planos | 6 · 243 frames/plano (1458 frames de narrativa) + carteles |
| Composición | 9,48 ms/frame · 8,48 MB |
| Telemetría estimada del perfil `kaggle_t4` (`Q4_K_M`, 8 pasos, LightVAE) | VRAM 5 674 / 15 000 MB · RAM 11 790 / 29 000 MB · 294 ms/frame |
| Presupuesto | `$0.00` |

## Guion (6 planos, ≤10 s, continuidad fija)
1. Calle nocturna en niebla: farolas, horda avanzando. *«¿Quién queda ahí fuera?»*
2. Sacristía: Elena (abrigo gris) y Clara (vestido rojo), linterna, sangre en la piedra. *«Cierra la puerta. No mires atrás.»*
3. Impacto en primer plano: rostro pálido, sangre arterial roja sobre B/N. *«¡No es humana!»*
4. La puerta cede: astillas, manos de infectados, contraluz rojo. *«¡Atrás! ¡Atrás!»*
5. Pasillo: fogonazos, casquillos, cámara inclinada, montaje frenético. *«Cuenta los cartuchos.»*
6. Campanario al amanecer: siluetas sobre la horda, plano final. *«Seguimos aquí.»*

Continuidad `estado_markov`: `Elena_abrigo_gris_y_Clara_vestido_rojo` / `nocturna_fria` en los 6 planos. Consenso MoA por plano: `0.77, 0.78, 0.91, 0.92, 0.92, 0.91`.

## Reproducir
```bash
python -m pip install pillow imageio-ffmpeg pydantic httpx

# 1) Generar contrato y plan del Cerebro desde la UI o la API
#    POST /api/guion con data/brief_demo.json  ->  guion_produccion.json
#    POST /api/films/from-contract            ->  manifest.json + telemetria.jsonl

# 2) Componer la demo
PYTHONPATH=... python3 scripts/build_demo_film.py \
  --contract guion_produccion.json --film-id <film_id> \
  --out data/demo/romero_en_ruinas_demo.mp4
```

Banda sonora sintetizada en `python/pipeline.py`-style stdlib (`wave`): drone 48 Hz, latido 72 Hz, viento y disparos. Sin muestras ni librerías de terceros.
