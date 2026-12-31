#!/usr/bin/env bash
# Launch sd-server (stable-diffusion.cpp) for HOLYai0wood.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODEL_DIR="${MODEL_DIR:-$ROOT/models}"
SD_LISTEN_IP="${SD_LISTEN_IP:-127.0.0.1}"
SD_LISTEN_PORT="${SD_LISTEN_PORT:-8368}"
BUILD_DIR="${BUILD_DIR:-$ROOT/vendor/build}"

find_server() {
  if [ -n "${SD_SERVER_PATH:-}" ]; then
    if [ -x "$SD_SERVER_PATH" ]; then printf '%s\n' "$SD_SERVER_PATH"; return 0; fi
    echo "SD_SERVER_PATH is set but not executable: $SD_SERVER_PATH" >&2
    return 1
  fi
  for candidate in \
    "$ROOT/vendor/stable-diffusion.cpp/build/bin/Release/sd-server" \
    "$ROOT/vendor/stable-diffusion.cpp/build/bin/sd-server" \
    "$BUILD_DIR/bin/Release/sd-server" \
    "$BUILD_DIR/bin/sd-server" \
    "$ROOT/bin/sd-server" \
    "$(command -v sd-server 2>/dev/null || true)"; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then printf '%s\n' "$candidate"; return 0; fi
  done
  return 1
}

if ! SERVER="$(find_server)"; then
  echo "sd-server not found." >&2
  echo "Run 'bash scripts/setup.sh' first, or set SD_SERVER_PATH=/path/to/sd-server" >&2
  exit 1
fi

ARGS=(
  --model-dir "$MODEL_DIR"
  --listen-ip "$SD_LISTEN_IP"
  --listen-port "$SD_LISTEN_PORT"
)
if [ -n "${SD_API_KEY:-}" ]; then ARGS+=(--api-key "$SD_API_KEY"); fi
if [ -n "${SD_EXTRA_ARGS:-}" ]; then read -r -a EXTRA <<< "$SD_EXTRA_ARGS"; ARGS+=("${EXTRA[@]}"); fi

echo "Starting $SERVER"
echo "  models : $MODEL_DIR"
echo "  listening: $SD_LISTEN_IP:$SD_LISTEN_PORT"
echo "  studio : http://localhost:${PORT:-3000}"
exec "$SERVER" "${ARGS[@]}" "$@"
