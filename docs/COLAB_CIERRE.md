# Cierre de calibración desde Google Colab (literales 5 pasos)

Enlace exacto:
`https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_H3_T4.ipynb`

1. Abre ese enlace con tu cuenta de Google.
2. Menú **Entorno** → **Cambiar tipo de entorno** → en *Acelerador de hardware* elige **T4 GPU** → **Guardar**.
3. Menú **Entorno** → **Ejecutar todas** (atajo `Ctrl + F9`, en Mac `⌘ + F9`). Confirma el aviso de "Ejecutar de todos modos" si aparece.
4. Espera y verifica en la consola estas líneas (son la auditoría real, antes de bajar pesos):
   ```
   == A · AUDITORIA REAL DE HARDWARE ... ==
   GPU=... | VRAM=15360 MB | RAM=... MB | DISCO_LIBRE=... MB
   PERFIL AUTODETECTADO: ...
   estimado: VRAM .../... MB | RAM .../... MB | ... ms/frame | estado=optimo
   == 5 · RENDER MEDIDO (estimado vs medido por plano) ==
   ```
   Tiempo estimado: descarga de pesos + compilación `sd.cpp` CUDA 5–10 min + 6 planos ≈ 5–10 min.
5. Al terminar, la celda imprime:
   ```
   === CALIBRACION_JSONL_INICIO (copia todo hasta FIN) ===
   {"plano_id": 1, ... "estimado": {...}, "medido": {...}}
   ...
   === CALIBRACION_JSONL_FIN ===
   ```
   **Selecciona desde `CALIBRACION_JSONL_INICIO` hasta `CALIBRACION_JSONL_FIN` → `Ctrl+C` → pégalo en este chat.**

## Si prefieres no copiar de la consola
Panel izquierdo **Archivos** → carpeta `/content/HOLYai0wood` → botón derecho sobre `guion_produccion.telemetria.jsonl` → **Descargar** → adjunta ese archivo en este chat o súbelo a `data/colab_real/` en la rama (`.gitignore` permite `*.jsonl` ahí y en `data/kaggle_real/`). En cuanto aterrice ahí, el workflow `.github/workflows/calibracion.yml` lo detecta y escribe `data/calibracion.json` + `data/calibracion_informe.json` automáticamente. Verificado: con un JSONL sintético el run falla en el paso de calibración y **no escribe** `data/calibracion.json`.

## También desde el Studio (sin chat)
Abre el Studio (`http://localhost:3000`) → sección **03 · Telemetría & Viabilidad** → despliega **Importar telemetría real (JSONL de Colab / Kaggle T4)** → pega el bloque → **Calibrar con estas mediciones**. Endpoint: `POST /api/calibracion/import`; rechaza concept previews y mediciones sintéticas (`ms<10` sin VRAM).

## Si algo falla en Colab
Copia literalmente la línea de error de la consola (por ejemplo `FALLO descarga HF: ...` o `build sd.cpp rc: ...`) y pégala acá: el bucle ajusta repo/quant o flags de `sd-server` y regenera el notebook. No se inventan métricas: si no hay GPU real, no hay `medido`.
