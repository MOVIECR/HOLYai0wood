#!/usr/bin/env bash
# Carga KAGGLE_API_TOKEN desde ~/.kaggle/access_token si no está en el entorno.
# Nunca escribe credenciales dentro del repositorio.
set -euo pipefail
if [ -z "${KAGGLE_API_TOKEN:-}" ] && [ -f "$HOME/.kaggle/access_token" ]; then
  export KAGGLE_API_TOKEN="$(tr -d '\r\n' < "$HOME/.kaggle/access_token")"
fi
if [ -z "${KAGGLE_API_TOKEN:-}" ]; then
  echo "KAGGLE_API_TOKEN ausente: export KAGGLE_API_TOKEN=... o guarda ~/.kaggle/access_token (chmod 600)" >&2
  exit 1
fi
exec "$@"
