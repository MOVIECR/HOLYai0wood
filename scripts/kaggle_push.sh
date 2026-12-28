#!/usr/bin/env bash
# Lanza el notebook T4×2 en Kaggle usando KAGGLE_API_TOKEN (~/.kaggle/access_token).
# Ejecutar donde kaggle.com sea alcanzable (el sandbox de Arena bloquea kaggle.com).
# Uso: bash scripts/kaggle_push.sh <tu_usuario_de_kaggle> [slug]
# Sin slug: actualiza el kernel existente holyai0wood-studio-romero-en-ruinas-t4x2.
set -euo pipefail
USERNAME="${1:?Uso: bash scripts/kaggle_push.sh <tu_usuario_de_kaggle> [slug]}"
SLUG="${2:-holyai0wood-studio-romero-en-ruinas-t4x2}"
ROOT="$(cd "$(dirname "$(realpath "$0")")/.." && pwd)"
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT

cp "$ROOT/kaggle/holyai0wood_h3_t4.ipynb" "$BUILD/"
cat > "$BUILD/kernel-metadata.json" <<EOF
{
  "id": "${USERNAME}/${SLUG}",
  "title": "HOLYai0wood · Romero en ruinas · T4x2",
  "code_file": "holyai0wood_h3_t4.ipynb",
  "language": "python",
  "kernel_type": "notebook",
  "is_private": true,
  "enable_gpu": true,
  "enable_internet": true,
  "machine_shape": "NvidiaTeslaT4",
  "dataset_sources": [],
  "kernel_sources": [],
  "competition_sources": []
}
EOF

echo "Verificando token y conectividad con Kaggle..."
bash "$ROOT/scripts/kaggle-env.sh" python3 -m kaggle kernels list -m
echo "Lanzando notebook en GPU T4×2..."
bash "$ROOT/scripts/kaggle-env.sh" python3 -m kaggle kernels push -p "$BUILD"
echo "Notebook: https://www.kaggle.com/code/${USERNAME}/${SLUG}"
