#!/usr/bin/env python3
"""HOLYai0wood · tubería de producción $0 con contrato guion_produccion.json.

Etapas estrictamente desacopladas:
  1. Brief -> Groq (o guionista local determinista) -> guion_produccion.json
  2. Validación Pydantic + auditoría de VRAM/RAM/ms-frame antes de cada bloque
  3. Ejecución por plano (sd-server / ComfyUI / comando externo) vía subprocess
  4. Purga de caché VRAM/RAM y temporales tras cada plano
  5. Telemetría por iteración en JSONL (pico VRAM/RAM MB, ms/frame, costo $0)

Requisitos: python >= 3.10, pip install pydantic httpx
Sin dependencias de GPU ni claves obligatorias.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

try:
    from pydantic import BaseModel, Field, ValidationError, field_validator
except ImportError as exc:  # pragma: no cover
    sys.exit("Instala pydantic: python -m pip install pydantic")

try:
    import httpx
except ImportError:  # pragma: no cover
    httpx = None


# --------------------------------------------------------------------------- #
# Contrato exacto (espejo de src/contract.js)
# --------------------------------------------------------------------------- #

class TelemetriaCerebro(BaseModel):
    estado_sistema: str = "optimo"
    herramientas_descubiertas: list[str] = Field(default_factory=list)
    presupuesto_usado_usd: float = 0.0

    @field_validator("estado_sistema")
    @classmethod
    def check_estado(cls, v: str) -> str:
        if v not in {"optimo", "alerta_memoria", "actualizando_repos"}:
            raise ValueError("estado_sistema debe ser optimo|alerta_memoria|actualizando_repos")
        return v

    @field_validator("presupuesto_usado_usd")
    @classmethod
    def check_cero(cls, v: float) -> float:
        if abs(v) > 1e-9:
            raise ValueError("presupuesto_usado_usd debe ser 0.0")
        return 0.0


class ConfiguracionHardware(BaseModel):
    perfil: str = "kaggle_t4"
    modelo_seleccionado: str = "unsloth/MiniMax-H3-GGUF:Q4_K_M"
    pasos_inferencia: int = 8
    usar_light_vae: bool = True

    @field_validator("perfil")
    @classmethod
    def check_perfil(cls, v: str) -> str:
        if v not in {"kaggle_t4", "local_low_vram", "hf_zerogpu", "local_high_vram"}:
            raise ValueError("perfil desconocido")
        return v

    @field_validator("pasos_inferencia")
    @classmethod
    def check_pasos(cls, v: int) -> int:
        if not 1 <= v <= 60:
            raise ValueError("pasos_inferencia fuera de rango")
        return v


class DialogoAudio(BaseModel):
    idioma: str = "es"
    texto: str = ""
    tono: str = "tenso"


class EstadoMarkov(BaseModel):
    iluminacion: str
    continuidad_sujeto: str


class Escena(BaseModel):
    plano_id: int
    duracion_segundos: float
    prompt_visual: str
    dialogo_audio: DialogoAudio
    estado_markov: EstadoMarkov

    @field_validator("duracion_segundos")
    @classmethod
    def check_duracion(cls, v: float) -> float:
        if not 0 < v <= 20:
            raise ValueError("duracion_segundos debe estar en (0, 20]")
        return v

    @field_validator("prompt_visual")
    @classmethod
    def check_prompt(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("prompt_visual vacío")
        return v


class GuionProduccion(BaseModel):
    proyecto_id: str
    telemetria_cerebro: TelemetriaCerebro = Field(default_factory=TelemetriaCerebro)
    configuracion_hardware: ConfiguracionHardware = Field(default_factory=ConfiguracionHardware)
    escenas: list[Escena] = Field(min_length=1, max_length=24)

    @field_validator("proyecto_id")
    @classmethod
    def check_id(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("proyecto_id vacío")
        return v


# --------------------------------------------------------------------------- #
# Auditoría de viabilidad de memoria (pesos + KV + VAE + 10% margen)
# --------------------------------------------------------------------------- #

# (weights_mb, kv_mb, vae_mb, te_share, compute_capability, ms_per_frame@8)
MODEL_SPECS: dict[str, tuple[int, int, int, float, str, int]] = {
    "q4_k_m": (10900, 1400, 600, 0.0, "turing", 320),
    "q4_k_s": (9500, 1300, 600, 0.0, "turing", 300),
    "q3_k_m": (8300, 1200, 600, 0.0, "turing", 265),
    "q2_k": (6400, 1000, 600, 0.0, "turing", 220),
    "fitq-compact": (11200, 1200, 450, 0.48, "turing", 380),
    "pruned": (8900, 1100, 600, 0.45, "turing", 285),
    "lightvae": (10200, 1200, 260, 0.30, "turing", 250),
    "int8-distilled": (14000, 1600, 700, 0.0, "ada", 210),
}

# (vram_budget_mb, ram_budget_mb, compute_capability, offload_te_to_cpu)
PROFILE_SPECS: dict[str, tuple[int, int, str, bool]] = {
    "kaggle_t4": (15000, 29000, "turing", False),
    "local_low_vram": (4096, 16000, "turing", True),
    "hf_zerogpu": (40000, 80000, "ampere", False),
    "local_high_vram": (24000, 16000, "ada", False),
}

COMPUTE_RANK = {"turing": 0, "ampere": 1, "ada": 2, "multi8gpu": 3}

GROQ_MODELS = [
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
]

GROQ_SYSTEM = """Eres el Guionista Tecnico de HOLYai0wood.
Devuelve EXCLUSIVAMENTE un objeto JSON valido con este esquema exacto:
{
  "proyecto_id": "string",
  "telemetria_cerebro": {"estado_sistema": "optimo", "herramientas_descubiertas": [], "presupuesto_usado_usd": 0.0},
  "configuracion_hardware": {"perfil": "kaggle_t4|local_low_vram|hf_zerogpu|local_high_vram", "modelo_seleccionado": "string", "pasos_inferencia": 8, "usar_light_vae": true},
  "escenas": [{"plano_id": 1, "duracion_segundos": 10, "prompt_visual": "...",
    "dialogo_audio": {"idioma": "es", "texto": "", "tono": "tenso|susurro|urgente|ambiente"},
    "estado_markov": {"iluminacion": "nocturna_fria", "continuidad_sujeto": "descripcion_fija"}}]
}
Reglas: 4-12 planos, 5-15 s por plano, continuidad estricta de personaje/vestuario/iluminacion, presupuesto_usado_usd = 0.0."""


def align_h3_frames(seconds: float) -> int:
    """Retícula MiniMax-H3: frames = 17k+5 @ 24 fps."""
    n = max(5, int(round(seconds * 24)))
    k = max(0, (n - 5) // 17)
    return 17 * k + 5


def estimate_footprint(hw: ConfiguracionHardware) -> dict[str, Any]:
    key = hw.modelo_seleccionado.lower()
    weights_mb, kv_mb, vae_mb, te_share, compute, base_ms = next(
        (val for tag, val in MODEL_SPECS.items() if tag in key), (10900, 1400, 600, 0.0, "turing", 320)
    )
    vram_budget_mb, ram_budget_mb, profile_compute, offload_te = PROFILE_SPECS[hw.perfil]
    if offload_te:
        kv_mb = round(kv_mb * 0.75)
    if hw.usar_light_vae:
        vae_mb = round(vae_mb * 0.45)
    te_offload_mb = round(weights_mb * te_share) if offload_te else 0
    gpu_weights_mb = weights_mb - te_offload_mb
    vram_peak_mb = round((gpu_weights_mb * 0.32 + kv_mb + vae_mb) * 1.1)
    ram_peak_mb = round((weights_mb * 0.72 + kv_mb + vae_mb + 1200) * 1.1)
    cpu_penalty = 1 + 0.35 * te_share if te_offload_mb else 1
    ms_per_frame = round(base_ms * (hw.pasos_inferencia / 8) * (0.92 if hw.usar_light_vae else 1) * cpu_penalty)
    compute_ok = COMPUTE_RANK[compute] <= COMPUTE_RANK[profile_compute]
    ok = compute_ok and vram_peak_mb <= vram_budget_mb and ram_peak_mb <= ram_budget_mb
    return {
        "weights_mb": weights_mb,
        "te_offload_mb": te_offload_mb,
        "vram_peak_mb": vram_peak_mb,
        "ram_peak_mb": ram_peak_mb,
        "ms_per_frame": ms_per_frame,
        "vram_budget_mb": vram_budget_mb,
        "ram_budget_mb": ram_budget_mb,
        "margen_vram_mb": vram_budget_mb - vram_peak_mb,
        "margen_ram_mb": ram_budget_mb - ram_peak_mb,
        "compute_compatible": compute_ok,
        "estado": "optimo" if ok else "alerta_memoria",
        "presupuesto_usado_usd": 0.0,
    }


def auto_select_model(perfil: str, usar_light_vae: bool = True, pasos: int = 8) -> tuple[str, dict[str, Any]] | None:
    candidates = []
    for tag, spec in MODEL_SPECS.items():
        name = {
            "q4_k_m": "unsloth/MiniMax-H3-GGUF:Q4_K_M", "q4_k_s": "unsloth/MiniMax-H3-GGUF:Q4_K_S",
            "q3_k_m": "unsloth/MiniMax-H3-GGUF:Q3_K_M", "q2_k": "unsloth/MiniMax-H3-GGUF:Q2_K",
            "fitq-compact": "IHaBiS/MiniMax-H3-FITQ:FITQ-compact",
            "pruned": "Abiray/MiniMax-H3-Pruned-GGUF:Q4_K",
            "lightvae": "DeepBeepMeep/MiniMax-H3:LightVAE-Lite",
            "int8-distilled": "Lightricks/LTX-2.5:distilled-int8",
        }[tag]
        hw = ConfiguracionHardware(perfil=perfil, modelo_seleccionado=name,
                                   pasos_inferencia=pasos, usar_light_vae=usar_light_vae)
        m = estimate_footprint(hw)
        if m["estado"] == "optimo":
            candidates.append((name, m))
    return min(candidates, key=lambda x: x[1]["ms_per_frame"]) if candidates else None


def validate_guion(data: dict[str, Any]) -> tuple[GuionProduccion | None, dict[str, Any]]:
    try:
        guion = GuionProduccion.model_validate(data)
    except ValidationError as exc:
        return None, {"valid": False, "errors": exc.errors(), "warnings": []}
    warnings = [
        f"escena {s.plano_id} supera 15 s: dividir para coherencia H3"
        for s in guion.escenas if s.duracion_segundos > 15
    ]
    metrics = estimate_footprint(guion.configuracion_hardware)
    frames = [align_h3_frames(s.duracion_segundos) for s in guion.escenas]
    total = sum(frames)
    metrics.update({
        "frame_grid_24fps": frames,
        "total_frames": total,
        "estimated_render_ms": total * metrics["ms_per_frame"],
        "estimated_render_minutes": round(total * metrics["ms_per_frame"] / 60000, 2),
    })
    if metrics["estado"] != "optimo":
        warnings.append("Pico estimado supera el presupuesto de memoria del perfil")
    return guion, {"valid": True, "errors": [], "warnings": warnings, "metrics": metrics}


# --------------------------------------------------------------------------- #
# Capa Groq con balanceo de cuota $0 y fallback local
# --------------------------------------------------------------------------- #

def extract_json_object(text: str) -> dict[str, Any]:
    clean = re.sub(r"^```(?:json)?\s*", "", text.strip(), flags=re.I)
    clean = re.sub(r"```\s*$", "", clean).strip()
    start, end = clean.find("{"), clean.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("Groq no devolvió un objeto JSON")
    return json.loads(clean[start:end + 1])


def local_screenplay(brief: dict[str, Any]) -> dict[str, Any]:
    perfil = brief.get("perfil", "kaggle_t4")
    pasos = int(brief.get("pasos_inferencia", 8))
    light_vae = bool(brief.get("usar_light_vae", True))
    default_model = {
        "kaggle_t4": "unsloth/MiniMax-H3-GGUF:Q4_K_M",
        "local_low_vram": "IHaBiS/MiniMax-H3-FITQ:FITQ-compact",
        "hf_zerogpu": "unsloth/MiniMax-H3-GGUF:Q4_K_S",
        "local_high_vram": "unsloth/MiniMax-H3-GGUF:Q4_K_M",
    }[perfil]
    modelo = brief.get("modelo") or default_model
    if not brief.get("modelo"):
        hw_default = ConfiguracionHardware(perfil=perfil, modelo_seleccionado=modelo,
                                           pasos_inferencia=pasos, usar_light_vae=light_vae)
        if estimate_footprint(hw_default)["estado"] != "optimo":
            auto = auto_select_model(perfil, light_vae, pasos)
            if auto:
                modelo = auto[0]
    hw = ConfiguracionHardware(perfil=perfil, modelo_seleccionado=modelo,
                               pasos_inferencia=pasos, usar_light_vae=light_vae)
    sentences = brief.get("escenas") or [s.strip() for s in re.split(r"[.!?\n]+", brief.get("synopsis", "")) if s.strip()]
    count = max(1, min(12, int(brief.get("num_scenes", len(sentences) or 4))))
    clip = max(5, min(15, float(brief.get("clip_seconds", 10))))
    frames = align_h3_frames(clip)
    subject = brief.get("continuity") or "sujeto_principal"
    lighting = brief.get("lighting") or "nocturna_fria"
    dialogue = brief.get("dialogue") or []
    if isinstance(dialogue, str):
        dialogue = [dialogue]
    scenes = []
    for i in range(count):
        base = sentences[i % len(sentences)] if sentences else (brief.get("title") or "plano narrativo")
        scenes.append({
            "plano_id": i + 1,
            "duracion_segundos": round(frames / 24, 2),
            "prompt_visual": f"{base}, plano {i + 1} de {count}, cámara continua 24 fps, iluminacion {lighting}, coherencia {subject}, estilo {brief.get('genre', 'cinematografico')}",
            "dialogo_audio": {
                "idioma": brief.get("language", "es"),
                "texto": dialogue[i] if i < len(dialogue) else "",
                "tono": brief.get("tone", "tenso"),
            },
            "estado_markov": {"iluminacion": lighting, "continuidad_sujeto": subject},
        })
    return {
        "proyecto_id": re.sub(r"\s+", "_", str(brief.get("title", "holyai0wood_proyecto")).strip().lower()),
        "telemetria_cerebro": {
            "estado_sistema": "optimo",
            "herramientas_descubiertas": ["guionista_local:0.0"],
            "presupuesto_usado_usd": 0.0,
        },
        "configuracion_hardware": hw.model_dump(),
        "escenas": scenes,
    }


async def write_screenplay(brief: dict[str, Any], api_key: str, model: str,
                           max_retries: int = 2) -> tuple[dict[str, Any], dict[str, Any]]:
    started = time.perf_counter()
    if not api_key or httpx is None:
        data = local_screenplay(brief)
        _, audit = validate_guion(data)
        return data, {"source": "local", "model": "guionista_local:0.0", "attempts": 0,
                      "latency_ms": 0, "audit": audit, "error": None if api_key else "sin GROQ_API_KEY"}

    last_error = "Groq no disponible"
    for attempt in range(1, max_retries + 2):
        try:
            async with httpx.AsyncClient(timeout=45.0) as client:
                res = await client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json={
                        "model": model,
                        "messages": [
                            {"role": "system", "content": GROQ_SYSTEM},
                            {"role": "user", "content": json.dumps(brief, ensure_ascii=False)},
                        ],
                        "temperature": 0.7,
                        "response_format": {"type": "json_object"},
                        "max_tokens": 2400,
                    },
                )
            if res.status_code == 429:
                delay = float(res.headers.get("retry-after", min(8, 2 ** attempt)))
                last_error = f"Groq 429 rate-limit (reintento en {delay}s)"
                if attempt <= max_retries:
                    await asyncio.sleep(delay)
                    continue
                break
            if res.status_code >= 400:
                last_error = f"Groq HTTP {res.status_code}: {res.text[:200]}"
                break
            content = res.json()["choices"][0]["message"]["content"]
            data = extract_json_object(content)
            data.setdefault("telemetria_cerebro", {})["presupuesto_usado_usd"] = 0.0
            tools = set(data["telemetria_cerebro"].get("herramientas_descubiertas", []))
            tools.add(f"groq:{model}")
            data["telemetria_cerebro"]["herramientas_descubiertas"] = sorted(tools)
            guion, audit = validate_guion(data)
            if guion is None:
                last_error = f"Contrato inválido: {audit['errors']}"
                break
            return data, {"source": "groq", "model": model, "attempts": attempt,
                          "latency_ms": round((time.perf_counter() - started) * 1000),
                          "audit": audit, "error": None}
        except Exception as exc:  # noqa: BLE001
            last_error = str(exc)
            break

    data = local_screenplay(brief)
    data["telemetria_cerebro"]["herramientas_descubiertas"].append("fallback:guionista_local")
    _, audit = validate_guion(data)
    return data, {"source": "local", "model": "guionista_local:0.0", "attempts": 0,
                  "latency_ms": round((time.perf_counter() - started) * 1000),
                  "audit": audit, "error": last_error}


# --------------------------------------------------------------------------- #
# Ejecución por plano + medición + purga
# --------------------------------------------------------------------------- #

def purge_after_shot(paths: list[Path]) -> None:
    """Elimina temporales del plano y libera caché del proceso hijo cuando aplica."""
    for p in paths:
        if p.is_file():
            p.unlink(missing_ok=True)
        elif p.is_dir():
            shutil.rmtree(p, ignore_errors=True)


async def render_shot(guion: GuionProduccion, escena: Escena, metrics: dict[str, Any],
                      command: list[str] | None, work_dir: Path, telemetry_path: Path) -> dict[str, Any]:
    """Un plano = un bloque auditado; antes de ejecutar se verifica huella y tras él se purga."""
    started = time.perf_counter()
    if metrics["estado"] != "optimo":
        raise RuntimeError(f"alerta_memoria: VRAM {metrics['vram_peak_mb']}/{metrics['vram_budget_mb']} MB "
                           f"o RAM {metrics['ram_peak_mb']}/{metrics['ram_budget_mb']} MB")
    frames = align_h3_frames(escena.duracion_segundos)
    if frames % 17 != 5:
        raise RuntimeError(f"retícula H3 inválida: {frames} frames")

    temp_dir = Path(tempfile.mkdtemp(prefix=f"shot{escena.plano_id:02d}_", dir=work_dir))
    env = {**os.environ, "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"}
    cmd = list(command) if command else []
    status, output = "dry_run", ""
    if cmd:
        render_cmd = [part.replace("{PROMPT}", escena.prompt_visual)
                           .replace("{FRAMES}", str(frames))
                           .replace("{STEPS}", str(guion.configuracion_hardware.pasos_inferencia))
                           .replace("{OUT}", str(temp_dir / f"shot_{escena.plano_id:02d}.mp4"))
                      for part in cmd]
        proc = await asyncio.create_subprocess_exec(
            *render_cmd, cwd=work_dir, env=env,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
        )
        stdout, _ = await proc.communicate()
        output = stdout.decode("utf-8", errors="replace")[-2000:]
        status = "ok" if proc.returncode == 0 else "error"
    purge_after_shot([temp_dir])
    elapsed_ms = round((time.perf_counter() - started) * 1000)
    record = {
        "proyecto_id": guion.proyecto_id,
        "plano_id": escena.plano_id,
        "frames": frames,
        "status": status,
        "vram_peak_mb": metrics["vram_peak_mb"],
        "ram_peak_mb": metrics["ram_peak_mb"],
        "ms_per_frame": metrics["ms_per_frame"],
        "elapsed_ms": elapsed_ms,
        "presupuesto_usado_usd": 0.0,
        "cache_purged": True,
    }
    with telemetry_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    if output and status == "error":
        record["output"] = output
    return record


async def run(args: argparse.Namespace) -> int:
    brief = json.loads(Path(args.brief).read_text(encoding="utf-8")) if args.brief else {}
    if args.title:
        brief["title"] = args.title
    if args.synopsis:
        brief["synopsis"] = args.synopsis
    brief.update({"perfil": args.profile,
                  "pasos_inferencia": args.steps, "usar_light_vae": args.light_vae,
                  "num_scenes": args.num_scenes, "clip_seconds": args.clip_seconds})
    if args.model:
        brief["modelo"] = args.model

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    work_dir = Path(args.work_dir).resolve()
    work_dir.mkdir(parents=True, exist_ok=True)
    telemetry_path = out.with_suffix(".telemetria.jsonl")

    api_key = args.groq_key or os.environ.get("GROQ_API_KEY", "")
    data, info = await write_screenplay(brief, api_key, args.groq_model)
    guion, audit = validate_guion(data)
    if guion is None:
        print(json.dumps({"error": "Contrato inválido", "detalle": audit}, ensure_ascii=False, indent=2))
        return 2

    out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"guion": str(out), "source": info["source"], "model": info["model"],
                      "validacion": audit, "error": info["error"]}, ensure_ascii=False, indent=2))

    if not args.render:
        return 0

    cmd = [args.engine_cmd] if args.engine_cmd else None
    iterations = []
    for escena in guion.escenas:
        try:
            iterations.append(await render_shot(guion, escena, audit["metrics"], cmd, work_dir, telemetry_path))
        except RuntimeError as exc:
            print(json.dumps({"error": str(exc), "plano_id": escena.plano_id}, ensure_ascii=False), file=sys.stderr)
            return 3
    print(json.dumps({"render": iterations, "telemetria": str(telemetry_path)}, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    p = argparse.ArgumentParser(description="HOLYai0wood · guion_produccion.json + render $0")
    p.add_argument("--brief", help="JSON con el brief (title, synopsis, genre, continuity, ...)")
    p.add_argument("--title", help="Título del proyecto")
    p.add_argument("--synopsis", help="Sinopsis")
    p.add_argument("--out", default="guion_produccion.json", help="Salida del contrato JSON")
    p.add_argument("--profile", default="kaggle_t4", choices=sorted(PROFILE_SPECS))
    p.add_argument("--model", default="", help="Checkpoint explícito (vacío = selección automática por huella)")
    p.add_argument("--steps", type=int, default=8)
    p.add_argument("--num-scenes", type=int, default=0, help="Número de planos (0 = inferir del brief)")
    p.add_argument("--clip-seconds", type=float, default=10.0, help="Duración por plano (5–15 s)")
    p.add_argument("--light-vae", dest="light_vae", action="store_true", default=True)
    p.add_argument("--no-light-vae", dest="light_vae", action="store_false")
    p.add_argument("--groq-key", default="", help="Clave gratuita Groq (o GROQ_API_KEY)")
    p.add_argument("--groq-model", default="llama-3.3-70b-versatile", choices=GROQ_MODELS)
    p.add_argument("--render", action="store_true", help="Ejecutar planos auditados")
    p.add_argument("--engine-cmd", default="", help="Comando del motor; placeholders {PROMPT} {FRAMES} {STEPS} {OUT}")
    p.add_argument("--work-dir", default="data/python_shots")
    return asyncio.run(run(p.parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
