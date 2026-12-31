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
import base64
import json
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile

try:
    import resource
except ImportError:  # Windows
    resource = None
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
    flow_shift: float | None = None
    scheduler: str | None = None
    img_cfg: float | None = None
    txt_cfg: float | None = None
    sin_tiling_vae: bool = False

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
    imagen: str | None = None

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
    count = max(1, min(12, int(brief.get("num_scenes", brief.get("numScenes", len(sentences) or 4)))))
    clip = max(5, min(15, float(brief.get("clip_seconds", brief.get("clipSeconds", 10)))))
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
# P1 · Telemetría real (nvidia-smi + RSS de hijos) y P2 · adapters + purga
# --------------------------------------------------------------------------- #

class VramSampler:
    """Muorea `nvidia-smi` cada 100 ms durante un plano y devuelve el pico real en MB."""

    def __init__(self, interval_ms: int = 100, enabled: bool = True):
        self.interval_ms = interval_ms
        self.enabled = enabled and shutil.which("nvidia-smi") is not None
        self.peak_mb: int | None = None
        self._proc: asyncio.subprocess.Process | None = None

    async def start(self) -> None:
        if not self.enabled:
            return
        try:
            self._proc = await asyncio.create_subprocess_exec(
                "nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits",
                f"-lms", str(self.interval_ms),
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL,
            )
            self._task = asyncio.create_task(self._consume())
        except Exception:  # noqa: BLE001
            self.enabled = False

    async def _consume(self) -> None:
        assert self._proc and self._proc.stdout
        while True:
            line = await self._proc.stdout.readline()
            if not line:
                break
            try:
                used = int(line.decode().strip().splitlines()[0])
                self.peak_mb = used if self.peak_mb is None else max(self.peak_mb, used)
            except (ValueError, IndexError):
                continue

    async def stop(self) -> int | None:
        if not self.enabled or self._proc is None:
            return self.peak_mb
        try:
            self._proc.terminate()
            await asyncio.wait_for(self._proc.wait(), timeout=2)
        except Exception:  # noqa: BLE001
            if self._proc.returncode is None:
                self._proc.kill()
        task = getattr(self, "_task", None)
        if task:
            try:
                await asyncio.wait_for(task, timeout=1)
            except Exception:  # noqa: BLE001
                task.cancel()
        return self.peak_mb


def child_max_rss_mb() -> int | None:
    """Pico de RSS de procesos hijos (MB) según getrusage(RUSAGE_CHILDREN)."""
    if resource is None or not hasattr(resource, "RUSAGE_CHILDREN"):
        return None
    rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    divisor = 1024 if sys.platform.startswith("linux") else 1024 * 1024
    return round(rss / divisor)


def purge_after_shot(paths: list[Path]) -> int:
    """Elimina temporales y cachés del plano; devuelve el número de rutas purgadas."""
    purged = 0
    for p in paths:
        if p.is_file():
            p.unlink(missing_ok=True)
            purged += 1
        elif p.is_dir():
            shutil.rmtree(p, ignore_errors=True)
            purged += 1
    return purged


def substitute(template: Any, values: dict[str, str]) -> Any:
    if isinstance(template, str):
        out = template
        for k, v in values.items():
            out = out.replace("{" + k + "}", v)
        return out
    if isinstance(template, list):
        return [substitute(x, values) for x in template]
    if isinstance(template, dict):
        return {k: substitute(v, values) for k, v in template.items()}
    return template


def _sdcpp_timeout_s() -> float:
    """Tope de espera por job en sd-server (default 3600 s; un plano real en T4 tarda >600 s)."""
    try:
        return max(30.0, float(os.environ.get("HOLY_SDCPP_TIMEOUT_S", "3600")))
    except ValueError:
        return 3600.0


def _sdcpp_poll_s() -> float:
    try:
        return min(30.0, max(0.05, float(os.environ.get("HOLY_SDCPP_POLL_S", "2"))))
    except ValueError:
        return 2.0


async def render_via_sdcpp(client: httpx.AsyncClient, base_url: str, guion: GuionProduccion,
                           escena: Escena, frames: int, out_file: Path, width: int, height: int) -> tuple[str, str]:
    """P2 · Adaptador nativo sdcpp: POST vid_gen/img_gen + polling + descarga."""
    hw = guion.configuracion_hardware
    is_video = frames > 5
    endpoint = "vid_gen" if is_video else "img_gen"
    # Esquema nativo actual de sd.cpp (from_json_str): sample_params + video_frames,
    # no los campos heredados steps/cfg/n_frames/mode.
    _prompt = escena.prompt_visual
    _dlg = (getattr(escena.dialogo_audio, "texto", "") or "").strip()
    if _dlg:
        _prompt += f' Spoken dialogue in Spanish: "{_dlg}"'
    payload = {
        "prompt": _prompt,
        "width": width, "height": height,
        "seed": -1,
        "sample_params": {
            "sample_method": "euler",
            "sample_steps": hw.pasos_inferencia,
            "guidance": {"txt_cfg": 1.0},
        },
    }
    if is_video:
        payload["video_frames"] = frames
        payload["fps"] = 24
    if getattr(hw, "flow_shift", None) is not None:
        payload["sample_params"]["flow_shift"] = float(hw.flow_shift)
    if getattr(hw, "scheduler", None):
        payload["sample_params"]["scheduler"] = str(hw.scheduler)
    _guid = payload["sample_params"].setdefault("guidance", {})
    if getattr(hw, "img_cfg", None) is not None:
        _guid["img_cfg"] = float(hw.img_cfg)
    if getattr(hw, "txt_cfg", None) is not None:
        _guid["txt_cfg"] = float(hw.txt_cfg)
    if getattr(hw, "sin_tiling_vae", False):
        payload["vae_tiling_params"] = {"enabled": False}
    if getattr(escena, "imagen", None):
        _ruta_img = Path(escena.imagen)
        if _ruta_img.is_file():
            payload["init_image"] = "data:image/jpeg;base64," + base64.b64encode(_ruta_img.read_bytes()).decode("ascii")
    res = await client.post(f"{base_url.rstrip('/')}/sdcpp/v1/{endpoint}", json=payload, timeout=30)
    res.raise_for_status()
    job = res.json()
    job_id = job["id"]
    # sd-server encola y genera en background (status queued/generating/completed):
    # se pollea hasta completar con TOPE POR JOB configurable
    # (HOLY_SDCPP_TIMEOUT_S, default 3600 s). El tope fijo anterior de 600 s
    # abortaba cada plano real en la T4: VRAM ~12,6 GB medidos con el job aun en
    # "generating", y los planos siguientes nunca arrancaban (quedaban en cola).
    timeout_s = _sdcpp_timeout_s()
    poll_s = _sdcpp_poll_s()
    started = time.monotonic()
    deadline = started + timeout_s
    last_log = 0.0
    state = "queued"
    while time.monotonic() < deadline:
        await asyncio.sleep(poll_s)
        status = (await client.get(f"{base_url.rstrip('/')}/sdcpp/v1/jobs/{job_id}", timeout=20)).json()
        state = str(status.get("status") or status.get("state") or "")
        if state in {"failed", "cancelled", "error"}:
            return "error", str(status.get("error") or status.get("error_message") or state)
        result = status.get("result") or {}
        imagenes = result.get("images") if isinstance(result.get("images"), list) else []
        b64 = result.get("b64_json") or (imagenes[0].get("b64_json") if imagenes and isinstance(imagenes[0], dict) else None)
        if state in {"completed", "succeeded", "success", "done", "finished"} or b64:
            # sd-server devuelve los bytes codificados en b64_json (vid_gen) o images[].b64_json (img_gen).
            if b64:
                out_file.write_bytes(base64.b64decode(b64))
                return "ok", json.dumps({k: v for k, v in result.items() if k != "b64_json"})[:2000]
            filename = result.get("filename") or (result.get("files") or [{}])[0].get("filename")
            if filename:
                media = await client.get(f"{base_url.rstrip('/')}/sdcpp/v1/view",
                                         params={"filename": filename}, timeout=60)
                if media.is_success:
                    out_file.write_bytes(media.content)
                    return "ok", json.dumps(result)[:2000]
            return "error", "job completado sin medios (b64_json/filename)"
        now = time.monotonic()
        if now - last_log >= 30:
            last_log = now
            prog = status.get("progress") or {}
            print(f"[sdcpp] job {job_id} status={state or '?'} stage={prog.get('stage')} "
                  f"detalle={prog.get('detail')} pass={prog.get('pass')} "
                  f"progreso={prog.get('completed')}/{prog.get('total')} "
                  f"cola={status.get('queue_position')} elapsed={int(now - started)}s", flush=True)
    return "error", f"sdcpp job timeout ({state} tras {int(timeout_s)}s; HOLY_SDCPP_TIMEOUT_S)"


async def render_via_comfy(client: httpx.AsyncClient, base_url: str, workflow: dict[str, Any],
                           values: dict[str, str], out_file: Path) -> tuple[str, str]:
    """P2 · Adaptador ComfyUI: POST /prompt con workflow paramétrico + /history."""
    prompt = substitute(workflow, values)
    res = await client.post(f"{base_url.rstrip('/')}/prompt", json={"prompt": prompt}, timeout=30)
    res.raise_for_status()
    prompt_id = res.json()["prompt_id"]
    for _ in range(1200):
        await asyncio.sleep(0.5)
        history = (await client.get(f"{base_url.rstrip('/')}/history/{prompt_id}", timeout=20)).json()
        entry = history.get(prompt_id)
        if entry:
            outputs = entry.get("outputs", {})
            for node_out in outputs.values():
                for item in node_out.get("images", []) + node_out.get("gifs", []) + node_out.get("videos", []):
                    filename = item.get("filename")
                    if filename:
                        media = await client.get(f"{base_url.rstrip('/')}/view",
                                                 params={"filename": filename, "subfolder": item.get("subfolder", ""),
                                                         "type": item.get("type", "output")}, timeout=60)
                        if media.is_success:
                            out_file.write_bytes(media.content)
            return "ok", json.dumps(outputs)[:2000]
    return "error", "ComfyUI prompt timeout"


async def render_shot(guion: GuionProduccion, escena: Escena, metrics: dict[str, Any],
                      command: list[str] | None, work_dir: Path, telemetry_path: Path,
                      *, engine_url: str = "", comfy_url: str = "", comfy_workflow: dict[str, Any] | None = None,
                      width: int = 768, height: int = 512, measure: bool = True) -> dict[str, Any]:
    """Un plano = un bloque auditado: huella antes, muestreo durante, purga después."""
    started = time.perf_counter()
    if metrics["estado"] != "optimo":
        raise RuntimeError(f"alerta_memoria: VRAM {metrics['vram_peak_mb']}/{metrics['vram_budget_mb']} MB "
                           f"o RAM {metrics['ram_peak_mb']}/{metrics['ram_budget_mb']} MB")
    frames = align_h3_frames(escena.duracion_segundos)
    if frames % 17 != 5:
        raise RuntimeError(f"retícula H3 inválida: {frames} frames")

    temp_dir = Path(tempfile.mkdtemp(prefix=f"shot{escena.plano_id:02d}_", dir=work_dir))
    out_file = temp_dir / f"shot_{escena.plano_id:02d}.mp4"
    env = {**os.environ, "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"}
    rss_before = child_max_rss_mb() if measure else None
    sampler = VramSampler(enabled=measure)
    await sampler.start()
    status, output = "dry_run", ""
    media_path = None
    try:
        values = {
            "PROMPT": escena.prompt_visual, "FRAMES": str(frames),
            "STEPS": str(guion.configuracion_hardware.pasos_inferencia),
            "OUT": str(out_file), "MODEL": guion.configuracion_hardware.modelo_seleccionado,
            "WIDTH": str(width), "HEIGHT": str(height),
        }
        if command:
            render_cmd = [substitute(part, values) for part in command]
            proc = await asyncio.create_subprocess_exec(
                *render_cmd, cwd=work_dir, env=env,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
            )
            stdout, _ = await proc.communicate()
            output = stdout.decode("utf-8", errors="replace")[-2000:]
            status = "ok" if proc.returncode == 0 else "error"
        elif comfy_url and comfy_workflow is not None and httpx is not None:
            async with httpx.AsyncClient(timeout=30) as client:
                status, output = await render_via_comfy(client, comfy_url, comfy_workflow, values, out_file)
        elif engine_url and httpx is not None:
            async with httpx.AsyncClient(timeout=30) as client:
                status, output = await render_via_sdcpp(client, engine_url, guion, escena, frames, out_file, width, height)
    finally:
        if status == "ok" and out_file.exists():
            # El temporal del plano se purga siempre: el MP4 ok se mueve a work_dir.
            media_path = work_dir / f"plano_{escena.plano_id:02d}.mp4"
            shutil.move(str(out_file), str(media_path))
        vram_measured = await sampler.stop()
        rss_after = child_max_rss_mb() if measure else None
        purged = purge_after_shot([temp_dir])

    elapsed_ms = round((time.perf_counter() - started) * 1000)
    ms_measured = round(elapsed_ms / frames) if status == "ok" else None
    ram_measured = max(0, rss_after - rss_before) if (rss_before is not None and rss_after is not None) else None
    record = {
        "proyecto_id": guion.proyecto_id,
        "plano_id": escena.plano_id,
        "frames": frames,
        "status": status,
        "estimado": {
            "vram_peak_mb": metrics["vram_peak_mb"],
            "ram_peak_mb": metrics["ram_peak_mb"],
            "ms_per_frame": metrics["ms_per_frame"],
        },
        "medido": {
            "vram_peak_mb": vram_measured,
            "ram_peak_mb": ram_measured,
            "ms_per_frame": ms_measured,
        },
        "delta": {
            "vram_mb": vram_measured - metrics["vram_peak_mb"] if vram_measured is not None else None,
            "ms_per_frame": ms_measured - metrics["ms_per_frame"] if ms_measured is not None else None,
        },
        "vram_peak_mb": metrics["vram_peak_mb"],
        "ram_peak_mb": metrics["ram_peak_mb"],
        "ms_per_frame": metrics["ms_per_frame"],
        "elapsed_ms": elapsed_ms,
        "preview": status == "dry_run",
        "presupuesto_usado_usd": 0.0,
        "cache_purged": purged > 0,
        "purged_paths": purged,
        "media": str(media_path) if media_path else None,
    }
    with telemetry_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    if output and status == "error":
        record["output"] = output
    return record


async def run(args: argparse.Namespace) -> int:
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    work_dir = Path(args.work_dir).resolve()
    work_dir.mkdir(parents=True, exist_ok=True)
    telemetry_path = out.with_suffix(".telemetria.jsonl")

    if args.width % 32 or args.height % 32:
        print(json.dumps({"error": "ancho y alto deben ser múltiplos de 32"}), file=sys.stderr)
        return 2

    if args.contract:
        data = json.loads(Path(args.contract).read_text(encoding="utf-8"))
        info = {"source": "contract", "model": data.get("configuracion_hardware", {}).get("modelo_seleccionado"),
                "attempts": 0, "latency_ms": 0, "audit": None, "error": None}
    else:
        brief = json.loads(Path(args.brief).read_text(encoding="utf-8")) if args.brief else {}
        if args.title:
            brief["title"] = args.title
        if args.synopsis:
            brief["synopsis"] = args.synopsis
        brief.update({"perfil": args.profile,
                      "pasos_inferencia": args.steps, "usar_light_vae": args.light_vae})
        if args.num_scenes:
            brief["num_scenes"] = args.num_scenes
        if args.clip_seconds != 10.0:
            brief["clip_seconds"] = args.clip_seconds
        if args.model:
            brief["modelo"] = args.model
        api_key = args.groq_key or os.environ.get("GROQ_API_KEY", "")
        data, info = await write_screenplay(brief, api_key, args.groq_model)
        out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    guion, audit = validate_guion(data)
    if guion is None:
        print(json.dumps({"error": "Contrato inválido", "detalle": audit}, ensure_ascii=False, indent=2))
        return 2
    print(json.dumps({"guion": str(out), "source": info["source"], "model": info["model"],
                      "validacion": audit, "error": info["error"]}, ensure_ascii=False, indent=2))

    if not args.render:
        return 0

    cmd = shlex.split(args.engine_cmd) if args.engine_cmd else None
    comfy_workflow = json.loads(Path(args.comfy_workflow).read_text(encoding="utf-8")) if args.comfy_workflow else None
    iterations = []
    escenas = guion.escenas[:args.max_planos] if args.max_planos and args.max_planos > 0 else guion.escenas
    for escena in escenas:
        try:
            iterations.append(await render_shot(
                guion, escena, audit["metrics"], cmd, work_dir, telemetry_path,
                engine_url=args.engine_url, comfy_url=args.comfy_url, comfy_workflow=comfy_workflow,
                width=args.width, height=args.height, measure=args.measure,
            ))
        except RuntimeError as exc:
            print(json.dumps({"error": str(exc), "plano_id": escena.plano_id}, ensure_ascii=False), file=sys.stderr)
            return 3
    print(json.dumps({"render": iterations, "planos_renderizados": len(iterations), "telemetria": str(telemetry_path)}, ensure_ascii=False, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="HOLYai0wood · guion_produccion.json + render $0")
    p.add_argument("--brief", help="JSON con el brief (title, synopsis, genre, continuity, ...)")
    p.add_argument("--contract", default="", help="Usar guion_produccion.json existente sin regenerarlo")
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
    p.add_argument("--engine-cmd", default="", help="Comando del motor; placeholders {PROMPT} {FRAMES} {STEPS} {OUT} {MODEL} {WIDTH} {HEIGHT}")
    p.add_argument("--engine-url", default="", help="Base URL nativa sd-server (ej. http://127.0.0.1:8368)")
    p.add_argument("--comfy-url", default="", help="Base URL de ComfyUI (ej. http://127.0.0.1:8188)")
    p.add_argument("--comfy-workflow", default="", help="JSON de workflow ComfyUI con placeholders {PROMPT} {FRAMES} {STEPS} {MODEL}")
    p.add_argument("--width", type=int, default=768, help="Ancho múltiplo de 32")
    p.add_argument("--height", type=int, default=512, help="Alto múltiplo de 32")
    p.add_argument("--measure", dest="measure", action="store_true", default=True, help="Muestrear VRAM/RAM/ms-frame reales")
    p.add_argument("--no-measure", dest="measure", action="store_false")
    p.add_argument("--work-dir", default="data/python_shots")
    p.add_argument("--max-planos", type=int, default=0, help="Renderizar solo los primeros N planos (0 = todos; 1 = calibración real rápida)")
    return p


def main() -> int:
    return asyncio.run(run(build_parser().parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
