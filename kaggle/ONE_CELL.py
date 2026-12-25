# HOLYai0wood · UNA SOLA CELDA PARA KAGGLE T4×2 ($0)
# Copia y pega TODO este bloque en la primera celda de un notebook de Kaggle,
# selecciona Accelerator = T4 x2 y pulsa Shift+Enter. Sin terminal, sin tokens.

import json
import os
import subprocess
import sys
import time
from pathlib import Path

def sh(cmd, **kw):
    print("$", " ".join(map(str, cmd)), flush=True)
    return subprocess.run(list(map(str, cmd)), text=True, capture_output=True, **kw)

print("== A · HARDWARE ==")
for cmd in (["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"],
            ["free", "-h"], ["df", "-h", "."]):
    r = sh(cmd)
    print((r.stdout or r.stderr).strip()[:1000], flush=True)

vram = int(sh(["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"]).stdout.splitlines()[0])
PERFIL = "kaggle_t4" if vram >= 12000 else "local_low_vram"
print("VRAM MB:", vram, "| perfil:", PERFIL, flush=True)

print("== 1 · DEPENDENCIAS Y REPO ==")
sh([sys.executable, "-m", "pip", "install", "-q", "-r", "requirements.txt"])
ROOT = Path("/kaggle/working/HOLYai0wood")
if not ROOT.exists():
    r = sh(["git", "clone", "https://github.com/MOVIECR/HOLYai0wood.git", str(ROOT)])
    if r.returncode: raise RuntimeError(r.stderr)
sh(["git", "-C", str(ROOT), "checkout", "arena/d26a3883-holyai0wood"])
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))
from python import pipeline as pl

print("== 2 · GUION Y AUDITORIA ==")
contract = pl.local_screenplay({
    "title": "Romero en ruinas",
    "genre": "zombis gore, blanco y negro con rojo saturado, 35mm, estilo Romero y Tarantino",
    "synopsis": "Una ciudad muerta. Elena y Clara, dos supervivientes, defienden una iglesia abandonada.",
    "num_scenes": 6, "clip_seconds": 10, "language": "es", "tone": "tenso",
    "continuity": "Elena_abrigo_gris_y_Clara_vestido_rojo", "lighting": "nocturna_fria",
    "dialogue": ["¿Quién queda ahí fuera?", "Cierra la puerta. No mires atrás.",
                 "¡No es humana!", "¡Atrás! ¡Atrás!", "Cuenta los cartuchos.", "Seguimos aquí."],
    "perfil": PERFIL,
})
guion, audit = pl.validate_guion(contract)
assert guion is not None, audit["errors"]
Path("guion_produccion.json").write_text(json.dumps(contract, ensure_ascii=False, indent=2), encoding="utf-8")
print("estado:", audit["metrics"]["estado"], "| VRAM/RAM pico:",
      audit["metrics"]["vram_peak_mb"], "/", audit["metrics"]["ram_peak_mb"], "MB",
      "| ms/frame:", audit["metrics"]["ms_per_frame"], flush=True)

print("== 3 · DESCUBRIR PESOS (sin nombres inventados) ==")
try:
    from huggingface_hub import HfApi, hf_hub_download
    api = HfApi()
    files = api.list_repo_files("unsloth/MiniMax-H3-GGUF")
    want = "Q4_K_M" if vram >= 12000 else ("Q4_K_S" if vram >= 9000 else "Q3_K_M")
    picks = [f for f in files if want.lower() in f.lower() and f.lower().endswith(".gguf")]
    print("candidatos Q4_K:", picks[:5], flush=True)
    if picks:
        weights = hf_hub_download("unsloth/MiniMax-H3-GGUF", picks[0])
        print("pesos:", weights, flush=True)
except Exception as exc:
    print("descarga HF no completada:", exc, flush=True)

print("== 4 · MOTOR Y RENDER ==")
engine_ok = False
if sh(["bash", "-lc", "command -v cmake && command -v nvcc"]).returncode == 0:
    r = sh(["bash", "-lc",
            "git clone --depth 1 https://github.com/leejet/stable-diffusion.cpp.git /kaggle/working/sdcpp "
            "&& cmake -B /kaggle/working/sdcpp/build -DSD_CUDA=ON "
            "&& cmake --build /kaggle/working/sdcpp/build -j"])
    print("build sd.cpp rc:", r.returncode, (r.stderr or "")[-800:], flush=True)
    if r.returncode == 0 and "weights" in globals():
        srv = subprocess.Popen(["/kaggle/working/sdcpp/build/bin/sd-server", "-m", weights,
                                "--host", "127.0.0.1", "--port", "8368", "--lowvram",
                                "--disable-pinned-memory"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(30):
            if sh(["curl", "-s", "-m", "1", "http://127.0.0.1:8368/sdcpp/v1/capabilities"]).stdout:
                engine_ok = True
                break
            time.sleep(1)
        print("sd-server listo:", engine_ok, flush=True)

if engine_ok:
    sh([sys.executable, "python/pipeline.py", "--contract", "guion_produccion.json",
        "--out", "guion_produccion.json", "--render", "--engine-url", "http://127.0.0.1:8368"])
else:
    print("Motor GPU no iniciado: se genera la demo reproducible en concept frames.", flush=True)
    sh([sys.executable, "scripts/build_demo_film.py", "--contract", "guion_produccion.json",
        "--out", "data/demo/romero_en_ruinas_demo.mp4"])

print("== 5 · TELEMETRIA Y CALIBRACION ==", flush=True)
tel = Path("guion_produccion.telemetria.jsonl")
if tel.exists():
    print(tel.read_text(encoding="utf-8")[-3000:], flush=True)
    sh([sys.executable, "python/calibrate.py", "--inputs", str(tel), "--out", "data/calibracion.json"])
print("LISTO · pega esta salida en el chat para calibrar el auditor.", flush=True)
