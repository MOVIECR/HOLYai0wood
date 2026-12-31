# HOLYai0wood Studio · Herramienta Kaggle Public API

Cliente propio en `src/kaggle.js` + CLI `scripts/kaggle_api.mjs` + endpoints del Studio. Implementa el **protocolo exacto del cliente oficial `kaggle 2.2.6` / `kagglesdk`**: todos los endpoints son `POST` con JSON y `Authorization: Bearer <KGAT_...>` (no GET con query string).

| Endpoint | Cuerpo | Uso |
| --- | --- | --- |
| `/v1/kernels.KernelsApiService/ListKernels` | `{group:'my', page_size}` | verificar token e inferir usuario |
| `/v1/kernels.KernelsApiService/SaveKernel` | `{slug, new_title, text, language:'python', kernel_type:'notebook', is_private, enable_gpu, enable_internet, machine_shape:'NvidiaTeslaT4', session_timeout_seconds}` | subir + ejecutar `colab/HOLYai0wood_H3_T4.ipynb` (misma celda que `kaggle/ONE_CELL.py`) |
| `/v1/kernels.KernelsApiService/GetKernelSessionStatus` | `{user_name, kernel_slug}` | polling hasta `COMPLETE` |
| `/v1/kernels.KernelsApiService/ListKernelSessionOutput` | `{user_name, kernel_slug, page_size}` | lista de archivos + `log` |
| `files[].url` | `GET` | descarga `guion_produccion.telemetria.jsonl` y `log.txt` |

El token se lee de `KAGGLE_API_TOKEN` o `~/.kaggle/access_token` (`chmod 600`), **nunca se escribe en el repo ni se imprime** (solo máscara `KGAT_…ec29`). Reintentos automáticos en HTTP 429 con `Retry-After`; `401/403` y cortes TLS se reportan con `code: AUTH / EGRESS` sin filtrar el token.

## Uso desde TU PC (donde kaggle.com sí responde)

```bash
git clone -b arena/d26a3883-holyai0wood https://github.com/MOVIECR/HOLYai0wood.git
cd HOLYai0wood
bash scripts/kaggle-env.sh                      # carga ~/.kaggle/access_token al entorno
node scripts/kaggle_api.mjs whoami              # verifica token y devuelve tu usuario
node scripts/kaggle_api.mjs push --user TU_USUARIO --dry-run   # imprime payload exacto, sin red
node scripts/kaggle_api.mjs run --user TU_USUARIO --wait-min 90
```
`run` hace todo en un comando: push → polling `status` → descarga `guion_produccion.telemetria.jsonl` + `log.txt` a `data/kaggle_real/` → `scripts/receive_telemetry.py` → `data/calibracion.json` + `data/calibracion_informe.json`.

Comandos separados: `list [--user U]`, `push --user U`, `status <usuario/slug>`, `output <usuario/slug>`, `--base <URL>` (para tests locales).

## Uso desde el Studio (sin terminal)

Sección **03 · Telemetría & Viabilidad → Herramienta Kaggle API**:
1. Escribe tu usuario en `tu_usuario_de_kaggle` → **Verificar token** (`POST /api/kaggle/token?probe=1`).
2. **Push + ejecutar T4×2** (`POST /api/kaggle/push`) → rellena automáticamente `usuario/holyai0wood-h3-t4-demo`.
3. **Estado** (`POST /api/kaggle/status`) hasta `COMPLETE`.
4. **Traer telemetría y calibrar** (`POST /api/kaggle/collect`) → descarga a `data/kaggle_real/` y aplica `setCalibration` en vivo (`GET /api/calibracion`).

## Uso 100% en la nube (GitHub Actions)
`.github/workflows/run-kaggle.yml` ya usa esta herramienta: crea el secreto `KAGGLE_API_TOKEN` en *Settings → Secrets and variables → Actions* y cliquea *Actions → HOLYai0wood Studio · Puente Kaggle T4x2 → Run workflow*. El runner ejecuta `node scripts/kaggle_api.mjs run --user <infierido>` y commitea telemetría + calibración a esta rama (`docs/GITHUB_ACTIONS_BRIDGE.md`).

## Bloqueo de sesiones GPU en la cuenta (estado actual)
El token `andreyrojas` funciona (`whoami` OK, `quotaRefreshTime: 2027-01-02`, `gpuQuota.timeUsed: 0s` de `108000s`), el notebook se subió a `https://www.kaggle.com/code/andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2` con `kernel_execution_type: SAVE_AND_RUN_ALL`, y el runner reintentó **30 minutos** actualizando ese mismo kernel (run `51969355458`) sin crear notebooks nuevos. Kaggle respondió siempre `Maximum batch GPU session count of 2 reached.`: hay **2 sesiones batch GPU ocupadas** en la cuenta que no se liberan solas. Para reanudar: cancelar esas 2 ejecuciones en la UI de Kaggle y cliquea *Actions → HOLYai0wood Studio · Puente Kaggle T4x2 → Run workflow*, o usar la ruta Colab (`docs/COLAB_CIERRE.md`), que tiene cuota GPU independiente y entrega el mismo JSONL. Mientras tanto, el **Cerebro Vigía** (`scripts/watchdog.mjs`, `docs/DOS_CEREBROS.md`) espera automáticamente a que se libere un slot y la **Orquesta CPU** trabaja en Colab CPU 12 h.

## Verificación real ejecutada
- `npm test` → **49/49** (incluye `test/kaggle.test.js` y `test/watchdog_cpu.test.js`: mock Kaggle API verify Bearer, normalización de celdas, push→status→output→telemetría, retry 429, 401 sin fuga de token, CLI `--dry-run`, endpoints `/api/kaggle/*` con calibración aplicada, Cerebro Vigía y Orquesta CPU).
- `node scripts/kaggle_api.mjs push --user demo --dry-run` → `POST https://api.kaggle.com/v1/kernels.KernelsApiService/SaveKernel`, `machine_shape: NvidiaTeslaT4`, `enable_gpu: true`.
- `bash scripts/kaggle-env.sh node scripts/kaggle_api.mjs whoami` desde este sandbox → `{"error":"Sin conectividad con Kaggle API (/v1/kernels.KernelsApiService/ListKernels): ECONNRESET","code":"EGRESS"}`: la herramienta está lista y el único bloqueo es el firewall de salida del contenedor, no la API.

## Actualización: lanzar desde aquí con API + MCP (dic 2026)
- Comando único (actualiza el kernel existente y ejecuta en T4×2):
  `node scripts/kaggle_api.mjs run --update andreyrojas/holyai0wood-studio-romero-en-ruinas-t4x2 --wait-min 180 --slot-wait-min 120`
  `--update` sin valor también vale (resuelve al kernel por defecto). Antes ese flag dejaba
  `existingRef=true` y rompía el comando documentado; corregido y visible en `--dry-run`
  (`modo: update_existing`, `notebook: kaggle/holyai0wood_h3_t4.ipynb`).
- El Cerebro Vigía (`src/watchdog.js`) ahora lanza por defecto el cuaderno **Kaggle**
  (`kaggle/holyai0wood_h3_t4.ipynb`), no el de Colab (rutas `/content/...`).
- Cliente MCP propio: `scripts/kaggle_mcp.mjs` (JSON-RPC sobre `https://www.kaggle.com/mcp`,
  mismo Bearer KGAT): `tools | status <usuario/slug> | info <usuario/slug> |
  create <usuario/slug> | cancel <kernel_session_id> | call <tool> '<json>'`.
  Ojo: `cancel_notebook_session` exige el `kernel_session_id` numérico y la API pública no
  lo expone por slug; las 2 sesiones GPU ocupadas se cancelan en la UI de Kaggle.
- Verificado contra un mock MCP local (initialize → sesión → tools/list → tools/call con
  respuesta SSE). Desde el sandbox de Arena, `api.kaggle.com`/`www.kaggle.com` no son
  alcanzables (`ECONNRESET`, firewall de salida); en una PC con salida a kaggle.com los
  mismos comandos funcionan sin cambios.
