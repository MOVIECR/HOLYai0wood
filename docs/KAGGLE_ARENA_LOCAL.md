# Kaggle + Arena.ai desde TU PC (Alternativa 2)

Documenta el camino que sí funciona con tu token, sin exponer credenciales en el chat ni depender del egress de este sandbox.

## Por qué el sandbox no puede hacerlo (evidencia literal de hoy)

Tu token está guardado fuera de Git en `~/.kaggle/access_token` (`chmod 600`) y se carga con `bash scripts/kaggle-env.sh`. Aun así:

```
curl https://www.kaggle.com/mcp
→ curl: (35) OpenSSL SSL_connect: SSL_ERROR_SYSCALL in connection to www.kaggle.com:443
→ HTTP 000

PYTHONPATH=/tmp/pydeps python3 -m kaggle kernels list -m
→ requests.exceptions.SSLError: HTTPSConnectionPool(host='api.kaggle.com', port=443):
  Max retries exceeded with url: /v1/security.OAuthService/IntrospectToken
  (Caused by SSLError(SSLZeroReturnError(6, 'TLS/SSL connection has been closed (EOF)')))

list_connector_tools("kaggle") → {"status": "unsupported"}
```

No es falta de credenciales: es el corte TLS de salida del sandbox hacia `kaggle.com` / `api.kaggle.com`, y Arena no habilita el conector MCP de Kaggle en esta conversación.

## Modelo de 3 lugares

| Lugar | Qué hace |
| --- | --- |
| **1 · Este chat (Arena Agent Mode)** | Auditó la arquitectura, generó `kaggle/ONE_CELL.py`, el contrato `data/guion_demo.json` y la calibración; **no ejecutó GPU**. |
| **2 · Tu PC** | Cliente con MCP (Claude Code / Cursor / Cline) usando la API de Arena como proveedor de modelos + MCP de Kaggle con tu token. |
| **3 · Kaggle** | Notebook T4×2 con `enable_gpu:true`, descarga de pesos, `sd.cpp` CUDA, render de los 6 planos y `guion_produccion.telemetria.jsonl`. |

## Paso a paso · Opción A: Claude Code (un comando)

1. En tu terminal local, crea una API key en `https://platform.arena.ai` → **API Keys → Create key** (cópiala una sola vez).
2. Exporta ambas claves **solo en tu shell local**:
   ```bash
   export ARENA_API_KEY="<TU_CLAVE_ARENA>"
   export KAGGLE_API_TOKEN="$(tr -d '\r\n' < ~/.kaggle/access_token)"
   ```
3. Conecta Claude Code a la API de Arena:
   ```bash
   curl -fsSL https://platform.arena.ai/setup.sh | bash
   ```
   (La API de Arena habla formato Anthropic en `https://api.arena.ai` y formato OpenAI en `https://api.arena.ai/v1`; modelo `arena-auto`.) Fuente: [Arena API docs](https://platform.arena.ai/docs/api).
4. Agrega el MCP remoto de Kaggle:
   ```bash
   claude mcp add --transport http kaggle https://www.kaggle.com/mcp \
     --header "Authorization: Bearer $KAGGLE_API_TOKEN"
   ```
5. Verifica:
   ```bash
   claude mcp list
   ```
   Debe aparecer `kaggle: https://www.kaggle.com/mcp (HTTP) ✓ Connected`.
6. Clona el repositorio en tu PC y abre Claude Code ahí:
   ```bash
   git clone -b arena/d26a3883-holyai0wood https://github.com/MOVIECR/HOLYai0wood.git
   cd HOLYai0wood && claude
   ```
7. Pega este prompt literal:
   ```
   Usa la herramienta MCP save_notebook de Kaggle con el archivo kaggle/ONE_CELL.py
   (léelo completo como texto), slug "<TU_USUARIO>/holyai0wood-h3-t4-demo",
   new_title "HOLYai0wood · Romero en ruinas · T4x2", language "python",
   kernel_type "notebook", is_private true, enable_gpu true, enable_internet true.
   Después llama get_notebook_info, crea la sesión con create_notebook_session,
   espera con get_notebook_session_status hasta COMPLETE y trae
   list_notebook_session_output + download_notebook_output_zip.
   ```
8. Copia el `log` y el contenido de `guion_produccion.telemetria.jsonl` y pégalos en este chat.

## Paso a paso · Opción B: Cursor / Cline (archivo JSON)

1. En tu PC: **Cursor → Settings → MCP → Add new MCP server** (o en Cline: **MCP Servers → Configure MCP Servers** → `cline_mcp_settings.json`).
2. Pega exactamente (el token NO va escrito; se lee de la variable de entorno):
   ```json
   {
     "mcpServers": {
       "kaggle": {
         "url": "https://www.kaggle.com/mcp",
         "type": "http",
         "headers": {
           "Authorization": "Bearer ${env:KAGGLE_API_TOKEN}"
         }
       }
     }
   }
   ```
   En Gemini CLI (`~/.gemini/settings.json`) usa `"httpUrl": "https://www.kaggle.com/mcp"` y `"${KAGGLE_API_TOKEN}"` (ver `docs/KAGGLE_MCP.md`).
3. En el mismo cliente, configura el proveedor de modelos **Arena**:
   - Base URL OpenAI-compatible: `https://api.arena.ai/v1`
   - API key: tu clave de `platform.arena.ai`
   - Modelo: `arena-auto`
4. Reinicia el cliente y ejecuta el prompt del paso 7 de la Opción A.

## Si prefieres no usar MCP (API directa desde tu PC)

```bash
bash scripts/kaggle_push.sh <TU_USARIO>
```
Ese script carga `~/.kaggle/access_token`, verifica `kaggle kernels list -m` y hace `kaggle kernels push` con `enable_gpu:true` / `enable_internet:true` / `private:true`. La guía de importación manual (3 clics en Kaggle) está en `docs/KAGGLE_IMPORT.md`.

## Cierre en este chat

Con el `log` + `guion_produccion.telemetria.jsonl` reales:
1. Aplico `python/calibrate.py` → `data/calibracion.json` (`vram_scale`, `ms_scale` medianos, `estimado` vs `medido` por plano).
2. Verifico que pesos + KV cache + VAE + 10% quepan en T4 16 GB con `/api/models/audit`.
3. Renderizo los 6 planos con MiniMax-H3 real y exporto el MP4 final a `$0.00`.
