#!/usr/bin/env python3
"""
Gera ícones PNG nítidos do aplicativo Meu Busão para todas as densidades Android (mdpi..xxxhdpi).
Funciona com Python puro (zlib + struct) sem depender de bibliotecas externas.
"""

import math
import os
import struct
import zlib

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RES_DIR = os.path.join(BASE_DIR, "res")

DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def encode_png(width, height, rgba_bytes):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def in_rounded_rect(x, y, x0, y0, w, h, r):
    cx = max(x0 + r, min(x, x0 + w - r))
    cy = max(y0 + r, min(y, y0 + h - r))
    dx = x - cx
    dy = y - cy
    return (dx * dx + dy * dy) <= (r * r)


def sample_icon(u, v):
    """Retorna (R, G, B, A) para coordenadas normalizadas u, v em [0, 128]."""
    # Fundo azul SUMOB com cantos arredondados
    if not in_rounded_rect(u, v, 0, 0, 128, 128, 28):
        return (0, 0, 0, 0)

    # Gradiente sutil no fundo
    t = v / 128.0
    bg = (int(11 * (1 - t) + 7 * t), int(61 * (1 - t) + 43 * t), int(96 * (1 - t) + 68 * t), 255)
    col = bg

    # Rodinhas do ônibus
    if in_rounded_rect(u, v, 32, 88, 14, 14, 4) or in_rounded_rect(u, v, 82, 88, 14, 14, 4):
        col = (7, 40, 64, 255)

    # Corpo branco do ônibus
    if in_rounded_rect(u, v, 24, 26, 80, 66, 14):
        col = (255, 255, 255, 255)

        # Letreiro âmbar no topo
        if in_rounded_rect(u, v, 46, 30, 36, 4.5, 2.2):
            col = (232, 119, 34, 255)

        # Para-brisa azul
        if in_rounded_rect(u, v, 32, 39, 64, 26, 6):
            col = (15, 92, 145, 255)

        # Faróis âmbar
        if (u - 41) ** 2 + (v - 77) ** 2 <= 6.0 ** 2 or (u - 87) ** 2 + (v - 77) ** 2 <= 6.0 ** 2:
            col = (232, 119, 34, 255)

        # Grade frontal cinza suave
        if in_rounded_rect(u, v, 54, 74, 20, 6, 3):
            col = (205, 217, 229, 255)

    # Ponto verde "ao vivo" no canto superior direito com anel azul
    d_live = math.hypot(u - 97, v - 30)
    if d_live <= 14.5:
        col = bg
    if d_live <= 10.5:
        col = (16, 185, 129, 255)

    return col


def render_icon(size):
    buf = bytearray(size * size * 4)
    # 2x2 supersampling para bordas bem lisas
    scale = 128.0 / size
    for y in range(size):
        for x in range(size):
            r = g = b = a = 0
            for sy in (0.25, 0.75):
                for sx in (0.25, 0.75):
                    sr, sg, sb, sa = sample_icon((x + sx) * scale, (y + sy) * scale)
                    r += sr
                    g += sg
                    b += sb
                    a += sa
            idx = (y * size + x) * 4
            buf[idx] = r // 4
            buf[idx + 1] = g // 4
            buf[idx + 2] = b // 4
            buf[idx + 3] = a // 4
    return encode_png(size, size, buf)


def main():
    for folder, size in DENSITIES.items():
        out_dir = os.path.join(RES_DIR, folder)
        os.makedirs(out_dir, exist_ok=True)
        png = render_icon(size)
        with open(os.path.join(out_dir, "ic_launcher.png"), "wb") as f:
            f.write(png)
    print("[icons] Ícones Android gerados para todas as densidades (mdpi..xxxhdpi).")


if __name__ == "__main__":
    main()
