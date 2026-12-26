# Puente GitHub Actions → Kaggle T4×2 (Opción A · 100% en la nube)

**Ya está funcionando el disparador.** Al pushear `.github/workflows/run-kaggle.yml` a esta rama, GitHub creó el workflow `id=468555151` y ejecutó el run `51863784692` (`event: push`, `state: active`). Llegó hasta el paso 3 y se detuvo con un único motivo: falta el secreto `KAGGLE_API_TOKEN`.

Evidencia del run `51863784692` (vía `gh api .../actions/runs/.../jobs`):
```
step: Set up job                                   completed success
step: Checkout de la rama                          completed success
step: Python 3.11 + cliente oficial Kaggle         completed failure   ← falta KAGGLE_API_TOKEN
step: Push + ejecucion en Kaggle T4x2 ...          completed skipped
step: Subir artifacto                              completed success
```

## Paso a paso literal (solo 2 acciones en tu navegador)

1. Abre `https://github.com/MOVIECR/HOLYai0wood` → pestaña **Settings** → lateral **Secrets and variables** → **Actions** → botón **New repository secret**.
   - **Name:** `KAGGLE_API_TOKEN` (exacto, sin espacios)
   - **Secret:** el contenido de `~/.kaggle/access_token` en tu PC (`cat ~/.kaggle/access_token`, copias y pegas; **no lo pegues en este chat**).
   - Botón **Add secret**.
2. Abre pestaña **Actions** → izquierda **HOLYai0wood Studio · Puente Kaggle T4x2** → botón **Run workflow** → rama `arena/d26a3883-holyai0wood` → **Run workflow**.
   *(Alternativa: cualquier `git push` a esta rama también dispara el puente automáticamente.)*

## Qué hace el workflow sin que hagas nada más

1. Instala `requirements.txt` (incluye `kaggle` y `kagglehub`) y escribe el token en `$HOME/.kaggle/access_token` (`chmod 600`) **solo dentro del runner**.
2. Verifica `kaggle kernels list -m`, infiere tu usuario de Kaggle y ejecuta `bash scripts/kaggle_push.sh <USUARIO>` → sube `kaggle/ONE_CELL.py` como kernel privado con `enable_gpu:true`, `enable_internet:true`.
3. Kaggle T4×2 ejecuta la celda: auditoría real VRAM/RAM → `auto_select_model` → pesos HF → compila `sd.cpp` CUDA → `sd-server :8368` → `pipeline.py --render --measure` → `calibrate.py`.
4. El runner hace polling `kaggle kernels output` y `kaggle kernels status` hasta descargar `guion_produccion.telemetria.jsonl` y `guion_produccion.json`.
5. Sube el artifacto `kaggle-telemetria` y hace commit a `data/kaggle_real/` en esta rama con mensaje `[skip-kaggle]` (para no re-dispararse en bucle).

## Cierre

Cuando el run termine en **success**, ábreme el archivo `data/kaggle_real/guion_produccion.telemetria.jsonl` (o pega aquí su contenido + el `status.txt`): aplico `python/calibrate.py`, revalido `/api/models/audit` contra T4 16 GB y ensamblo los 6 planos reales de MiniMax-H3 → MP4 final a **$0.00**.

## Nota sobre permisos
El disparador por push y el artefacto funcionan con el GITHUB_TOKEN del repo. Si el paso final de commit falla por permiso de escritura, el artifacto `kaggle-telemetria` igual queda descargable en la página del run (y puedes habilitar **Settings → Actions → General → Workflow permissions → Read and write permissions**). El token de Kaggle nunca se escribe en el repositorio.
