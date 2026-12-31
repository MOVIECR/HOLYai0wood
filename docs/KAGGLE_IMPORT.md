# Importar el notebook a Kaggle en 3 clics (sin terminal ni token)

> Vista general de todas las vías GPU reales (Kaggle API/MCP/Import, Colab 1 clic, PC local): `docs/RUTA_GPU_REAL.md`.

1. Abre `https://www.kaggle.com` y entra a tu cuenta.
2. **+ Create** → **Import Notebook** → pestaña **GitHub** → pega:
   ```
   https://github.com/MOVIECR/HOLYai0wood/blob/arena/d26a3883-holyai0wood/kaggle/holyai0wood_h3_t4.ipynb
   ```
3. **Import** → panel derecho → **Accelerator: T4 x2** → **Run All**.

Alternativa de **una sola celda** (si prefieres no importar): crea **New Notebook** → **T4 x2** → pega todo `kaggle/ONE_CELL.py` → **Shift + Enter**.

En ambos casos, copia de vuelta la salida de `nvidia-smi` / `free -h` y `guion_produccion.telemetria.jsonl` para aplicar la calibración real y renderizar los 6 planos con video/audio de MiniMax-H3.
