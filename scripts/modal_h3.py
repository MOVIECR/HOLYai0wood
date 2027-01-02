#!/usr/bin/env python3
"""HOLYai0wood · Ruta Modal (GPU serverless) para MiniMax-H3 real.

Mismo flujo que ONE_CELL v4.0 (binario CUDA12 precompilado + 4 componentes
GGUF + sd-server --params-backend disk), ejecutado en contenedores Modal:

  1) preparar_pesos (CPU, sin GPU): descarga binario + 25,6 GB de pesos a un
     Volumen persistente (~$0,02 de CPU; se reutiliza en cada run).
  2) renderizar (GPU T4 o L4): arranca sd-server desde el Volumen, renderiza
     los 6 planos del contrato y devuelve telemetría medida por plano.
  3) La CLI local descarga los MP4 + telemetria.jsonl y aplica
     scripts/receive_telemetry.py (misma calibración honesta que Kaggle).

Token (NUNCA en el chat): ~/.modal.toml o MODAL_TOKEN_ID + MODAL_TOKEN_SECRET
(modal.com -> Settings -> Tokens). Precios verificados en modal.com/pricing:
T4 $0.000150/s (~$0,54/h), L4 $0.000206/s (~$0,74/h); plan Starter incluye
$30/mes de cómputo. Este script NO gasta nada sin `--run` explícito.

Uso:
  python3 scripts/modal_h3.py --dry-run            # plan + coste estimado, $0
  python3 scripts/modal_h3.py --run --gpu L4       # ejecución real (con token)
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO_HF = "unsloth/MiniMax-H3-GGUF"
REL_BINARIO = "master-1352-400a530"
URL_BINARIO = (f"https://github.com/leejet/stable-diffusion.cpp/releases/download/{REL_BINARIO}/"
               f"sd-master-400a530-bin-Linux-Ubuntu-24.04-x86_64-cuda12.zip")
VOL_NOMBRE = "holyai0wood-h3"
VOL_PATH = "/vol"
COMPONENTES = [
    "minimax_h3_fl2va_pruned-Q2_K.gguf",
    "qwen3vl_32b_minimax_h3-Q2_K_M.gguf",
    "vae/minimax_h3_video_vae_fp16.safetensors",
    "vae/minimax_h3_audio_vae_fp32.safetensors",
]
# Precios de lista modal.com/pricing (USD/segundo, verificados dic 2026).
GPU_PRECIO_S = {"A100-80GB": 0.000747, "T4": 0.000150, "L4": 0.000206}
CREDITOS_INCLUIDOS_USD = 30.0  # plan Starter, cómputo/mes
RAM_PRECIO_GIB_S = 0.00000222    # $/GiB/s (16 GiB en las funciones de render)
MS_FRAME_ESTIMADO = 202        # estimación previa (Colab v3.4); NO es calibración
FPS = 24
ANCHO, ALTO, PASOS = 768, 448, 8




def costo_render_usd(segundos_gpu: float, gpu: str, ram_gib: float = 16) -> float:
    """Costo estimado GPU+RAM de render (la preparación de pesos suma ~$0,02 una vez)."""
    return float(segundos_gpu) * GPU_PRECIO_S[gpu] + float(ram_gib) * float(segundos_gpu) * RAM_PRECIO_GIB_S + 0.02


def cargar_guion(ruta: str | Path) -> dict:
    return json.loads(Path(ruta).read_text(encoding="utf-8"))


def plan(guion: dict, gpu: str = "L4", max_planos: int = 0) -> dict:
    if gpu not in GPU_PRECIO_S:
        raise ValueError(f"GPU no soportada: {gpu} (usa {sorted(GPU_PRECIO_S)})")
    escenas = (guion.get("escenas") or [])[:max_planos] if max_planos and max_planos > 0 else (guion.get("escenas") or [])
    frames = [17 * max(0, (round(float(e.get("duracion_segundos", 10)) * FPS) - 5) // 17) + 5 for e in escenas]
    total_frames = sum(frames)
    horas_gpu = total_frames * MS_FRAME_ESTIMADO / 3_600_000
    costo_gpu = horas_gpu * 3600 * GPU_PRECIO_S[gpu]
    return {
        "backend": "modal",
        "gpu": gpu,
        "precio_usd_hora": round(GPU_PRECIO_S[gpu] * 3600, 2),
        "escenas": len(escenas),
        "frames_totales": total_frames,
        "estimacion_sin_calibrar": {
            "ms_por_frame": MS_FRAME_ESTIMADO,
            "horas_gpu_render": round(horas_gpu, 3),
            "costo_gpu_usd_aprox": round(costo_gpu, 2),
            "costo_total_con_cpu_ram_usd_aprox": round(costo_gpu * 1.3 + 0.05, 2),
        },
        "creditos_incluidos_mes_usd": CREDITOS_INCLUIDOS_USD,
        "volumen": VOL_NOMBRE,
        "componentes": COMPONENTES,
        "binario": URL_BINARIO,
        "nota": "Si tu workspace Starter no ha consumido los $30 incluidos del mes, "
                "el coste en efectivo es $0 (se descuenta de créditos incluidos).",
    }


def token_presente(env=os.environ, home: Path | None = None) -> bool:
    if env.get("MODAL_TOKEN_ID") and env.get("MODAL_TOKEN_SECRET"):
        return True
    casa = home or Path.home()
    return (casa / ".modal.toml").exists()


def _log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------------------
# Cuerpo compartido dentro del contenedor Modal (stdlib + huggingface_hub).
# Se define como funciones planas para poder testear la lógica fuera de Modal.
# ---------------------------------------------------------------------------

def descargar_si_falta(destino: Path, url: str) -> bool:
    if destino.is_file() and destino.stat().st_size > 0:
        return False
    destino.parent.mkdir(parents=True, exist_ok=True)
    _log(f"descargando {url} -> {destino}")
    subprocess.run(["curl", "-fL", "--retry", "2", "-o", str(destino), url], check=True)
    return True



def _extraer_zip(origen: Path, destino: Path) -> None:
    """Extrae preservando symlinks (libcudart.so -> .so.12): extractall los aplana."""
    r = subprocess.run(["unzip", "-oq", str(origen), "-d", str(destino)], capture_output=True)
    if r.returncode == 0:
        return
    import stat as _stat
    import zipfile
    destino.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(origen) as zf:
        for info in zf.infolist():
            ruta = destino / info.filename
            if info.is_dir():
                ruta.mkdir(parents=True, exist_ok=True)
            elif info.external_attr >> 16 & _stat.S_IFLNK:
                ruta.parent.mkdir(parents=True, exist_ok=True)
                ruta.unlink(missing_ok=True)
                ruta.symlink_to(zf.read(info.filename).decode("utf-8", "replace"))
            else:
                zf.extract(info, destino)


def preparar_en_volumen(vol: Path) -> dict:
    """Descarga binario + pesos al Volumen si faltan. Devuelve inventario."""
    from huggingface_hub import hf_hub_download

    pesos_dir = vol / "weights"
    bin_dir = vol / "sdcpp_prebuilt_1352"
    pesos_dir.mkdir(parents=True, exist_ok=True)
    for nombre in COMPONENTES:
        destino = pesos_dir / Path(nombre).name
        if not destino.is_file():
            hf_hub_download(REPO_HF, nombre, local_dir=str(pesos_dir))
    elegido = None
    try:
        from huggingface_hub import HfApi
        _archivos = HfApi().list_repo_files(REPO_HF)
        def _pick(*flags, evitar=()):
            for _f in _archivos:
                _lf = _f.lower()
                if _lf.endswith(".gguf") and all(x in _lf for x in flags) and not any(x in _lf for x in evitar):
                    return _f
            return None
        elegido = (_pick("t2va", "q4_k_m")
                   or _pick("fl2va", "q4_k_m", evitar=("pruned",))
                   or _pick("fl2va", "q4_k_m")
                   or _pick("t2va"))
        if elegido and not (pesos_dir / Path(elegido).name).is_file():
            hf_hub_download(REPO_HF, elegido, local_dir=str(pesos_dir))
        if elegido:
            (pesos_dir / "_modelo_elegido.txt").write_text(elegido, encoding="utf-8")
    except Exception as _e:
        elegido = f"fallback: {_e}"
    zip_path = vol / "sdcpp_cuda12_1352.zip"
    binario = bin_dir / "sd-server"
    if not binario.is_file():
        import glob
        import zipfile
        descargar_si_falta(zip_path, URL_BINARIO)
        bin_dir.mkdir(parents=True, exist_ok=True)
        _extraer_zip(zip_path, bin_dir)
        hallados = glob.glob(str(bin_dir / "**" / "sd-server"), recursive=True)
        if not hallados:
            raise RuntimeError("sd-server no encontrado en el zip oficial")
        binario = Path(hallados[0])
        binario.chmod(0o755)
    libs = sorted({str(p.parent) for p in bin_dir.rglob("libcudart.so*")})
    inventario = {
        "pesos": [str(p) for p in sorted(pesos_dir.rglob("*")) if p.is_file()],
        "modelo_difusion": elegido,
        "binario": str(binario),
        "libs": libs,
    }
    return inventario


def _post_json(url: str, payload: dict, timeout: float = 1800) -> dict:
    datos = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=datos, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _get_json(url: str, timeout: float = 30) -> dict:
    with urllib.request.urlopen(url, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def renderizar_en_volumen(vol: Path, guion: dict, gpu_nombre: str, max_usd: float = 0.0) -> list[dict]:
    """Arranca sd-server desde el Volumen y renderiza cada plano del contrato."""
    pesos = vol / "weights"
    salida = vol / "out"
    salida.mkdir(parents=True, exist_ok=True)
    import glob as _glob
    hallados = _glob.glob(str(vol / "sdcpp_prebuilt_1352" / "**" / "sd-server"), recursive=True)
    if not hallados:
        raise RuntimeError("binario sd-server ausente: ejecuta primero preparar_pesos")
    srv_bin = Path(hallados[0])
    libs = sorted({str(p.parent) for p in (vol / "sdcpp_prebuilt_1352").rglob("libcudart.so*")})
    env = dict(os.environ)
    if libs:
        env["LD_LIBRARY_PATH"] = ":".join(libs + [env.get("LD_LIBRARY_PATH", "")])
    _marca = pesos / "_modelo_elegido.txt"
    _modelo = _marca.read_text(encoding="utf-8").strip() if _marca.is_file() else "minimax_h3_fl2va_pruned-Q2_K.gguf"
    _hw = guion.get("configuracion_hardware") or {}
    _forzado = _hw.get("modelo_forzado")
    if _forzado:
        from huggingface_hub import hf_hub_download as _dl
        if not (pesos / Path(_forzado).name).is_file():
            _dl(REPO_HF, _forzado, local_dir=str(pesos))
        _modelo = _forzado
        _log(f"[modelo] forzado por guion: {_modelo}")
    _log(f"[modelo] difusion={_modelo}")
    cmd = [str(srv_bin),
           "--diffusion-model", str(pesos / _modelo),
           "--llm", str(pesos / "qwen3vl_32b_minimax_h3-Q2_K_M.gguf"),
           "--vae", str(pesos / "vae" / ("minimax_h3_video_vae_fp32.safetensors" if ((guion.get("configuracion_hardware") or {}).get("vae_fp32") and (pesos / "vae" / "minimax_h3_video_vae_fp32.safetensors").is_file()) else "minimax_h3_video_vae_fp16.safetensors")),
           "--audio-vae", str(pesos / "vae" / "minimax_h3_audio_vae_fp32.safetensors"),
           "--listen-ip", "127.0.0.1", "--listen-port", "8368",
           "--backend", "cuda0", "--params-backend", "disk", "--max-vram", "-1",
           "--sampling-method", "euler", "--cfg-scale", "1"]
    log_path = vol / "sd_server.log"
    srv = subprocess.Popen(cmd, stdout=open(log_path, "w"), stderr=subprocess.STDOUT, env=env)
    try:
        listo = False
        for _ in range(300):
            if srv.poll() is not None:
                break
            try:
                with urllib.request.urlopen("http://127.0.0.1:8368/sdcpp/v1/capabilities", timeout=2) as r:
                    if r.status == 200:
                        listo = True
                        break
            except Exception:
                time.sleep(2)
        if not listo:
            cola = log_path.read_text(errors="replace")[-2000:] if log_path.exists() else ""
            raise RuntimeError(f"sd-server no arrancó (rc={srv.poll()}): {cola}")
        registros = []
        segundos_gpu_acum = 0.0
        for escena in guion.get("escenas") or []:
            _n = round(float(escena.get("duracion_segundos", 10)) * FPS)
            frames = 17 * max(0, (_n - 5) // 17) + 5  # reticula H3 17k+5 (como pipeline.py)
            if max_usd and max_usd > 0:
                _ok = sum(1 for r in registros if r.get("status") == "ok")
                _est_s = (segundos_gpu_acum / _ok) if _ok else frames * MS_FRAME_ESTIMADO / 1000
                if costo_render_usd(segundos_gpu_acum + _est_s, gpu_nombre) > max_usd:
                    _log(f"[presupuesto] tope ${max_usd} USD alcanzado antes del plano {escena.get('plano_id')}: se entrega lo renderizado")
                    break
            _prompt = escena.get("prompt_visual", "")
            _dlg = str(((escena.get("dialogo_audio") or {}).get("texto") or "")).strip()
            if _dlg:
                _prompt += f' Spoken dialogue in Spanish: "{_dlg}"'
            payload = {
                "prompt": _prompt,
                "width": int((guion.get("configuracion_hardware") or {}).get("ancho", ANCHO)), "height": int((guion.get("configuracion_hardware") or {}).get("alto", ALTO)), "seed": int((guion.get("configuracion_hardware") or {}).get("semilla", -1)),
                "video_frames": frames, "fps": FPS,
                "sample_params": {"sample_method": "euler", "sample_steps": int((guion.get("configuracion_hardware") or {}).get("pasos_inferencia", PASOS)),
                                  "guidance": {"txt_cfg": 1.0}},
            }
            _fs = (guion.get("configuracion_hardware") or {}).get("flow_shift")
            if _fs is not None:
                payload["sample_params"]["flow_shift"] = float(_fs)
            _sched = (guion.get("configuracion_hardware") or {}).get("scheduler")
            if _sched:
                payload["sample_params"]["scheduler"] = str(_sched)
            _guid = payload["sample_params"].setdefault("guidance", {})
            _imgcfg = (guion.get("configuracion_hardware") or {}).get("img_cfg")
            if _imgcfg is not None:
                _guid["img_cfg"] = float(_imgcfg)
            _txtcfg = (guion.get("configuracion_hardware") or {}).get("txt_cfg")
            if _txtcfg is not None:
                _guid["txt_cfg"] = float(_txtcfg)
            if (guion.get("configuracion_hardware") or {}).get("sin_tiling_vae"):
                payload["vae_tiling_params"] = {"enabled": False}
            if escena.get("imagen_b64"):
                payload["init_image"] = escena["imagen_b64"]
            t0 = time.perf_counter()
            try:
                resp = _post_json("http://127.0.0.1:8368/sdcpp/v1/vid_gen", payload)
                b64 = (resp.get("result") or {}).get("b64_json") or resp.get("b64_json")
                if not b64 and resp.get("id"):
                    # vid_gen es async (job queued/generating): polling hasta completar,
                    # con el mismo timeout amplio por job que la Celda (default 3600 s).
                    try:
                        _tope = max(60.0, float(os.environ.get("HOLY_SDCPP_TIMEOUT_S", "3600")))
                    except ValueError:
                        _tope = 3600.0
                    _plazo = time.time() + _tope
                    while time.time() < _plazo and not b64:
                        time.sleep(2)
                        _est = _get_json(f"http://127.0.0.1:8368/sdcpp/v1/jobs/{resp['id']}")
                        _estado = str(_est.get("status") or "")
                        if _estado == "completed":
                            b64 = (_est.get("result") or {}).get("b64_json")
                            break
                        if _estado in ("failed", "cancelled"):
                            raise RuntimeError(f"job sd-server {_estado} en plano {escena.get('plano_id')}: {str(_est)[:300]}")
                ms = round((time.perf_counter() - t0) * 1000)
                if not b64:
                    raise RuntimeError(f"sin b64_json en respuesta del plano {escena.get('plano_id')}: {str(resp)[:300]}")
            except Exception as exc:
                registros.append({
                    "plano_id": escena.get("plano_id"),
                    "status": "error",
                    "inferencia_real": False,
                    "preview": False,
                    "backend": "modal",
                    "gpu": gpu_nombre,
                    "frames": frames,
                    "estimado": {"vram_peak_mb": None, "ram_peak_mb": None, "ms_per_frame": MS_FRAME_ESTIMADO},
                    "medido": {"vram_peak_mb": None, "ram_peak_mb": None, "ms_per_frame": None},
                    "elapsed_ms": round((time.perf_counter() - t0) * 1000),
                    "error": str(exc)[:300],
                    "presupuesto_usado_usd": 0.0,
                })
                _log(f"plano {escena.get('plano_id')}: ERROR {exc} (se entrega corte parcial)")
                break
            nombre = f"shot_{int(escena.get('plano_id', 0)):02d}.mp4"
            (salida / nombre).write_bytes(base64.b64decode(b64))
            segundos_gpu_acum += ms / 1000
            registros.append({
                "plano_id": escena.get("plano_id"),
                "status": "ok",
                "inferencia_real": True,
                "preview": False,
                "backend": "modal",
                "gpu": gpu_nombre,
                "frames": frames,
                "estimado": {"vram_peak_mb": None, "ram_peak_mb": None, "ms_per_frame": MS_FRAME_ESTIMADO},
                "medido": {"vram_peak_mb": None, "ram_peak_mb": None,
                           "ms_per_frame": round(ms / frames) if frames else None},
                "presupuesto_usado_usd": 0.0,
            })
            _log(f"plano {escena.get('plano_id')}: {ms} ms ({nombre})")
        (salida / "telemetria.jsonl").write_text(
            "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in registros), encoding="utf-8")
        return registros
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=30)
        except Exception:
            srv.kill()


# ---------------------------------------------------------------------------
# App Modal (import perezoso: sin token el --dry-run no necesita el paquete).
# ---------------------------------------------------------------------------

def build_app():
    import modal

    image = (modal.Image.debian_slim(python_version="3.11")
             .apt_install("git", "curl", "ffmpeg", "unzip")
             .pip_install("huggingface_hub", "pydantic", "httpx"))
    vol = modal.Volume.from_name(VOL_NOMBRE, create_if_missing=True)
    app = modal.App("holyai0wood-h3", image=image)

    @app.function(volumes={VOL_PATH: vol}, timeout=3600, serialized=True)
    def preparar_pesos() -> dict:
        inv = preparar_en_volumen(Path(VOL_PATH))
        vol.commit()
        return inv

    @app.function(volumes={VOL_PATH: vol}, timeout=21600, memory=16384, gpu="L4", serialized=True)
    def renderizar_l4(guion: dict, max_usd: float = 0.0) -> list:
        regs = renderizar_en_volumen(Path(VOL_PATH), guion, "L4", max_usd)
        vol.commit()
        return regs

    @app.function(volumes={VOL_PATH: vol}, timeout=21600, memory=16384, gpu="T4", serialized=True)
    def renderizar_t4(guion: dict, max_usd: float = 0.0) -> list:
        regs = renderizar_en_volumen(Path(VOL_PATH), guion, "T4", max_usd)
        vol.commit()
        return regs

    @app.function(volumes={VOL_PATH: vol}, timeout=21600, memory=16384, gpu="A100-80GB", serialized=True)
    def renderizar_a100(guion: dict, max_usd: float = 0.0) -> list:
        regs = renderizar_en_volumen(Path(VOL_PATH), guion, "A100-80GB", max_usd)
        vol.commit()
        return regs

    @app.function(volumes={VOL_PATH: vol}, timeout=300, serialized=True)
    def leer_salida(nombre: str) -> str:
        return base64.b64encode((Path(VOL_PATH) / "out" / nombre).read_bytes()).decode("ascii")

    return app, preparar_pesos, {"L4": renderizar_l4, "T4": renderizar_t4, "A100-80GB": renderizar_a100}, leer_salida


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="HOLYai0wood · MiniMax-H3 en Modal (serverless)")
    p.add_argument("--guion", default=str(ROOT / "guion_produccion.json"))
    p.add_argument("--max-usd", type=float, default=0.0,
                   help="Tope de costo estimado USD (0 = sin tope; el turno noche usa 3)")
    p.add_argument("--max-planos", type=int, default=0,
                   help="Renderizar solo los primeros N planos (0 = todos; 1 = experimento de costo)")
    p.add_argument("--gpu", default="L4", choices=sorted(GPU_PRECIO_S))
    p.add_argument("--solo-descargar", action="store_true", help="solo baja los shot_XX.mp4 ya renderizados en el volumen ($0 GPU)")
    p.add_argument("--dry-run", action="store_true", help="imprime el plan; no gasta nada")
    p.add_argument("--run", action="store_true", help="ejecución real (requiere token Modal)")
    p.add_argument("--out", default=str(ROOT / "data" / "modal_real"))
    args = p.parse_args(argv)

    guion = cargar_guion(args.guion)
    if args.max_planos and args.max_planos > 0:
        guion = {**guion, "escenas": (guion.get("escenas") or [])[:args.max_planos]}
    el_plan = plan(guion, args.gpu)
    if args.dry_run or not args.run:
        print(json.dumps(el_plan, ensure_ascii=False, indent=2))
        if not args.dry_run:
            print("--run no indicado: solo se mostró el plan ($0).", file=sys.stderr)
        return 0

    if not token_presente():
        print("Falta el token de Modal: crea ~/.modal.toml (modal token new) "
              "o define MODAL_TOKEN_ID/MODAL_TOKEN_SECRET. No lo pegues en el chat.", file=sys.stderr)
        return 2
    try:
        import modal  # noqa: F401
    except ImportError:
        print("Falta el paquete: python3 -m pip install modal", file=sys.stderr)
        return 2

    if args.solo_descargar:
        _app, preparar_pesos, renderizar, leer_salida = build_app()
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        registros = []
        with _app.run():
            for _esc in guion.get("escenas") or []:
                _pid = int(_esc.get("plano_id", 0))
                _nombre = f"shot_{_pid:02d}.mp4"
                try:
                    _data = leer_salida.remote(_nombre)
                except Exception as _exc:
                    print(f"FALTA {_nombre} en el volumen: {_exc}")
                    continue
                (out / _nombre).write_bytes(base64.b64decode(_data))
                registros.append({"plano_id": _pid, "status": "ok", "inferencia_real": True, "preview": False, "backend": "modal", "gpu": "descarga", "frames": 56, "estimado": {"vram_peak_mb": None, "ram_peak_mb": None, "ms_per_frame": MS_FRAME_ESTIMADO}, "medido": {"vram_peak_mb": None, "ram_peak_mb": None, "ms_per_frame": None}, "presupuesto_usado_usd": 0.0})
                print(f"descargado {_nombre} ({(out / _nombre).stat().st_size} bytes)")
        tel = out / "telemetria.jsonl"
        tel.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in registros), encoding="utf-8")
        _log(f"DESCARGA_LISTA {len(registros)} planos en {out}")
        return 0 if registros else 3

    _app, preparar_pesos, renderizar, leer_salida = build_app()
    with _app.run():
        _log("== Modal: preparar pesos (CPU -> Volumen) ==")
        print(json.dumps(preparar_pesos.remote(), ensure_ascii=False)[:800])
        _log(f"== Modal: render GPU {args.gpu} ==")
        for _esc in guion.get("escenas") or []:
            if _esc.get("imagen"):
                _p = ROOT / _esc["imagen"]
                _esc["imagen_b64"] = "data:image/jpeg;base64," + base64.b64encode(_p.read_bytes()).decode("ascii")
        registros = renderizar[args.gpu].remote(guion, args.max_usd)
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        for reg in registros:
            nombre = f"shot_{int(reg['plano_id']):02d}.mp4"
            (out / nombre).write_bytes(base64.b64decode(leer_salida.remote(nombre)))
    tel = out / "telemetria.jsonl"
    tel.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in registros), encoding="utf-8")
    r = subprocess.run([sys.executable, "scripts/receive_telemetry.py", "--inputs", str(tel)],
                       cwd=str(ROOT), text=True, capture_output=True)
    print(r.stdout)
    if r.returncode:
        print(r.stderr, file=sys.stderr)
    _log(f"LISTO · MP4 + telemetría en {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
