#!/usr/bin/env python3
"""Renderiza el contrato HOLYai0wood con MiniMax-H3 hospedado en fal.ai (cómputo de pago).

No toca el contrato $0: el gasto real se registra en telemetría externa y en la salida
CALIBRACION_JSONL, sin fabricar VRAM/RAM locales (servidor remoto => null honesto).

Uso:
  export FAL_KEY="..."            # clave propia, nunca pegarla en el chat
  python3 scripts/render_fal_h3.py --contract guion_produccion.json --out data/filme_h3 --dry-run
  python3 scripts/render_fal_h3.py --contract guion_produccion.json --out data/filme_h3
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ENDPOINT = "https://queue.fal.run/minimax/h3/text-to-video"
PRECIO_POR_SEGUNDO = {"480P": 0.05, "768P": 0.06, "2K": 0.13, "4K": 0.16}


def fal_request(method: str, url: str, key: str, payload: dict | None = None, timeout: int = 60):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Authorization": f"Key {key}"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read().decode("utf-8"))


def render_shot(prompt: str, duration: int, resolution: str, key: str,
                aspect_ratio: str = "16:9") -> tuple[dict, float, bytes]:
    """Devuelve (resultado fal, ms transcurridos, bytes del mp4 descargado)."""
    started = time.perf_counter()
    body = {
        "prompt": prompt,
        "duration": duration,
        "resolution": resolution,
        "aspect_ratio": aspect_ratio,
        "prompt_expansion_mode": "disabled",
        "enable_safety_checker": False,  # ultra gore a todo color, sin censura
    }
    submitted = fal_request("POST", ENDPOINT, key, body)
    request_id = submitted["request_id"]
    for _ in range(900):  # hasta 30 min por plano
        status = fal_request("GET", f"{ENDPOINT}/requests/{request_id}/status", key)
        if status.get("status") == "COMPLETED":
            break
        if status.get("status") not in {"IN_QUEUE", "IN_PROGRESS"}:
            raise RuntimeError(f"fal.ai estado inesperado: {status}")
        time.sleep(2)
    else:
        raise TimeoutError(f"fal.ai job {request_id} no completó en 30 min")
    result = fal_request("GET", f"{ENDPOINT}/requests/{request_id}", key)
    url = result["video"]["url"]
    with urllib.request.urlopen(url, timeout=120) as res:
        media = res.read()
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    return result, elapsed_ms, media


def concat_clips(clips: list[Path], out: Path) -> Path | None:
    if not clips:
        return None
    if len(clips) == 1:
        shutil.copyfile(clips[0], out)
        return out
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        try:
            import imageio_ffmpeg
            ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        except Exception:
            return None
    listing = out.parent / "concat.txt"
    listing.write_text("".join(f"file '{c.resolve()}'\n" for c in clips), encoding="utf-8")
    r = subprocess.run([ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
                        "-c", "copy", str(out)], capture_output=True, text=True)
    return out if r.returncode == 0 else None


def main() -> int:
    p = argparse.ArgumentParser(description="HOLYai0wood · render MiniMax-H3 en fal.ai (pago)")
    p.add_argument("--contract", default="guion_produccion.json")
    p.add_argument("--out", default="data/filme_h3")
    p.add_argument("--resolution", choices=sorted(PRECIO_POR_SEGUNDO), default="768P")
    p.add_argument("--duration", type=int, default=10)
    p.add_argument("--dry-run", action="store_true", help="validar contrato y coste sin llamar a la API")
    args = p.parse_args()

    contract = json.loads(Path(args.contract).read_text(encoding="utf-8"))
    escenas = contract.get("escenas") or []
    if not escenas:
        print("Contrato sin escenas", file=sys.stderr)
        return 2
    coste_estimado = round(len(escenas) * args.duration * PRECIO_POR_SEGUNDO[args.resolution], 2)
    print(f"ESCENAS={len(escenas)} | {args.duration}s c/u | {args.resolution} | "
          f"coste estimado=${coste_estimado:.2f} (cómputo externo de pago)", flush=True)
    if args.dry_run:
        return 0

    key = os.environ.get("FAL_KEY", "").strip()
    if not key:
        print("FAL_KEY ausente: exporta tu propia clave de fal.ai antes de ejecutar", file=sys.stderr)
        return 2
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "python"))
    from pipeline import validate_guion
    _, audit = validate_guion(contract)
    est = audit["metrics"]
    estimado = {"vram_peak_mb": est["vram_peak_mb"], "ram_peak_mb": est["ram_peak_mb"],
                "ms_per_frame": est["ms_per_frame"]}

    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    tel = out / "telemetria.jsonl"
    if tel.exists():
        tel.unlink()
    clips: list[Path] = []
    for escena in escenas:
        plano = escena.get("plano_id") or len(clips) + 1
        prompt = escena.get("prompt_visual") or escena.get("prompt") or ""
        if not prompt:
            print(f"plano {plano}: sin prompt_visual, omitido", file=sys.stderr)
            continue
        print(f"== plano {plano}: enviando a fal.ai MiniMax-H3 ==", flush=True)
        result, elapsed_ms, media = render_shot(prompt, args.duration, args.resolution, key)
        size = len(media)
        clip = out / f"shot_{plano:02d}.mp4"
        clip.write_bytes(media)
        rec = {
            "proyecto_id": contract.get("proyecto_id", "romero_en_ruinas"),
            "plano_id": plano,
            "status": "ok",
            "inferencia_real": True,
            "motor": "fal_ai_minimax_h3",
            "resolution": args.resolution,
            "duration_s": args.duration,
            "frames": args.duration * 24,
            "ms_per_frame": round(elapsed_ms / (args.duration * 24)),
            "estimado": estimado,
            "medido": {"vram_peak_mb": None, "ram_peak_mb": None,
                       "ms_per_frame": round(elapsed_ms / (args.duration * 24))},
            "elapsed_ms": elapsed_ms,
            "bytes": size,
            "costo_usd": round(args.duration * PRECIO_POR_SEGUNDO[args.resolution], 2),
            "vram_mb": None, "ram_mb": None,  # servidor remoto: no se inventa huella local
            "preview": False,
            "request_id": result.get("request_id"),
        }
        with tel.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        print(f"plano {plano}: {elapsed_ms} ms | ${rec['costo_usd']:.2f} | {size} B", flush=True)
        clips.append(clip)
    final = concat_clips(clips, out / "romero_en_ruinas_h3.mp4")
    print("video final:", final or "clips individuales en " + str(out), flush=True)
    print("== CALIBRACION_JSONL ==", flush=True)
    print(tel.read_text(encoding="utf-8").strip() if tel.exists() else "SIN TELEMETRIA REAL", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
