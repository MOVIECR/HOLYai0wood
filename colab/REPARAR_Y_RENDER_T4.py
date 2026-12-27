# HOLYai0wood · CELDA DE REPARACIÓN T4 (sesión Colab ya abierta, $0)
# Corrige los 2 fallos vistos: cmake sin -S (rc=1) y clone a /content/sdcpp ya existente (rc=128).
# NO vuelve a descargar los 6,72 GB: reutiliza la caché de Hugging Face.
# Pega esta celda en Colab con acelerador T4 y ejecútala (Shift+Enter).

import glob, json, os, shutil, subprocess, sys, time
from pathlib import Path

print("HOLYai0wood REPARACION T4 v3.5 · cmake -S · submodulos ggml · ultra gore color", flush=True)

def sh(cmd):
    print("$", " ".join(map(str, cmd)), flush=True)
    return subprocess.run(list(map(str, cmd)), text=True, capture_output=True)

WORK = Path("/content")
ROOT = WORK / "HOLYai0wood"
if not (ROOT / "python" / "pipeline.py").exists():
    r = sh(["git", "clone", "--branch", "arena/d26a3883-holyai0wood", "--single-branch",
            "https://github.com/MOVIECR/HOLYai0wood.git", str(ROOT)])
    if r.returncode: raise RuntimeError(r.stderr)
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))

print("== A · HARDWARE REAL ==")
for cmd in (["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"], ["free", "-h"], ["df", "-h", "."]):
    print((sh(cmd).stdout or sh(cmd).stderr).strip()[:600], flush=True)
gpu_probe = sh(["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"])
if gpu_probe.returncode != 0 or not gpu_probe.stdout.strip():
    raise RuntimeError("SIN GPU: Entorno -> Cambiar tipo de entorno -> T4 GPU -> Guardar -> ejecutar de nuevo.")
vram = int(gpu_probe.stdout.strip().splitlines()[0].rsplit(",", 1)[-1])
assert vram >= 8000, f"VRAM insuficiente: {vram} MB"
print("VRAM MB:", vram, flush=True)

print("== 1 · CONTRATO ULTRA GORE A TODO COLOR ==")
from python import pipeline as pl
contract = pl.local_screenplay({
    "title": "Romero en ruinas",
    "genre": "zombis ultra gore a todo color, sangre arterial, desgarros y vísceras, sin blanco y negro, 35mm, estilo Romero y Tarantino",
    "synopsis": "Una ciudad muerta. Elena y Clara, dos supervivientes, defienden una iglesia abandonada.",
    "num_scenes": 6, "clip_seconds": 10, "language": "es", "tone": "tenso",
    "continuity": "Elena_abrigo_gris_y_Clara_vestido_rojo",
    "lighting": "nocturna_fria_con_contraluz_rojo_y_amber",
    "dialogue": ["¿Quién queda ahí fuera?", "Cierra la puerta. No mires atrás.",
                 "¡No es humana!", "¡Atrás! ¡Atrás!", "Cuenta los cartuchos.", "Seguimos aquí."],
    "perfil": "local_low_vram", "modelo": "unsloth/MiniMax-H3-GGUF:Q2_K",
})
guion, audit = pl.validate_guion(contract)
assert guion is not None, audit["errors"]
m = audit["metrics"]
print(f"PLANOS={len(guion.escenas)} FRAMES={m['total_frames']} | estimado VRAM/RAM={m['vram_peak_mb']}/{m['ram_peak_mb']} MB | {m['ms_per_frame']} ms/frame | estado={m['estado']}", flush=True)
Path("guion_produccion.json").write_text(json.dumps(contract, ensure_ascii=False, indent=2), encoding="utf-8")

print("== 2 · PESOS EN CACHÉ (sin re-descargar) ==")
from huggingface_hub import hf_hub_download
REPO = "unsloth/MiniMax-H3-GGUF"
found = glob.glob("/root/.cache/huggingface/hub/models--unsloth--MiniMax-H3-GGUF/snapshots/*/minimax_h3_fl2va_pruned-Q2_K.gguf")
weights = Path(found[0]) if found else Path(hf_hub_download(REPO, "minimax_h3_fl2va_pruned-Q2_K.gguf"))
llm = Path(hf_hub_download(REPO, "qwen3vl_32b_minimax_h3-Q2_K_M.gguf"))
vae = Path(hf_hub_download(REPO, "vae/minimax_h3_video_vae_fp16.safetensors"))
avae = Path(hf_hub_download(REPO, "vae/minimax_h3_audio_vae_fp32.safetensors"))
print("pesos locales:", weights.name, llm.name, vae.name, avae.name, flush=True)

print("== 3 · REPARAR CLONE + COMPILAR sd.cpp CUDA ==")
build = WORK / "sdcpp"
if not (build / "CMakeLists.txt").is_file():
    print("clone previo incompleto (rc=128): limpiando /content/sdcpp", flush=True)
    shutil.rmtree(build, ignore_errors=True)
    rc = sh(["git", "clone", "--depth", "1", "https://github.com/leejet/stable-diffusion.cpp.git", str(build)])
    if rc.returncode: raise RuntimeError("git clone: " + (rc.stderr or "")[-800:])
else:
    print("sdcpp ya presente: reutilizando", flush=True)
if not (build / "ggml" / "CMakeLists.txt").is_file():
    print("inicializando submodule ggml...", flush=True)
    assert not sh(["git", "-C", str(build), "submodule", "update", "--init", "--recursive", "--depth", "1", "ggml"]).returncode
env_path = "/usr/local/cuda/bin:" + os.environ.get("PATH", "")
os.environ["PATH"] = env_path
if (build / "build/bin/sd-server").is_file():
    print("build sd.cpp rc: 0 (binario ya compilado, reutilizando)", flush=True)
else:
    jobs = max(1, min(2, os.cpu_count() or 2))
    flags = ("-DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON -DSD_SERVER_BUILD_FRONTEND=OFF "
             "-DSD_CUDA_CUTLASS_PATH= -DSD_WEBP=OFF -DSD_WEBM=OFF -DSD_OPUS=OFF")
    print("compilando CUDA con -j2 (CPU: aviso «GPU sin usar» normal hasta arrancar sd-server)", flush=True)
    build_sh = (f"set -o pipefail; cmake -S {build} -B {build}/build {flags} "
                f"&& cmake --build {build}/build -j{jobs} 2>&1 "
                f"| tee {WORK}/build.log "
                f"| grep --line-buffered -E '^\\[ *[0-9]+%\\]|error:|Error|fatal error|Built target'")
    r = subprocess.run(["bash", "-lc", build_sh], text=True)
    print("build sd.cpp rc:", r.returncode, flush=True)
    assert r.returncode == 0, "compilación sd.cpp falló; revisa stderr arriba"

srv_bin = build / "build" / "bin" / "sd-server"
assert srv_bin.exists(), f"no apareció {srv_bin}"
srv = subprocess.Popen([str(srv_bin),
                        "--diffusion-model", str(weights), "--llm", str(llm),
                        "--vae", str(vae), "--audio-vae", str(avae),
                        "--listen-ip", "127.0.0.1", "--listen-port", "8368",
                        "--backend", "cuda0", "--params-backend", "disk", "--max-vram", "-1",
                        "--sampling-method", "euler", "--cfg-scale", "1"],
                       stdout=(WORK / "sd_server.log").open("w"), stderr=subprocess.STDOUT)
engine_ok = False
for _ in range(90):
    if srv.poll() is not None: break
    if sh(["curl", "-s", "-m", "1", "http://127.0.0.1:8368/sdcpp/v1/capabilities"]).stdout:
        engine_ok = True
        break
    time.sleep(1)
print("sd-server listo:", engine_ok, "pid:", srv.pid, "rc:", srv.poll(), flush=True)
if not engine_ok:
    print("== sd_server.log (tail) ==", flush=True)
    print((WORK / "sd_server.log").read_text(errors="replace")[-2500:], flush=True)
assert engine_ok, "sd-server no respondió: revisa /content/sd_server.log"

print("== 4 · RENDER MEDIDO POR PLANO (inferencia_real:true) ==")
r = sh([sys.executable, "python/pipeline.py", "--contract", "guion_produccion.json",
        "--out", "guion_produccion.json", "--render", "--engine-url",
        "http://127.0.0.1:8368", "--width", "768", "--height", "448", "--measure"])
print((r.stdout or "")[-3000:], flush=True)
if r.returncode: print("pipeline stderr:", (r.stderr or "")[-1500:], flush=True)

print("== 5 · CALIBRACION_JSONL ==")
tel = Path("guion_produccion.telemetria.jsonl")
if tel.exists():
    print(tel.read_text(encoding="utf-8"), flush=True)
else:
    print("SIN TELEMETRIA REAL: no se fabrican metricas.", flush=True)
