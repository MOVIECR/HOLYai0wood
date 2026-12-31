#!/usr/bin/env bash
# Fetch and build leejet/stable-diffusion.cpp (sd-server) for HOLYai0wood.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDCPP_DIR="${SDCPP_DIR:-$ROOT/vendor/stable-diffusion.cpp}"
SDCPP_REF="${SDCPP_REF:-master}"
BUILD_DIR="${BUILD_DIR:-$ROOT/vendor/build}"
SD_BACKEND="${SD_BACKEND:-cpu}"
JOBS="${JOBS:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}"

REPO="https://github.com/leejet/stable-diffusion.cpp.git"

need() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required tool: $1" >&2
    echo "Install CMake, Git and a C++ compiler first (e.g. 'sudo apt install build-essential cmake git')." >&2
    exit 1
  }
}
need git
need cmake

if ! command -v c++ >/dev/null 2>&1 && ! command -v clang++ >/dev/null 2>&1; then
  echo "Missing C++ compiler (g++ or clang++)." >&2
  exit 1
fi

echo "==> [1/3] Fetching stable-diffusion.cpp ($SDCPP_REF) into $SDCPP_DIR"
if [ ! -d "$SDCPP_DIR/.git" ]; then
  git clone --depth 1 --branch "$SDCPP_REF" "$REPO" "$SDCPP_DIR"
else
  git -C "$SDCPP_DIR" fetch --depth 1 origin "$SDCPP_REF"
  git -C "$SDCPP_DIR" checkout "$SDCPP_REF"
fi

# Initialise the required submodules (skip heavy optional ones unless needed).
cd "$SDCPP_DIR"
for submodule in ggml thirdparty/libwebp thirdparty/libwebm examples/server/frontend; do
  git submodule update --init --depth 1 "$submodule" || echo "Warning: optional submodule $submodule unavailable" >&2
done
if [ "$SD_BACKEND" = "cuda" ]; then
  git submodule update --init --depth 1 thirdparty/cutlass || true
fi

echo "==> [2/3] Configuring CMake (backend: $SD_BACKEND)"
BACKEND_FLAG=""
case "$SD_BACKEND" in
  cpu)     ;;
  cuda)    BACKEND_FLAG="-DSD_CUDA=ON" ;;
  vulkan)  BACKEND_FLAG="-DSD_VULKAN=ON" ;;
  metal)   BACKEND_FLAG="-DSD_METAL=ON" ;;
  hipblas) BACKEND_FLAG="-DSD_HIPBLAS=ON" ;;
  opencl)  BACKEND_FLAG="-DSD_OPENCL=ON" ;;
  sycl)    BACKEND_FLAG="-DSD_SYCL=ON" ;;
  musa)    BACKEND_FLAG="-DSD_MUSA=ON" ;;
  *) echo "Unknown SD_BACKEND: $SD_BACKEND" >&2; exit 1 ;;
esac

cmake -S "$SDCPP_DIR" -B "$BUILD_DIR" \
  -DCMAKE_BUILD_TYPE=Release \
  -DSD_BUILD_EXAMPLES=ON \
  $BACKEND_FLAG \
  ${CMAKE_ARGS:-}

echo "==> [3/3] Building sd-server with $JOBS jobs"
cmake --build "$BUILD_DIR" --target sd-server --config Release -j "$JOBS"

echo
echo "Build complete. Find the binary with:"
echo "  find $BUILD_DIR -name 'sd-server*' -type f"
echo
echo "Next steps:"
echo "  1. Put model weights in $ROOT/models/ (checkpoints/, diffusion_models/, text_encoders/, vae/, ...)"
echo "  2. Run: SD_SERVER_PATH=<path-to-sd-server> npm run engine"
echo "  3. Run: npm start  →  http://localhost:\${PORT:-3000}"
