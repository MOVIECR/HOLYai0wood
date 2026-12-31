#!/usr/bin/env bash
# A: genera las 5 líneas de hardware exactas que necesita el auditor de memoria.
# Sin credenciales ni datos del proyecto. Pega la salida en el chat.
set -uo pipefail
echo "== GPU =="
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader
else
  echo "nvidia-smi: no disponible"
fi
echo "== RAM =="
free -h 2>/dev/null || echo "free: no disponible"
echo "== DISCO =="
df -h .
echo "== CMAKE =="
cmake --version 2>/dev/null | head -1 || echo "cmake: no disponible"
echo "== CUDA =="
nvcc --version 2>/dev/null | tail -1 || echo "nvcc: no disponible"
echo "== MOTOR LOCAL (127.0.0.1:8368) =="
curl -s -m 2 -o /dev/null -w "sd-server HTTP %{http_code}\n" http://127.0.0.1:8368/sdcpp/v1/capabilities || echo "sd-server: no responde"
