# HOLYai0wood · UNA SOLA CELDA · Kaggle T4x2 / Colab T4 / PC con GPU ($0)
# Copia y pega TODO este bloque en la primera celda, elige acelerador T4 GPU
# y pulsa Shift+Enter. Sin terminal, sin tokens, sin claves.
# Misma celda genera colab/HOLYai0wood_H3_T4.ipynb (make_colab_notebook.py).

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

VERSION = "v4.0 · binario CUDA12 precompilado · ultra gore a todo color"
print("HOLYai0wood CELDA", VERSION, flush=True)

def sh(cmd, **kw):
    print("$", " ".join(map(str, cmd)), flush=True)
    return subprocess.run(list(map(str, cmd)), text=True, capture_output=True, **kw)

print("== A · AUDITORIA REAL DE HARDWARE (antes de asignar cualquier bloque) ==")
for cmd in (["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"],
            ["free", "-h"], ["df", "-h", "."]):
    r = sh(cmd)
    print((r.stdout or r.stderr).strip()[:1000], flush=True)

probe_gpu = sh(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"])
if probe_gpu.returncode != 0 or not probe_gpu.stdout.strip():
    raise RuntimeError("SIN GPU EN ESTA SESION: Colab -> Entorno -> Cambiar tipo de entorno -> "
                       "Acelerador T4 GPU -> Guardar (reinicia) -> ejecutar de nuevo. nvidia-smi no existe.")
gpu_line = probe_gpu.stdout.strip().splitlines()[0]
vram = int(gpu_line.rsplit(",", 1)[-1].strip())
meminfo = dict(line.split(":") for line in Path("/proc/meminfo").read_text().splitlines() if ":" in line)
ram = int(meminfo["MemTotal"].split()[0]) // 1024
disk = shutil.disk_usage(Path.cwd()).free // (1024 * 1024)
print(f"GPU={gpu_line} | VRAM={vram} MB | RAM={ram} MB | DISCO_LIBRE={disk} MB", flush=True)
if vram < 8000:
    raise RuntimeError(f"VRAM insuficiente ({vram} MB): se requieren >= 8000 MB para MiniMax-H3")

# Perfil segun VRAM y RAM reales (nunca segun suposicion)
PERFIL = ("local_high_vram" if vram >= 14000 and ram >= 24000
          else "kaggle_t4" if vram >= 12000 and ram >= 16000
          else "local_low_vram")
print("PERFIL AUTODETECTADO:", PERFIL, flush=True)

print("== 1 · REPO Y DEPENDENCIAS ==")
WORK = Path("/kaggle/working") if Path("/kaggle/working").exists() else (
       Path("/content") if Path("/content").exists() else Path.cwd())
ROOT = WORK / "HOLYai0wood"
if not ROOT.exists():
    r = sh(["git", "clone", "--branch", "arena/d26a3883-holyai0wood", "--single-branch",
            "https://github.com/MOVIECR/HOLYai0wood.git", str(ROOT)])
    if r.returncode: raise RuntimeError(r.stderr)
os.chdir(ROOT)
r = sh([sys.executable, "-m", "pip", "install", "-q", "-r", "requirements.txt"])
if r.returncode: raise RuntimeError("pip install falló: " + (r.stderr or "")[-800:])
sys.path.insert(0, str(ROOT))
from python import pipeline as pl

print("== 2 · CONTRATO + AUDITORIA DE HUELLA ANTES DE DESCARGAR PESOS ==")
auto = pl.auto_select_model(PERFIL)
print("modelo automatico:", auto[0] if auto else "NINGUNO Cabe", flush=True)
if auto is None:
    raise RuntimeError("Ningun checkpoint cabe en VRAM/RAM reales: abortar sin descargar GB")
modelo = auto[0]
metrics = auto[1]
print(f"estimado: VRAM {metrics['vram_peak_mb']}/{metrics['vram_budget_mb']} MB | "
      f"RAM {metrics['ram_peak_mb']}/{metrics['ram_budget_mb']} MB | "
      f"{metrics['ms_per_frame']} ms/frame | estado={metrics['estado']}", flush=True)
assert metrics["vram_peak_mb"] <= vram and metrics["ram_peak_mb"] <= ram, "excede hardware real"

CONTRATO_NOMBRE = os.environ.get("HOLY_GUION", "guion_produccion.json")
_ruta_contrato = ROOT / CONTRATO_NOMBRE
if CONTRATO_NOMBRE != "guion_produccion.json" and _ruta_contrato.exists():
    contract = json.loads(_ruta_contrato.read_text(encoding="utf-8"))
    print(f"contrato externo: {CONTRATO_NOMBRE} ({len(contract.get('escenas', []))} planos)", flush=True)
else:
    contract = pl.local_screenplay({
        "title": "Romero en ruinas",
        "genre": "zombis ultra gore a todo color, sangre arterial y viscera, sin blanco y negro, 35mm, estilo Romero y Tarantino",
        "synopsis": "Una ciudad muerta. Elena y Clara, dos supervivientes, defienden una iglesia abandonada.",
        "num_scenes": 6, "clip_seconds": 10, "language": "es", "tone": "tenso",
        "continuity": "Elena_abrigo_gris_y_Clara_vestido_rojo", "lighting": "nocturna_fria",
        "dialogue": ["¿Quién queda ahí fuera?", "Cierra la puerta. No mires atrás.",
                     "¡No es humana!", "¡Atrás! ¡Atrás!", "Cuenta los cartuchos.", "Seguimos aquí."],
        "perfil": PERFIL, "modelo": modelo,
    })
guion, audit = pl.validate_guion(contract)
assert guion is not None, audit["errors"]
m = audit["metrics"]
print(f"PLANOS={len(guion.escenas)} FRAMES={m['total_frames']} | "
      f"estimado VRAM/RAM={m['vram_peak_mb']}/{m['ram_peak_mb']} MB | "
      f"{m['ms_per_frame']} ms/frame | ~{m['estimated_render_minutes']} min | "
      f"estado={m['estado']} | costo=$0.00", flush=True)
assert m["estado"] == "optimo", "auditoria rechazo el bloque"
Path(CONTRATO_NOMBRE).write_text(json.dumps(contract, ensure_ascii=False, indent=2), encoding="utf-8")

print("== 3 · DESCARGAR PESOS EXACTOS DEL CHECKPOINT AUDITADO ==")
repo, quant = modelo.split(":", 1)
weights = None
try:
    from huggingface_hub import HfApi, hf_hub_download
    files = HfApi().list_repo_files(repo)
    picks = [f for f in files if quant.lower() in f.lower() and f.lower().endswith(".gguf")]
    print("repo:", repo, "| quant:", quant, "| archivos:", picks[:5], flush=True)
    if picks:
        weights = hf_hub_download(repo, picks[0])
        # MiniMax-H3 requiere 4 componentes (difusor, LLM/Qwen3-VL, VAE video, VAE audio).
        llm = hf_hub_download(repo, "qwen3vl_32b_minimax_h3-Q2_K_M.gguf")
        vae = hf_hub_download(repo, "vae/minimax_h3_video_vae_fp16.safetensors")
        avae = hf_hub_download(repo, "vae/minimax_h3_audio_vae_fp32.safetensors")
        print("pesos locales:", weights, llm, vae, avae, flush=True)
except Exception as exc:
    print("FALLO descarga HF:", repr(exc), flush=True)

print("== 4 · sd-server CUDA12 (binario oficial precompilado, sin compilar) ==")
import glob
import zipfile
engine_ok = False
srv_bin = WORK / "sdcpp/build/bin/sd-server"
if srv_bin.is_file():
    print("build sd.cpp rc: 0 (binario ya compilado, reutilizando)", flush=True)
elif weights:
    REL = "master-1339-75c49f8"
    URL = (f"https://github.com/leejet/stable-diffusion.cpp/releases/download/{REL}/"
           f"sd-master-75c49f8-bin-Linux-Ubuntu-24.04-x86_64-cuda12.zip")
    z = WORK / "sdcpp_cuda12.zip"; out = WORK / "sdcpp_prebuilt"
    print("descargando sd-server CUDA12 precompilado (sin compilar)...", flush=True)
    r_dl = sh(["curl", "-fL", "--retry", "2", "-o", str(z), URL])
    print("descarga binario rc:", r_dl.returncode, flush=True)
    if r_dl.returncode == 0 and z.stat().st_size > 100_000_000:
        out.mkdir(exist_ok=True)
        # OJO symlinks: extractall() los aplana a texto ("libcudart.so.12: file too short").
        if sh(["unzip", "-oq", str(z), "-d", str(out)]).returncode == 0:
            print("zip extraido con unzip (symlinks OK)", flush=True)
        else:
            import stat as _stat
            with zipfile.ZipFile(z) as zf:
                for info in zf.infolist():
                    destino = out / info.filename
                    if info.is_dir():
                        destino.mkdir(parents=True, exist_ok=True)
                    elif info.external_attr >> 16 & _stat.S_IFLNK:
                        destino.parent.mkdir(parents=True, exist_ok=True)
                        destino.unlink(missing_ok=True)
                        destino.symlink_to(zf.read(info.filename).decode("utf-8", "replace"))
                    else:
                        zf.extract(info, out)
        found_bin = glob.glob(str(out / "**" / "sd-server"), recursive=True)
        if found_bin:
            srv_bin = Path(found_bin[0]); os.chmod(srv_bin, 0o755)
            libs = {str(p.parent) for p in out.rglob("libcudart.so*")}
            if libs:
                os.environ["LD_LIBRARY_PATH"] = ":".join(sorted(libs) + [os.environ.get("LD_LIBRARY_PATH", "")])
            print("sd-server precompilado:", srv_bin, "| libcudart:", bool(libs), flush=True)
# Último recurso: compilar desde fuente con progreso en vivo (sin capturar salida).
if weights and not srv_bin.is_file():
    if sh(["bash", "-lc", "export PATH=/usr/local/cuda/bin:$PATH; command -v cmake && command -v nvcc"]).returncode != 0:
        print("cmake ausente: instalando cmake/ninja via pip ($0)", flush=True)
        sh([sys.executable, "-m", "pip", "install", "-q", "cmake", "ninja"])
    build = WORK / "sdcpp"
    if not (build / "CMakeLists.txt").is_file():
        print("sdcpp incompleto o inexistente: limpiando y clonando de nuevo", flush=True)
        shutil.rmtree(build, ignore_errors=True)
        rc_clone = sh(["git", "clone", "--depth", "1",
                       "https://github.com/leejet/stable-diffusion.cpp.git", str(build)])
        if rc_clone.returncode:
            raise RuntimeError("git clone sd.cpp falló: " + (rc_clone.stderr or "")[-800:])
    if not (build / "ggml" / "CMakeLists.txt").is_file():
        print("inicializando submodule ggml...", flush=True)
        r_sm = sh(["git", "-C", str(build), "submodule", "update", "--init", "--recursive", "--depth", "1", "ggml"])
        if r_sm.returncode: raise RuntimeError("git submodule ggml: " + (r_sm.stderr or "")[-800:])
    jobs = max(1, min(2, os.cpu_count() or 2))
    cmake_flags = ("-DSD_CUDA=ON -DSD_BUILD_EXAMPLES=ON -DSD_SERVER_BUILD_FRONTEND=OFF "
                   "-DSD_CUDA_CUTLASS_PATH= -DSD_WEBP=OFF -DSD_WEBM=OFF -DSD_OPUS=OFF")
    cmake_cmd = f"cmake -S {build} -B {build}/build {cmake_flags}"
    if Path("/usr/local/cuda/bin/nvcc").exists():
        cmake_cmd += " -DCMAKE_CUDA_COMPILER=/usr/local/cuda/bin/nvcc -DCUDAToolkit_ROOT=/usr/local/cuda"
    assert " -S " in cmake_cmd, "cmake requiere -S <fuente>"
    build_sh = (f"set -o pipefail; export PATH=/usr/local/cuda/bin:$PATH; "
                f"{cmake_cmd} && cmake --build {build}/build -j{jobs} 2>&1 | tee {WORK}/build.log "
                f"| grep --line-buffered -E '^\\[ *[0-9]+%\\]|error:|Error|fatal error|Built target'")
    r = subprocess.run(["bash", "-lc", build_sh], text=True)
    print("build sd.cpp rc:", r.returncode, flush=True)
    if r.returncode == 0:
        srv_bin = build / "build/bin/sd-server"
if weights and srv_bin.is_file():
    cmd = [str(srv_bin),
           "--diffusion-model", str(weights), "--llm", str(llm),
           "--vae", str(vae), "--audio-vae", str(avae),
           "--listen-ip", "127.0.0.1", "--listen-port", "8368",
           "--backend", "cuda0", "--params-backend", "disk", "--max-vram", "-1",
           "--sampling-method", "euler", "--cfg-scale", "1"]
    srv = subprocess.Popen(cmd, stdout=(WORK / "sd_server.log").open("w"),
                           stderr=subprocess.STDOUT)
    for _ in range(600):
        if srv.poll() is not None: break
        if sh(["curl", "-s", "-m", "1", "http://127.0.0.1:8368/sdcpp/v1/capabilities"]).stdout:
            engine_ok = True
            break
        time.sleep(1)
    print("sd-server listo:", engine_ok, "| pid:", srv.pid, "| rc:", srv.poll(),
          "| log:", WORK / "sd_server.log", flush=True)
    if not engine_ok:
        print("== sd_server.log (tail) ==", flush=True)
        print((WORK / "sd_server.log").read_text(errors="replace")[-2500:], flush=True)
else:
    print("sin pesos o sin binario: no se inicia motor GPU", flush=True)

print("== 5 · RENDER MEDIDO (estimado vs medido por plano) ==")
if engine_ok:
    # Calibracion real primero: 1 plano por defecto, con timeout amplio por job
    # (un plano real en T4 tarda >600 s; HOLY_MAX_PLANOS=0 renderiza el corto completo).
    os.environ.setdefault("HOLY_SDCPP_TIMEOUT_S", "3600")
    max_planos = os.environ.get("HOLY_MAX_PLANOS", "1")
    r = sh([sys.executable, "python/pipeline.py", "--contract", CONTRATO_NOMBRE,
            "--out", CONTRATO_NOMBRE, "--render", "--engine-url",
            "http://127.0.0.1:8368", "--width", "768", "--height", "448", "--measure",
            "--max-planos", max_planos])
    print((r.stdout or "")[-3000:], flush=True)
    if r.returncode: print("pipeline stderr:", (r.stderr or "")[-1500:], flush=True)
else:
    print("SIN RENDER GPU REAL: no se fabrican metricas medidas.", flush=True)

print("== 6 · TELEMETRIA Y CALIBRACION ==")
tel = Path(CONTRATO_NOMBRE).with_suffix(".telemetria.jsonl")
planos_ok = 0
if tel.exists():
    lineas = [json.loads(x) for x in tel.read_text(encoding="utf-8").splitlines() if x.strip()]
    for rec in lineas:
        if not rec.get("preview"):
            planos_ok += int(rec.get("status") == "ok")
            print(f"plano {rec['plano_id']}: {rec['status']} | estimado {rec['estimado']} | "
                  f"medido {rec['medido']} | delta {rec['delta']}", flush=True)
    # Kaggle solo expone como outputs la raiz de /kaggle/working: copiar alli
    # telemetria y MP4 para que la API los recoja sin quedarse en subcarpeta.
    try:
        shutil.copy(tel, WORK / tel.name)
        for mp4 in list(ROOT.glob("*.mp4")) + list((ROOT / "data" / "python_shots").glob("*.mp4")):
            shutil.copy(mp4, WORK / mp4.name)
    except Exception as exc:
        print("copia a raiz de outputs fallo (no critica):", repr(exc), flush=True)
    sh([sys.executable, "scripts/receive_telemetry.py", "--inputs", str(tel)])
    print("=== CALIBRACION_JSONL_INICIO (copia todo hasta FIN) ===", flush=True)
    print(tel.read_text(encoding="utf-8").strip(), flush=True)
    print("=== CALIBRACION_JSONL_FIN ===", flush=True)
if not engine_ok:
    raise RuntimeError("SIN RENDER GPU REAL: sd-server no arranco; se marca ERROR a proposito para no fingir un exito vacio (revisar log de arriba)")
if not planos_ok:
    raise RuntimeError("SIN RENDER GPU REAL: sd-server arranco pero ningun plano termino ok en el tiempo dado (revisar el timeout y el progreso [sdcpp] en el log); no se finge exito")
print("LISTO · pega el bloque CALIBRACION_JSONL en el chat o en la caja de Importar telemetria del Studio.", flush=True)
