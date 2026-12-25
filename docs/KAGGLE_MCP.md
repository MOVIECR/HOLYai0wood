# Kaggle MCP · lanzar el notebook con el MCP oficial

El MCP remoto de Kaggle es `https://www.kaggle.com/mcp` con autenticación `Authorization: Bearer <KGAT_…>`. Tu token está en `~/.kaggle/access_token` (`chmod 600`); **no lo pegues en archivos ni en el chat**.

## Configuración del cliente (reemplaza el token por la variable de entorno)
```bash
export KAGGLE_API_TOKEN="$(tr -d '\r\n' < ~/.kaggle/access_token)"
```

**Gemini CLI** (`~/.gemini/settings.json`):
```json
{
  "mcpServers": {
    "kaggle": {
      "transport": "http",
      "httpUrl": "https://www.kaggle.com/mcp",
      "headers": { "Authorization": "Bearer ${KAGGLE_API_TOKEN}" }
    }
  }
}
```

**VS Code** (`settings.json`):
```json
{
  "servers": {
    "kaggle": {
      "url": "https://www.kaggle.com/mcp",
      "type": "http",
      "headers": { "authorization": "Bearer ${KAGGLE_API_TOKEN}" }
    }
  }
}
```

**Claude Desktop** (`claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "kaggle": {
      "command": "npx",
      "args": ["mcp-remote", "https://www.kaggle.com/mcp",
               "--header", "Authorization: Bearer ${KAGGLE_API_TOKEN}"]
    }
  }
}
```

## Secuencia exacta de herramientas MCP para este proyecto

1. **`save_notebook`** — sube y ejecuta el código de `kaggle/ONE_CELL.py` (o `kaggle/holyai0wood_h3_t4.ipynb`):
```json
{
  "slug": "<TU_USUARIO>/holyai0wood-h3-t4-demo",
  "new_title": "HOLYai0wood · Romero en ruinas · T4x2",
  "text": "<contenido de kaggle/ONE_CELL.py>",
  "language": "python",
  "kernel_type": "notebook",
  "is_private": true,
  "enable_gpu": true,
  "enable_internet": true
}
```
Respuesta: `url`, `version_number`, `kernel_id`.

2. **`create_notebook_session`** (si quieres sesión interactiva):
```json
{
  "slug": "<TU_USUARIO>/holyai0wood-h3-t4-demo",
  "language": "python",
  "kernel_type": "notebook",
  "enable_internet": true
}
```
`machine_shape` se obtiene de `get_notebook_info` (no inventar valor).

3. **`get_notebook_session_status`** hasta `COMPLETE`.

4. **`list_notebook_session_output`** → devuelve `log` y los archivos de salida; descarga `guion_produccion.telemetria.jsonl` con `download_notebook_output` o `download_notebook_output_zip`.

Con ese `log` y ese JSONL, el auditor de HOLYai0wood aplica la calibración real (`vram_scale`, `ms_scale`) y se renderizan los 6 planos con MiniMax-H3.

## Cliente local con modelos de Arena + MCP de Kaggle
Guía literal paso a paso (Claude Code / Cursor / Cline + `https://api.arena.ai/v1`): `docs/KAGGLE_ARENA_LOCAL.md`.

## Estado en este sandbox
`list_connector_tools("kaggle")` → `unsupported`; la llamada directa a `www.kaggle.com/api/v1/...` → `HTTP 000`. El endpoint público `/.well-known/oauth-authorization-server` sí responde vía lectura web, pero el MCP requiere POST + cabecera `Authorization` y este entorno no dispone de esa herramienta. Por eso la configuración y la secuencia quedan listas para tu cliente MCP.
