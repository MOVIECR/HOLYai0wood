# Blueprint Arquitectónico — Orquesta HOLYai0wood (implementado)

Stack zero-cost / open-source: GitHub Actions (cron `*/5`) + repo como
transporte de estado + SQLite WAL local (stdlib, sin servidor) + Modal/Kaggle
solo tras Pre-Flight. Sin Postgres ni Redis.

## Piezas implementadas

| Pieza | Archivo | Qué hace |
|---|---|---|
| Blackboard SQLite WAL | `scripts/blackboard.py` | Fuente única de verdad: `tasks` (FSM), `tested_models` (SHA-256), `brain_health` (circuit breakers), `thompson_brazos`, `qc_history`, `eventos`. Escritura JSON atómica (tmp + `fsync` + `os.replace`). |
| Orquestador FSM | `scripts/bot_produccion.py` | Un tick: espeja ledger/Thompson → corre Pre-Flight → avanza escenas `PENDING→DRAFTED` (válidas) o `REJECTED` (inválidas) → salud Gemini → exporta `blackboard_resumen.json`. |
| Pre-Flight Contract | `scripts/validar_scene_spec.py` | Valida `scene_spec.json` en CPU (ms): Kelvin↔paleta, prompt, negativo, lente, apertura, LUFS/loudnorm. Inválido = no se enciende GPU (candado en el paso de despacho del bot). |
| Contrato por escena | `scripts/bocetista.mjs` | Firma `scene_spec.json` (hash SHA-256 por escena + del contrato) con foto (`temp_k` explícito en `cerebro_cine.mjs`), paleta, prompt EN, negativo y audio/DSP. |
| Thompson Sampling | `scripts/director_iterar.mjs` | Beta(α,β) por palanca; limpio α++, fallo β++ (evidencia idempotente por video/veredicto); siguiente experimento = argmax de la muestra Beta. |
| QC v3 | `scripts/qc_video.py` | Ruido residual, χ² color 4×4×4, parpadeo + **flujo óptico** (Farnebäck OpenCV si está; proxy block-matching SAD con Pillow si no) sobre frames consecutivos → `morphing_temporal`; identidad facial InsightFace (`buffalo_l`, coseno ≥0.65) guarded. |
| Meta-QA v2 | `scripts/meta_qa.py` | Cobertura/regresión/consistencia + **canary** (ruido σ=18 inyectado al AB2: si el QA no lo detecta, score=0 y `bloqueo_entregas=true`) + **CUSUM** del ruido medio por tick. |
| Idempotencia SHA-256 | `scripts/probar_modelos.mjs` | `sha256(URL + '\0' + archivo.gguf)` contra `tested_models.json`: si existe, aborta sin escribir guion ni gastar GPU. |
| Tendencias + PELT | `scripts/tendencias.py` | z-score + logística (igual que antes) + historial por tick + PELT (`ruptures`, guarded; fallback de ventanas) para picos vs cambio estructural. |
| DSP EBU R128 | `scripts/cerebro_cine.mjs` | `loudnormDosPasadas(medición)`: pasada 1 mide, pasada 2 normaliza `I=-16:TP=-1.0:LRA=11` linear=true; sidechain ducking −6 dB del ambiente bajo el diálogo. |

## Esquema `blackboard.db` (SQLite WAL)

```sql
tasks          (id PK, escena_id, estado, spec_hash, payload_json, creado_en, actualizado_en)
tested_models  (hash PK, modelo_id, archivo, url, probado_en, resultado, guion)
brain_health   (cerebro PK, fallos_consecutivos, circuito_hasta, ultimo_error, actualizado_en)
thompson_brazos(brazo PK, alpha, beta, actualizado_en)
qc_history     (id, generado_en, video, ruido, sim, problemas_json, cusum)
eventos        (id, ts, cerebro, tipo, detalle)
```

FSM: `PENDING → DRAFTED → RENDERING → QA_VERIFY → APPROVED | REJECTED`
(`REJECTED → DRAFTED` permite reintento con spec corregida).
Circuit breaker: 3 fallos seguidos → OPEN 30 min → el sistema sigue con
heurísticos locales.

La DB es binaria y efímera (ignorada por git); entre ticks viajan los espejos
JSON versionados: `blackboard_resumen.json`, `thompson_brazos.json`,
`tested_models.json`, `scene_spec.json`, `scene_spec_validacion.json`,
`tendencias_historial.json`.

## Correr un tick local

```bash
PYTHONPATH=/tmp/pydeps python3 scripts/qc_video.py
node scripts/director_iterar.mjs          # Thompson + sugerencias
PYTHONPATH=/tmp/pydeps python3 scripts/meta_qa.py   # canary + CUSUM
node scripts/bocetista.mjs                # SVG + prompts + scene_spec.json
python3 scripts/validar_scene_spec.py     # exit 1 si el contrato no firma
python3 scripts/bot_produccion.py         # FSM + Blackboard -> resumen
node scripts/reporte.mjs                  # reporte técnico vivo
python3 test/test_blueprint.py            # tests del blueprint (stdlib)
```

Dependencias opcionales (guarded, el tick nunca muere sin ellas):
`opencv-python` (Farnebäck real), `insightface` + modelo `buffalo_l`
(identidad facial), `ruptures` (PELT exacto). Sin ellas: proxy SAD,
identidad omitida y fallback de ventanas, respectivamente.
