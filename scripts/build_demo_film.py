#!/usr/bin/env python3
"""HOLYai0wood · Renderiza la película demo desde guion_produccion.json + manifiesto del Cerebro.

Motor visual: concept frames cinematográficos (PIL) + ensamblado y audio (ffmpeg)
cuando no hay GPU/sd-server disponible. Misma retícula 17k+5 @ 24 fps y mismos
metadatos de telemetría que el pipeline de producción.
Requisitos: pip install pillow imageio-ffmpeg
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import subprocess
import sys
import time
import wave
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont, ImageFilter
except ImportError:
    sys.exit("Instala pillow: python -m pip install pillow")

try:
    import imageio_ffmpeg
except ImportError:
    sys.exit("Instala imageio-ffmpeg: python -m pip install imageio-ffmpeg")

W, H, FPS = 768, 448, 24
RED = (198, 14, 26)
RED_HI = (245, 42, 44)
BONE = (214, 214, 208)
DARK = (12, 12, 14)
AMBER = (236, 164, 62)
FLESH = (132, 148, 108)
FONT_SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
FONT_MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

# Estilo del contrato: por defecto TODO COLOR + ULTRA GORE (nunca B/N).
STYLE = "ultra_gore_color"
GORE_MULT = 2.0


def detect_style(contract: dict) -> str:
    text = json.dumps(contract.get("escenas", []), ensure_ascii=False).lower()
    if "sin blanco y negro" in text or "todo color" in text or "ultra gore" in text:
        return "ultra_gore_color"
    if "blanco y negro" in text:
        return "bn_rojo"
    return "ultra_gore_color"


def grade_color(img: Image.Image) -> Image.Image:
    """Etalonaje cromatico nocturno: sombras verde-azuladas, medios ambar, rojo arterial intacto."""
    if STYLE != "ultra_gore_color":
        return img
    lr = [min(255, int(v * 1.10 + 8)) for v in range(256)]
    lg = [min(255, int(v * 0.90 + 3)) for v in range(256)]
    lb = [min(255, int(v * 1.22 + 10)) for v in range(256)]
    r, g, b = img.split()
    return Image.merge("RGB", (r.point(lr), g.point(lg), b.point(lb)))


def viscera(draw: ImageDraw.ImageDraw, cx: int, cy: int, radius: int, rng: random.Random):
    """Restos organicos y regueros arteriales para el modo ultra gore."""
    if STYLE != "ultra_gore_color":
        return
    for _ in range(max(3, int(5 * GORE_MULT))):
        ang = rng.uniform(0, math.tau)
        dist = rng.uniform(radius * 0.2, radius * 1.3)
        px, py = cx + math.cos(ang) * dist, cy + math.sin(ang) * dist
        draw.line([(cx, cy), (px, py)], fill=(118, 12, 22), width=rng.randint(2, 5))
        draw.ellipse([px - 3, py - 2, px + 5, py + 4], fill=(176, 48, 58))
    for _ in range(max(2, int(3 * GORE_MULT))):
        sx = cx + rng.randint(-radius, radius)
        sy = cy + rng.randint(-radius // 2, radius // 2)
        draw.polygon([(sx, sy), (sx + rng.randint(8, 22), sy + rng.randint(4, 14)),
                      (sx + rng.randint(-8, 12), sy + rng.randint(18, 36))],
                     fill=(152, 34, 46), outline=(92, 16, 24))


def font(path: str, size: int):
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def align_h3_frames(seconds: float) -> int:
    n = max(5, int(round(seconds * FPS)))
    return 17 * max(0, (n - 5) // 17) + 5


def gray(rgb):
    r, g, b = rgb
    v = int(0.299 * r + 0.587 * g + 0.114 * b)
    return (v, v, v)


def make_vignette() -> Image.Image:
    mask = Image.new("L", (W, H), 255)
    px = mask.load()
    cx, cy = W / 2, H / 2
    maxd = math.hypot(cx, cy)
    for y in range(H):
        for x in range(W):
            d = math.hypot(x - cx, y - cy) / maxd
            px[x, y] = int(255 * max(0.18, 1.0 - 0.85 * (d ** 2.2)))
    return mask


def make_grain_tiles(count: int = 4) -> list[Image.Image]:
    return [Image.effect_noise((W, H), 26).convert("L") for _ in range(count)]


def zombie(draw: ImageDraw.ImageDraw, x: int, y: int, scale: float, shade: int, arms: float = 1.0):
    """Silueta encorvada con brazos extendidos."""
    h = int(96 * scale)
    w = int(26 * scale)
    c = (int(shade * 0.78), int(shade * 1.18), int(shade * 0.68)) if STYLE == "ultra_gore_color" else (shade, shade, shade)
    # torso inclinado
    draw.polygon([(x - w, y), (x + w, y), (x + w * 0.6 + 8 * scale, y - h * 0.72),
                  (x - w * 0.7 + 8 * scale, y - h * 0.72)], fill=c)
    # cabeza
    hr = int(12 * scale)
    draw.ellipse([x + 5 * scale - hr, y - h * 0.72 - hr * 2,
                  x + 5 * scale + hr, y - h * 0.72], fill=c)
    # piernas
    draw.line([(x - w * 0.4, y - h * 0.2), (x - w * 0.7, y + int(22 * scale))], fill=c, width=max(2, int(6 * scale)))
    draw.line([(x + w * 0.4, y - h * 0.2), (x + w * 0.9, y + int(22 * scale))], fill=c, width=max(2, int(6 * scale)))
    # brazos hacia delante
    draw.line([(x + w * 0.5, y - h * 0.62), (x + int(44 * scale * arms), y - h * 0.55)],
              fill=c, width=max(2, int(5 * scale)))
    draw.line([(x - w * 0.2, y - h * 0.6), (x + int(36 * scale * arms), y - h * 0.45)],
              fill=c, width=max(2, int(4 * scale)))
    if STYLE == "ultra_gore_color":
        # heridas abiertas y sangre arterial sobre la piel verdosa
        draw.line([(x - w * 0.3, y - h * 0.55), (x + w * 0.4, y - h * 0.28)], fill=RED, width=max(1, int(3 * scale)))
        draw.ellipse([x + 4 * scale - hr * 0.4, y - h * 0.72 - hr * 0.9,
                      x + 4 * scale + hr * 0.4, y - h * 0.72 - hr * 0.2], fill=RED_HI)


def survivor(draw: ImageDraw.ImageDraw, x: int, y: int, scale: float, dress: bool, rim=RED_HI):
    """Figura femenina estilizada (Elena abrigo gris / Clara vestido rojo) con contraluz."""
    h = int(132 * scale)
    body = (212, 20, 34) if dress else ((62, 78, 98) if STYLE == "ultra_gore_color" else (74, 74, 76))
    if dress:
        draw.polygon([(x - 9 * scale, y - h * 0.68), (x + 9 * scale, y - h * 0.68),
                      (x + 22 * scale, y), (x - 22 * scale, y)], fill=body)
    else:
        draw.polygon([(x - 11 * scale, y - h * 0.70), (x + 11 * scale, y - h * 0.70),
                      (x + 15 * scale, y - int(8 * scale)), (x - 15 * scale, y - int(8 * scale))], fill=body)
        draw.line([(x - 6 * scale, y - int(8 * scale)), (x - 8 * scale, y)], fill=(48, 48, 50), width=max(2, int(5 * scale)))
        draw.line([(x + 6 * scale, y - int(8 * scale)), (x + 8 * scale, y)], fill=(48, 48, 50), width=max(2, int(5 * scale)))
    # cabello y rostro iluminado
    r = int(10 * scale)
    draw.ellipse([x - r, y - h * 0.92, x + r, y - h * 0.72],
                 fill=(222, 186, 158) if STYLE == "ultra_gore_color" else (196, 192, 186))
    draw.arc([x - r - 2, y - h * 0.96, x + r + 2, y - h * 0.72], 180, 360, fill=(20, 20, 22), width=max(2, int(4 * scale)))
    # contorno de luz roja
    draw.line([(x + 10 * scale, y - h * 0.72), (x + 15 * scale, y - int(10 * scale))], fill=rim, width=max(1, int(2 * scale)))
    # arma / linterna
    draw.line([(x + 8 * scale, y - h * 0.55), (x + 30 * scale, y - h * 0.58)], fill=(30, 30, 32), width=max(2, int(3 * scale)))


def blood_splatter(draw: ImageDraw.ImageDraw, cx: int, cy: int, radius: int, rng: random.Random, density: int = 24):
    density = int(density * (GORE_MULT if STYLE == "ultra_gore_color" else 1))
    radius = int(radius * (1.25 if STYLE == "ultra_gore_color" else 1))
    for _ in range(density):
        ang = rng.uniform(0, math.tau)
        dist = rng.uniform(radius * 0.2, radius * 1.8)
        px = cx + math.cos(ang) * dist
        py = cy + math.sin(ang) * dist * 0.75
        r = rng.uniform(1.5, max(2.5, radius * 0.13))
        draw.ellipse([px - r, py - r, px + r, py + r], fill=RED if rng.random() > 0.25 else RED_HI)
    draw.ellipse([cx - radius * 0.45, cy - radius * 0.35, cx + radius * 0.45, cy + radius * 0.35], fill=RED)
    viscera(draw, cx, cy, radius, rng)


def background(scene_idx: int, rng: random.Random) -> Image.Image:
    """Fondo estático por plano: ultra gore a todo color (o B/N+rojo si el contrato lo pide)."""
    img = Image.new("RGB", (W, H), DARK)
    d = ImageDraw.Draw(img)
    color = STYLE == "ultra_gore_color"
    if scene_idx == 0:  # calle nocturna
        for y in range(0, H // 2):
            v = int(10 + 26 * (y / (H // 2)))
            d.line([(0, y), (W, y)], fill=(int(v * 0.72), v, int(v * 1.42)) if color else (v, v, v))
        d.polygon([(0, H), (W, H), (W * 0.62, H // 2), (W * 0.38, H // 2)],
                  fill=(34, 42, 52) if color else (38, 38, 40))
        for bx in [0, 90, 190, 520, 630]:
            bw = rng.randint(70, 115)
            bh = rng.randint(150, 260)
            d.rectangle([bx, H // 2 - bh, bx + bw, H // 2 + 40], fill=(20, 20, 22))
            for wy in range(H // 2 - bh + 18, H // 2 - 10, 26):
                for wx in range(bx + 12, bx + bw - 10, 22):
                    if rng.random() < 0.22:
                        d.rectangle([wx, wy, wx + 8, wy + 12], fill=(120, 118, 112))
        for lx in [150, 430, 610]:
            d.line([(lx, 130), (lx, H // 2 + 30)], fill=(70, 70, 72), width=3)
            d.ellipse([lx - 14, 118, lx + 14, 146], fill=AMBER if color else (190, 186, 178))
            if color:
                d.ellipse([lx - 42, 92, lx + 42, 176], fill=(96, 62, 26))
                d.ellipse([lx - 24, 108, lx + 24, 156], fill=(168, 112, 44))
        d.polygon([(W * 0.42, H - 20), (W * 0.58, H - 20), (W * 0.55, H - 65), (W * 0.45, H - 65)], fill=RED)
        if color:
            blood_splatter(d, W * 0.5, H - 40, 48, rng, 28)
    elif scene_idx == 1:  # sacristía
        for y in range(0, H, 28):
            for x in range(0, W, 64):
                v = rng.randint(22, 42)
                d.rectangle([x + (32 if (y // 28) % 2 else 0), y, x + 62, y + 26], fill=(v, v, v + 2), outline=(12, 12, 14))
        d.rectangle([W // 2 - 40, 80, W // 2 + 40, 300], fill=(28, 28, 30))
        d.line([(W // 2, 100), (W // 2, 240)], fill=(150, 148, 142), width=6)
        d.line([(W // 2 - 28, 150), (W // 2 + 28, 150)], fill=(150, 148, 142), width=6)
        d.polygon([(120, 120), (330, 330), (170, 330)], fill=(74, 72, 66))
        blood_splatter(d, 560, 240, 34, rng, 18)
    elif scene_idx == 2:  # primer plano impacto
        for y in range(H):
            v = int(16 + 24 * math.sin(y / H * math.pi))
            d.line([(0, y), (W, y)], fill=(v, v, v))
        # rostro pálido en contraluz, mitad sumida en sombra
        d.ellipse([W * 0.29, 26, W * 0.71, H + 70], fill=(168, 165, 159))
        d.pieslice([W * 0.29, 26, W * 0.71, H + 70], 90, 270, fill=(76, 74, 72))
        # ojos hundidos con sombra profunda y venas rojas
        for ex in [W * 0.39, W * 0.59]:
            d.ellipse([ex - 26, 118, ex + 26, 152], fill=(26, 24, 24))
            d.ellipse([ex - 14, 128, ex + 14, 146], fill=(196, 192, 186))
            d.ellipse([ex - 6, 130, ex + 6, 144], fill=(18, 18, 20))
            d.line([(ex - 24, 134), (ex - 12, 144)], fill=RED, width=2)
        # boca abierta con dientes irregulares
        d.polygon([(W * 0.40, 250), (W * 0.60, 245), (W * 0.58, 308), (W * 0.42, 312)], fill=(22, 14, 16))
        for tx in range(int(W * 0.41), int(W * 0.59), 12):
            d.rectangle([tx, 248, tx + 7, 258 + (tx % 5)], fill=(206, 200, 190))
            d.rectangle([tx + 2, 298, tx + 8, 308], fill=(186, 180, 172))
        # herida desgarrada en la mejilla
        d.polygon([(W * 0.43, 168), (W * 0.52, 184), (W * 0.49, 218), (W * 0.40, 200)], fill=(120, 28, 32))
        d.line([(W * 0.43, 168), (W * 0.52, 184), (W * 0.49, 218)], fill=RED_HI, width=3)
        d.line([(W * 0.45, 180), (W * 0.46, 285)], fill=RED, width=4)
    elif scene_idx == 3:  # puerta
        for x in range(0, W, 68):
            v = rng.randint(26, 52)
            d.rectangle([x, 0, x + 64, H], fill=(v, v - 2, v - 4), outline=(10, 10, 12), width=2)
            for gy in range(20, H, 40):
                d.line([(x + 6, gy), (x + 58, gy + rng.randint(-4, 4))], fill=(v - 10, v - 12, v - 14), width=1)
        d.polygon([(W // 2 - 6, 0), (W // 2 + 8, 0), (W // 2 + 3, H), (W // 2 - 3, H)], fill=RED_HI)
        d.line([(W // 2, 20), (W // 2 - 40, 160), (W // 2 + 20, 260)], fill=(8, 8, 10), width=5)
    elif scene_idx == 4:  # pasillo / tiroteo
        d.rectangle([0, 0, W, H], fill=(22, 22, 24))
        d.polygon([(0, 0), (W, 0), (W * 0.66, 120), (W * 0.34, 120)], fill=(46, 46, 48))
        d.polygon([(0, H), (W, H), (W * 0.66, 320), (W * 0.34, 320)], fill=(36, 36, 38))
        d.rectangle([W * 0.34, 120, W * 0.66, 320], fill=(58, 58, 60), outline=(14, 14, 16), width=4)
        for px in [70, 190, 560, 680]:
            d.line([(px, 0), (px, H)], fill=(16, 16, 18), width=4)
    else:  # campanario / amanecer rojo
        for y in range(H):
            t = y / H
            v = int(20 + 110 * t)
            r = min(255, int(v + 90 * t))
            d.line([(0, y), (W, y)], fill=(r, int(v * 0.7), int(v * 0.7)))
        d.polygon([(0, H), (W, H), (W, 230), (W * 0.72, 230), (W * 0.72, 170),
                   (W * 0.60, 170), (W * 0.60, 230), (W * 0.40, 230), (W * 0.40, 170),
                   (W * 0.28, 170), (W * 0.28, 230), (0, 230)], fill=(16, 16, 18))
        d.ellipse([W * 0.42, 60, W * 0.58, 180], fill=(30, 30, 32), outline=(140, 30, 34), width=3)
    return img


def draw_frame(scene_idx: int, local_frame: int, total_frames: int, scene: dict,
               rng: random.Random, vignette: Image.Image, grains: list[Image.Image]) -> Image.Image:
    base = BACKGROUNDS[scene_idx]
    img = base.copy()
    d = ImageDraw.Draw(img)
    t = local_frame / total_frames

    if scene_idx == 0:
        for i, zx in enumerate([120, 240, 360, 470, 585, 690]):
            x = zx - int(70 * t) + int(8 * math.sin(local_frame * 0.05 + i))
            scale = 0.55 + 0.55 * (i / 6) + 0.12 * t
            y = H * 0.62 + 55 * scale + int(6 * math.sin(local_frame * 0.07 + i))
            zombie(d, x, y, scale, int(18 + 22 * (i / 6)), 0.8 + 0.4 * t)
        for _ in range(14):
            rx = rng.randint(0, W)
            ry = rng.randint(120, H)
            d.line([(rx, ry), (rx - 6, ry + 26)], fill=(110, 110, 112), width=1)
        if local_frame % 47 < 3:
            d.rectangle([150 - 6, 118, 150 + 6, 146], fill=(60, 60, 62))
    elif scene_idx == 1:
        zombie(d, 660 - int(40 * t), H - 40, 1.05, 26, 1.1)
        survivor(d, 270, H - 28, 1.35, False)
        survivor(d, 400, H - 28, 1.28, True)
        cone = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        cd = ImageDraw.Draw(cone)
        flick = int(12 * math.sin(local_frame * 0.23))
        cd.polygon([(490, 150), (160 + flick, H), (620, H)], fill=(240, 220, 180, 34))
        img = Image.alpha_composite(img.convert("RGBA"), cone).convert("RGB")
        d = ImageDraw.Draw(img)
        if local_frame > total_frames * 0.55:
            blood_splatter(d, 590, 230, 12 + int(28 * (t - 0.55)), rng, 8)
    elif scene_idx == 2:
        pulse = 0.5 + 0.5 * math.sin(local_frame * 0.16)
        blood_splatter(d, int(W * 0.46), 195, int(26 + 54 * pulse), rng, 14)
        if STYLE == "ultra_gore_color":
            viscera(d, int(W * 0.46), 215, int(60 + 40 * pulse), rng)
        for _ in range(6):
            sx = rng.randint(int(W * 0.35), int(W * 0.65))
            d.line([(sx, 140), (sx + rng.randint(-60, 60), rng.randint(260, H))], fill=RED_HI, width=rng.randint(2, 5))
        if local_frame < 12:
            d.rectangle([0, 0, W, H], fill=RED)
    elif scene_idx == 3:
        for i, hx in enumerate([200, 340, 470, 590]):
            y = 250 + int(40 * math.sin(local_frame * 0.08 + i))
            d.line([(hx, y), (hx, y - 42)], fill=(168, 164, 158), width=6)
            for fx in [-12, 0, 12]:
                d.line([(hx + fx, y - 42), (hx + fx, y - 58 - rng.randint(0, 10))], fill=(150, 146, 140), width=3)
        if local_frame > total_frames * 0.45:
            for _ in range(10):
                sx = W // 2 + rng.randint(-60, 60)
                sy = rng.randint(60, H - 40)
                d.polygon([(sx, sy), (sx + rng.randint(-45, 45), sy + rng.randint(-30, 30)),
                           (sx + rng.randint(-20, 20), sy + rng.randint(10, 40))], fill=(90, 88, 84))
        d.polygon([(W // 2 - 4, 0), (W // 2 + 4, 0), (W // 2 + 2, H), (W // 2 - 2, H)], fill=RED_HI)
    elif scene_idx == 4:
        angle = 3.5 * math.sin(local_frame * 0.11)
        img = img.rotate(angle, resample=Image.Resampling.BICUBIC, fillcolor=DARK)
        d = ImageDraw.Draw(img)
        survivor(d, 250, H - 30, 1.2, False)
        survivor(d, 355, H - 30, 1.15, True)
        zombie(d, W * 0.52 - int(24 * t), 300, 0.85, 42, 0.9)
        flash = (local_frame % 34) < 4
        if flash:
            fx, fy = 300, 220
            d.ellipse([fx - 45, fy - 45, fx + 45, fy + 45], fill=(255, 230, 170))
            d.ellipse([fx - 18, fy - 18, fx + 18, fy + 18], fill=(255, 255, 240))
            blood_splatter(d, W * 0.52, 215, 26, rng, 14)
            for _ in range(3):
                cx, cy = rng.randint(260, 340), rng.randint(200, 260)
                d.rectangle([cx, cy, cx + 7, cy + 3], fill=(200, 198, 190))
    else:
        survivor(d, 330, 250, 0.95, False)
        survivor(d, 385, 250, 0.9, True)
        for i in range(10):
            zombie(d, 40 + i * 72 - int(20 * t), H - 10, 0.42 + 0.08 * (i % 3), 16, 1.0)
        for _ in range(3):
            bx, by = rng.randint(0, W), rng.randint(0, H)
            d.ellipse([bx, by, bx + rng.randint(3, 9), by + rng.randint(8, 22)], fill=RED)
        if t > 0.7:
            d.rectangle([0, 0, W, H], outline=RED, width=6)

    # Etalonaje todo color + grano 35mm, parpadeo y viñeta
    img = grade_color(img)
    grain = grains[local_frame % len(grains)]
    img = Image.blend(img, Image.merge("RGB", (grain, grain, grain)), 0.14)
    flick = 1 + 0.03 * math.sin(local_frame * 0.31)
    if flick != 1:
        img = img.point(lambda v: max(0, min(255, int(v * flick))))
    img = Image.composite(img, Image.new("RGB", (W, H), DARK), vignette)

    d = ImageDraw.Draw(img)
    # Subtítulo del diálogo
    dialogue = (scene.get("dialogo_audio") or {}).get("texto", "")
    if dialogue and 0.20 < t < 0.82:
        f = font(FONT_SERIF, 22)
        box = d.textbbox((0, 0), dialogue, font=f)
        tw = box[2] - box[0]
        x = (W - tw) // 2
        d.text((x + 2, H - 56 + 2), dialogue, font=f, fill=(0, 0, 0))
        d.text((x, H - 56), dialogue, font=f, fill=(238, 234, 226))

    # Cartel de capítulo al inicio de cada plano
    if local_frame < 16:
        alpha = 1.0 - local_frame / 16
        d.rectangle([0, 0, W, 96], fill=(8, 8, 10))
        d.rectangle([0, 92, W, 96], fill=RED)
        d.text((28, 22), f"CAPÍTULO {scene['plano_id']:02d}", font=font(FONT_SERIF, 30), fill=(232, 228, 220))
        d.text((30, 62), f"{align_h3_frames(scene['duracion_segundos'])} FRAMES · 24 FPS · 35MM",
               font=font(FONT_MONO, 13), fill=(186, 16, 28))
        if alpha < 0.5:
            d.rectangle([0, 0, W, 96], outline=(8, 8, 10), width=2)
    return img


def title_card(title: str, subtitle: str, metrics: dict, frames: int) -> Image.Image:
    img = Image.new("RGB", (W, H), (8, 8, 10))
    d = ImageDraw.Draw(img)
    rng = random.Random(42)
    blood_splatter(d, W - 110, 90, 68, rng, 26)
    d.rectangle([0, H // 2 - 74, W, H // 2 - 68], fill=RED)
    d.text((48, H // 2 - 52), title.upper(), font=font(FONT_SERIF, 46), fill=(232, 228, 220))
    d.text((50, H // 2 + 14), subtitle, font=font(FONT_MONO, 16), fill=RED_HI)
    d.text((50, H - 54), f"{metrics['total_frames']} frames · {metrics['ms_per_frame']} ms/f est · $0.00 · HOLYai0wood",
           font=font(FONT_MONO, 13), fill=(130, 128, 124))
    return img


def end_card(metrics: dict, brain: dict, frames: int) -> Image.Image:
    img = Image.new("RGB", (W, H), (8, 8, 10))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 8], fill=RED)
    d.text((48, 60), "FIN DEL CAPÍTULO I", font=font(FONT_SERIF, 34), fill=(232, 228, 220))
    lines = [
        f"VRAM pico estimado: {metrics['vram_peak_mb']} / {metrics['vram_budget_mb']} MB",
        f"RAM pico estimada:  {metrics['ram_peak_mb']} / {metrics['ram_budget_mb']} MB",
        f"Retícula: {metrics['total_frames']} frames @ 24 fps (17k+5)",
        f"Cerebro: {len(brain.get('agents', []))} agentes MoA · consenso bayesiano",
        "Investigación: 21 repos auditados · presupuesto $0.00",
    ]
    for i, line in enumerate(lines):
        d.text((52, 140 + i * 36), line, font=font(FONT_MONO, 15), fill=(176, 174, 168))
    tag = "ULTRA GORE TODO COLOR" if STYLE == "ultra_gore_color" else "B/N + ROJO"
    d.text((52, H - 54), f"HOLYai0wood · DEMO 01 · {tag} · CONCEPT FRAMES (SIN GPU)",
           font=font(FONT_MONO, 12), fill=RED_HI)
    return img


def write_audio(path: Path, duration: float, gunshot_at: float):
    """Banda sonora sintetizada: drone grave, latido, viento y disparos."""
    rate = 22050
    n = int(rate * duration)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        buf = bytearray()
        rng = random.Random(7)
        noise = 0.0
        for i in range(n):
            t = i / rate
            pulse = max(0.0, math.sin(math.tau * 1.35 * t)) ** 8
            drone = 0.16 * math.sin(math.tau * 48 * t) + 0.08 * math.sin(math.tau * 72 * t) * pulse
            noise = 0.96 * noise + 0.04 * rng.uniform(-1, 1)
            wind = 0.07 * noise
            shot = 0.0
            if gunshot_at <= t <= gunshot_at + 0.35:
                shot = 0.45 * math.exp(-(t - gunshot_at) * 14) * rng.uniform(-1, 1)
            fade = min(1.0, t / 1.5, (duration - t) / 1.5)
            sample = max(-1.0, min(1.0, (drone + wind + shot) * fade))
            buf += int(sample * 24000).to_bytes(2, "little", signed=True)
        wf.writeframes(bytes(buf))


def main() -> int:
    p = argparse.ArgumentParser(description="Demo cinematográfica HOLYai0wood desde guion_produccion.json")
    p.add_argument("--contract", default="guion_produccion.json")
    p.add_argument("--film-id", default="")
    p.add_argument("--out", default="data/demo/romero_en_ruinas_demo.mp4")
    p.add_argument("--style", default="auto", choices=["auto", "ultra_gore_color", "bn_rojo"])
    args = p.parse_args()

    contract = json.loads(Path(args.contract).read_text(encoding="utf-8"))
    if "contract" in contract:
        contract = contract["contract"]
    global STYLE, GORE_MULT
    STYLE = detect_style(contract) if args.style == "auto" else args.style
    GORE_MULT = 2.0 if STYLE == "ultra_gore_color" else 1.0
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))
    import pipeline as pl
    guion, audit = pl.validate_guion(contract)
    if guion is None:
        print(json.dumps({"error": "Contrato inválido", "detalle": audit}, ensure_ascii=False))
        return 2

    scenes = contract["escenas"]
    global BACKGROUNDS
    rng = random.Random(1968)
    BACKGROUNDS = [background(i, rng) for i in range(len(scenes))]
    vignette = make_vignette()
    grains = make_grain_tiles()

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    audio = out.with_suffix(".wav")
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    title_frames, end_frames, card_frames = 48, 48, 16
    scene_frames = [align_h3_frames(s["duracion_segundos"]) for s in scenes]
    total = title_frames + end_frames + len(scene_frames) * card_frames + sum(scene_frames)
    duration = total / FPS
    write_audio(audio, duration, gunshot_at=title_frames + sum(scene_frames[:4]) + card_frames * 4 + 1.0)

    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-i", str(audio), "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
           "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
           "-movflags", "+faststart", "-shortest", str(out)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    started = time.perf_counter()
    brain = {}
    if args.film_id:
        man = Path("data/films") / args.film_id / "manifest.json"
        if man.exists():
            brain = json.loads(man.read_text(encoding="utf-8")).get("brain", {})

    def push(img: Image.Image):
        proc.stdin.write(img.tobytes())

    try:
        subtitle = ("DEMO 01 · ULTRA GORE · TODO COLOR · 35MM" if STYLE == "ultra_gore_color"
                    else "DEMO 01 · ZOMBIS · 35MM · B/N + ROJO")
        for _ in range(title_frames):
            push(title_card("Romero en ruinas", subtitle, audit["metrics"], total))
        for idx, scene in enumerate(scenes):
            for k in range(card_frames):
                push(draw_frame(idx, 0, scene_frames[idx], scene, random.Random(idx * 100 + k), vignette, grains))
            for f in range(scene_frames[idx]):
                push(draw_frame(idx, f, scene_frames[idx], scene, random.Random(idx * 10000 + f), vignette, grains))
        for _ in range(end_frames):
            push(end_card(audit["metrics"], brain, total))
        proc.stdin.close()
        stderr = proc.stderr.read().decode("utf-8", errors="replace")
        rc = proc.wait()
    except Exception:
        proc.kill()
        raise
    if rc != 0:
        print(stderr, file=sys.stderr)
        return 3

    elapsed_ms = round((time.perf_counter() - started) * 1000)
    summary = {
        "archivo": str(out),
        "duracion_segundos": round(duration, 2),
        "frames_totales": total,
        "resolucion": f"{W}x{H}",
        "fps": FPS,
        "planos": len(scenes),
        "composicion_ms_por_frame": round(elapsed_ms / total, 2),
        "tamano_mb": round(out.stat().st_size / 1048576, 2),
        "presupuesto_usado_usd": 0.0,
        "motor": "concept frames PIL + ffmpeg (sin GPU)",
        "estilo": STYLE,
        "blanco_y_negro": STYLE == "bn_rojo",
        "ultra_gore": STYLE == "ultra_gore_color",
        "telemetria_estimada": audit["metrics"],
    }
    (out.parent / "telemetria_demo.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
