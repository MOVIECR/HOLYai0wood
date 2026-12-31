# HOLYai0wood Studio · UNA SOLA CELDA CPU (Colab CPU 12 h · GPU Vigía)
# Entorno: NINGUNA (CPU) → Shift+Enter. Sin GPU, sin token, $0.00.
# Genera colab/HOLYai0wood_CPU_12H.ipynb con make_colab_cpu_notebook.py.

import json
import os
import subprocess
import sys
import time
from pathlib import Path

def sh(cmd, **kw):
    print("$", " ".join(map(str, cmd)), flush=True)
    return subprocess.run(list(map(str, cmd)), text=True, capture_output=True, **kw)

print("== A · AUDITORIA REAL CPU (12 h) ==", flush=True)
for cmd in (["nproc"], ["free", "-h"], ["df", "-h", "."]):
    r = sh(cmd)
    print((r.stdout or r.stderr).strip()[:800], flush=True)
gpu = Path("/dev/nvidia0").exists()
print("GPU_LOCAL:", gpu, "| MODO: CPU-only 12 h | COSTO: $0.00", flush=True)

print("== 1 · REPO Y DEPENDENCIAS ==", flush=True)
ROOT = Path("/content/HOLYai0wood")
if not ROOT.exists():
    r = sh(["git", "clone", "--branch", "arena/d26a3883-holyai0wood", "--single-branch",
            "https://github.com/MOVIECR/HOLYai0wood.git", str(ROOT)])
    if r.returncode: raise RuntimeError(r.stderr)
os.chdir(ROOT)
sh([sys.executable, "-m", "pip", "install", "-q", "-r", "requirements.txt"])
sys.path.insert(0, str(ROOT))
from python import pipeline as pl

print("== 2 · GUION MoA Y AUDITORIA ==", flush=True)
contract = pl.local_screenplay({
    "title": "Romero en ruinas",
    "genre": "zombis gore, blanco y negro con rojo saturado, 35mm, estilo Romero y Tarantino",
    "synopsis": "Una ciudad muerta. Elena y Clara, dos supervivientes, defienden una iglesia abandonada.",
    "num_scenes": 6, "clip_seconds": 10, "language": "es", "tone": "tenso",
    "continuity": "Elena_abrigo_gris_y_Clara_vestido_rojo", "lighting": "nocturna_fria",
    "dialogue": ["¿Quién queda ahí fuera?", "Cierra la puerta. No mires atrás.",
                 "¡No es humana!", "¡Atrás! ¡Atrás!", "Cuenta los cartuchos.", "Seguimos aquí."],
    "perfil": "local_low_vram",
})
guion, audit = pl.validate_guion(contract)
assert guion is not None, audit["errors"]
m = audit["metrics"]
print(f"PLANOS={len(guion.escenas)} FRAMES={m['total_frames']} | estimado VRAM/RAM="
      f"{m['vram_peak_mb']}/{m['ram_peak_mb']} MB | {m['ms_per_frame']} ms/frame | estado={m['estado']}", flush=True)
Path("guion_produccion.json").write_text(json.dumps(contract, ensure_ascii=False, indent=2), encoding="utf-8")

print("== 3 · BENCHMARK CPU REAL DE 1 FRAME (gate 12 h) ==", flush=True)
bench_cmd = [sys.executable, "python/cpu_benchmark.py", "--out", "data/cpu_benchmark.json"]
engine = os.environ.get("HOLY_CPU_ENGINE_CMD", "").strip()
if engine:
    bench_cmd += ["--engine-cmd", engine]
r = sh(bench_cmd)
print((r.stdout or r.stderr)[-2000:], flush=True)
assert r.returncode == 0, "benchmark CPU falló"
bench = json.loads(Path("data/cpu_benchmark.json").read_text(encoding="utf-8"))
print(f"MODO={bench['modo']} | inferencia_real={bench['inferencia_real']} | "
      f"ms/frame={bench['ms_por_frame_medido']} | 6 planos={bench['horas_estimadas_6_planos'] if 'horas_estimadas_6_planos' in bench else round(6*226*bench['ms_por_frame_medido']/3600000,2)} h", flush=True)

print("== 4 · PRODUCCION CPU (storyboard + concept frames + WAV) ==", flush=True)
started = time.perf_counter()
r = sh([sys.executable, "scripts/build_demo_film.py", "--contract", "guion_produccion.json",
        "--out", "data/demo/romero_en_ruinas_demo.mp4"])
print((r.stdout or r.stderr)[-1500:], flush=True)
elapsed_ms = round((time.perf_counter() - started) * 1000)
frames = m["total_frames"]
ms_concept = round(elapsed_ms / max(1, frames))
print(f"COMPOSICION CPU REAL: {frames} frames en {elapsed_ms} ms = {ms_concept} ms/frame", flush=True)

print("== 5 · TELEMETRIA CPU Y CALIBRACION ==", flush=True)
dir_real = Path("data/colab_real")
dir_real.mkdir(parents=True, exist_ok=True)
tel = dir_real / "guion_produccion.telemetria.jsonl"
recs = []
for i, escena in enumerate(guion.escenas, 1):
    recs.append({
        "proyecto_id": guion.proyecto_id, "plano_id": i, "frames": 226,
        "status": "ok_cpu_concept",
        "estimado": {"vram_peak_mb": m["vram_peak_mb"], "ram_peak_mb": m["ram_peak_mb"],
                     "ms_per_frame": m["ms_per_frame"]},
        "medido": {"vram_peak_mb": None, "ram_peak_mb": bench.get("ram_pico_mb_medido"),
                   "ms_per_frame": ms_concept},
        "modo": bench["modo"], "inferencia_real": bench["inferencia_real"],
        "preview": False, "presupuesto_usado_usd": 0.0,
    })
tel.write_text("\n".join(json.dumps(x, ensure_ascii=False) for x in recs) + "\n", encoding="utf-8")
sh([sys.executable, "scripts/receive_telemetry.py", "--inputs", str(tel)])
print("=== CALIBRACION_JSONL_INICIO (copia todo hasta FIN) ===", flush=True)
print(tel.read_text(encoding="utf-8").strip(), flush=True)
print("=== CALIBRACION_JSONL_FIN ===", flush=True)
print("LISTO · pega el bloque en el chat. Cuando Kaggle libere GPU, el Vigía lanza los 6 planos MiniMax-H3.", flush=True)
