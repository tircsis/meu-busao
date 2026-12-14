#!/usr/bin/env python3
"""
Gera os gráficos oficiais obrigatórios do Google Play Console:
- play-store/icon-512x512.png (exatamente 512x512 RGBA PNG)
- play-store/feature-graphic-1024x500.png (exatamente 1024x500 RGB PNG)
"""

import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "android"))

from generate_icons import encode_png, render_icon, sample_icon

OUT_DIR = os.path.join(ROOT, "play-store")
os.makedirs(OUT_DIR, exist_ok=True)


def generate_icon_512():
    png = render_icon(512)
    path = os.path.join(OUT_DIR, "icon-512x512.png")
    with open(path, "wb") as f:
        f.write(png)
    print(f"[play-store] Gerado: {path} (512x512)")


def generate_feature_graphic_1024x500():
    """Gera um gráfico de recursos limpo e moderno (1024x500) com a identidade Meu Busão."""
    W, H = 1024, 500
    buf = bytearray(W * H * 4)

    # Desenha fundo azul SUMOB com faixa âmbar sutil, linhas de rota minimalistas e o ícone à esquerda
    icon_size = 240
    icon_x0 = 110
    icon_y0 = (H - icon_size) // 2

    # Card estilizado simulando "Próxima Saída Agora" à direita
    card_x0, card_y0, card_w, card_h = 420, 105, 495, 290

    for y in range(H):
        ty = y / float(H)
        for x in range(W):
            tx = x / float(W)
            # Gradiente azul profundo SUMOB
            r = int(11 * (1 - tx * 0.5) + 15 * (tx * 0.5) - ty * 4)
            g = int(61 * (1 - tx * 0.4) + 92 * (tx * 0.4) - ty * 12)
            b = int(96 * (1 - tx * 0.4) + 145 * (tx * 0.4) - ty * 18)

            # Halo suave verde esmeralda no canto superior direito
            d_glow = math.hypot((x - 860) / 280.0, (y - 95) / 220.0)
            if d_glow < 1.0:
                k = (1.0 - d_glow) ** 2 * 0.22
                r = int(r * (1 - k) + 14 * k)
                g = int(g * (1 - k) + 159 * k)
                b = int(b * (1 - k) + 110 * k)

            # Barra âmbar decorativa no rodapé (8px)
            if y >= H - 8:
                r, g, b = 232, 119, 34

            # Card translúcido à direita representando o app
            if card_x0 <= x < card_x0 + card_w and card_y0 <= y < card_y0 + card_h:
                cx = max(card_x0 + 26, min(x, card_x0 + card_w - 26))
                cy = max(card_y0 + 26, min(y, card_y0 + card_h - 26))
                if (x - cx) ** 2 + (y - cy) ** 2 <= 26 ** 2:
                    # Gradiente verde ao vivo no topo do card + branco embaixo
                    if y < card_y0 + 148:
                        g_mix = (x - card_x0) / float(card_w)
                        r = int(6 * (1 - g_mix) + 14 * g_mix)
                        g = int(95 * (1 - g_mix) + 159 * g_mix)
                        b = int(70 * (1 - g_mix) + 110 * g_mix)
                    else:
                        r, g, b = 255, 255, 255

                    # Linhas esquemáticas de horários dentro do card
                    ry = y - card_y0
                    rx = x - card_x0
                    # Badge pill topo esquerdo
                    if 24 <= ry <= 42 and 28 <= rx <= 190:
                        r, g, b = 180, 240, 215
                    # Horário grande esquemático (barras limpas)
                    if 62 <= ry <= 116 and 28 <= rx <= 220:
                        if not (116 <= rx <= 132):
                            r, g, b = 255, 255, 255
                    # Badge contagem regressiva à direita
                    if 24 <= ry <= 48 and 345 <= rx <= 465:
                        r, g, b = 48, 185, 138
                    # Grade inferior de horários (chips)
                    for row_i, cy_off in enumerate((176, 224)):
                        for col_i in range(5):
                            bx0 = 28 + col_i * 90
                            if cy_off <= ry <= cy_off + 34 and bx0 <= rx <= bx0 + 76:
                                if row_i == 0 and col_i == 2:
                                    r, g, b = 14, 159, 110  # horário atual em destaque!
                                elif row_i == 0 and col_i < 2:
                                    r, g, b = 235, 240, 246
                                else:
                                    r, g, b = 220, 232, 244

            # Ícone principal do Meu Busão à esquerda
            if icon_x0 <= x < icon_x0 + icon_size and icon_y0 <= y < icon_y0 + icon_size:
                u = (x - icon_x0 + 0.5) * (128.0 / icon_size)
                v = (y - icon_y0 + 0.5) * (128.0 / icon_size)
                ir, ig, ib, ia = sample_icon(u, v)
                if ia > 0:
                    alpha = ia / 255.0
                    r = int(r * (1 - alpha) + ir * alpha)
                    g = int(g * (1 - alpha) + ig * alpha)
                    b = int(b * (1 - alpha) + ib * alpha)

            idx = (y * W + x) * 4
            buf[idx] = max(0, min(255, r))
            buf[idx + 1] = max(0, min(255, g))
            buf[idx + 2] = max(0, min(255, b))
            buf[idx + 3] = 255

    png = encode_png(W, H, buf)
    path = os.path.join(OUT_DIR, "feature-graphic-1024x500.png")
    with open(path, "wb") as f:
        f.write(png)
    print(f"[play-store] Gerado: {path} (1024x500)")


if __name__ == "__main__":
    generate_icon_512()
    generate_feature_graphic_1024x500()
