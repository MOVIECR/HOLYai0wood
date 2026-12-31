# Lanzar en Kaggle con tu API token (1 comando)

Tu token `KGAT_…` está guardado en `~/.kaggle/access_token` (`chmod 600`) y `scripts/kaggle-env.sh` lo carga sin escribirlo en el repo. **Este sandbox no tiene salida a `kaggle.com`** (`HTTP 000`, verificado con `curl` y con `python3 -m kaggle`), así que el lanzamiento debe ejecutarse en tu computadora, donde Kaggle sí responde.

## Paso único en tu terminal
```bash
python3 -m pip install kaggle
git clone https://github.com/MOVIECR/HOLYai0wood.git && cd HOLYai0wood
git checkout arena/d26a3883-holyai0wood
# Copia tu ~/.kaggle/access_token aquí si aún no lo tienes (chmod 600)
bash scripts/kaggle_push.sh <TU_USUARIO_DE_KAGGLE>
```

Eso sube `kaggle/holyai0wood_h3_t4.ipynb` con `enable_gpu: true`, `enable_internet: true` y `is_private: true`, y lo ejecuta en Kaggle. El notebook ya hace:

1. `nvidia-smi`, `free -h`, `df -h .` → **A** real.
2. `git clone` de esta rama + `pip install pydantic httpx`.
3. Carga/validación de `guion_produccion.json` (audit `estado: optimo`).
4. Render por plano con muestreo `nvidia-smi` + purga de caché/temp.
5. `python/calibrate.py` → `data/calibracion.json`.

## Qué me devuelves
Abre el notebook en Kaggle → pestaña **Output** / **Logs** y copia aquí:
- las líneas de `nvidia-smi` y `free -h`, y
- el contenido de `guion_produccion.telemetria.jsonl`.

Con eso aplico `vram_scale` / `ms_scale` reales al auditor y ajusto la celda `--engine-cmd` con la ruta exacta de tus pesos para renderizar los 6 planos con audio y video de MiniMax-H3.

## Alternativa sin terminal
Kaggle → **+ Create** → **New Notebook** → Accelerator **T4 x2** → pega las celdas del tutorial que te envié en el chat y pégame la salida de `nvidia-smi` / `free -h`.
