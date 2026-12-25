# Ruta GPU real ($0) · Tres vías funcionales

El objetivo no es "usar Kaggle": es **medir VRAM/RAM/ms-frame reales en GPU T4 16 GB, calibrar el auditor y renderizar los 6 planos con MiniMax-H3**. Si una vía está cortada, se ejecuta la siguiente; las tres producen **exactamente el mismo** `guion_produccion.json` y `guion_produccion.telemetria.jsonl` porque comparten `kaggle/ONE_CELL.py`.

## Qué hace la celda antes de asignar cualquier bloque (supervisión)

1. `nvidia-smi`, `/proc/meminfo` y `df -h .`: imprime VRAM/RAM/disco **reales**.
2. Aborta si VRAM < 8000 MB.
3. Elige perfil por VRAM+RAM reales (`local_high_vram` / `kaggle_t4` / `local_low_vram`) y llama `pl.auto_select_model(PERFIL)`.
4. Imprime `estimado` (`weights + KV cache + VAE + 10%`, con offload TE) y **se niega a descargar pesos** si excede VRAM o RAM reales.
5. Compila `stable-diffusion.cpp` con CUDA, arranca `sd-server :8368` con `--offload-to-cpu --max-vram <vram-1GB> --lowvram --disable-pinned-memory --fast-disk`.
6. Ejecuta `python/pipeline.py --render --engine-url ... --measure`: imprime `estimado` vs `medido` y `delta` **por plano**, purga caché tras cada plano y genera `data/calibracion.json` con `python/calibrate.py`.
7. Si no hay pesos/CUDA, **no fabrica métricas medidas** y lo dice explícitamente.

---

## Vía 1 · Kaggle API (`kaggle Push`) — tu token, tu PC

```bash
pip install -r requirements.txt
bash scripts/kaggle_push.sh <TU_USUARIO>
```
El script lee `~/.kaggle/access_token`, ejecuta `kaggle kernels list -m` y hace `kaggle kernels push` con `enable_gpu:true`, `enable_internet:true`, `private:true`. Luego en `kaggle.com/code/<TU_USUARIO>/holyai0wood-h3-t4-demo`: **Settings → Accelerator: T4 x2 → Run All**.

## Vía 2 · Kaggle API vía MCP (tu cliente local + Arena API)
Instrucciones literales (Claude Code / Cursor / Cline + `https://api.arena.ai/v1`): `docs/KAGGLE_MCP.md` y `docs/KAGGLE_ARENA_LOCAL.md`. Una sola llamada `save_notebook` con `text` = `kaggle/ONE_CELL.py`, seguida de `create_notebook_session` → `get_notebook_session_status` → `list_notebook_session_output`.

## Vía 3 · Kaggle Import Notebook (3 clics, sin token)
`docs/KAGGLE_IMPORT.md`: **New Notebook → File → Import Notebook → pegar**
`https://github.com/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/kaggle/holyai0wood_h3_t4.ipynb` → **T4 x2 → Run All**.

## Vía 4 · Colab 1 clic (si Kaggle te bloquea el acceso)
1. Abre: `https://colab.research.google.com/github/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/colab/HOLYai0wood_H3_T4.ipynb`
2. **Entorno → Cambiar tipo de entorno → Acelerador de hardware: T4 GPU → Guardar**.
3. **Entorno de ejecución → Ejecutar todas** (`Ctrl + F9`).
4. Panel **Archivos** → `/content/HOLYai0wood/guion_produccion.telemetria.jsonl` → descarga.

> En Colab la RAM libre suele ser ~13 GB: `auto_select_model` baja automáticamente a `Q2_K` / `FITQ-compact` para no reventar RAM.

## Vía 5 · PC local con GPU NVIDIA ($0)
```bash
git clone -b arena/d26a3883-holyai0wood https://github.com/MOVIECR/HOLYai0wood.git
cd HOLYai0wood && pip install -r requirements.txt
bash scripts/probe-hardware.sh
# pega kaggle/ONE_CELL.py en un .py y ejecútalo, o:
python3 python/pipeline.py --brief data/brief_demo.json --out guion_produccion.json \
  --render --engine-url http://127.0.0.1:8368 --measure
```

## Cierre en este chat (idéntico para las 5 vías)
Pega el bloque `CALIBRACION_JSONL_INICIO … FIN` que imprime la celda (o el contenido de `guion_produccion.telemetria.jsonl`). También puedes pegarlo en el Studio (**03 · Telemetría & Viabilidad → Importar telemetría real → Calibrar**) o subir el archivo a `data/colab_real/` / `data/kaggle_real/` para que `.github/workflows/calibracion.yml` lo calibre solo. Guía literal de Colab: `docs/COLAB_CIERRE.md`. Con eso:
- `python/calibrate.py` → `data/calibracion.json` (`vram_scale`, `ms_scale`, medianos `estimado`/`medido`).
- `/api/models/audit` revalida pesos + KV + VAE contra T4 16 GB / 16 GB RAM.
- Se renderizan y ensamblan los 6 planos reales de MiniMax-H3 → MP4 final, **$0.00**.

## Estado del sandbox de Arena
`github.com`, `api.github.com` y `pypi.org` responden `200`; `www.kaggle.com/mcp`, `huggingface.co`, `colab.research.google.com` y `raw.githubusercontent.com` devuelven `000` (corte TLS de salida), y `/dev/dri` + `/dev/nvidia*` no existen. `list_connector_tools("kaggle")` → `unsupported`. Por eso la GPU se ejecuta en tu PC / Kaggle / Colab y la calibración se cierra acá con la telemetría real.
