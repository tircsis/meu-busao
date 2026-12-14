#!/usr/bin/env python3
"""
Gera o vídeo promocional oficial do Meu Busão (Full HD 1920x1080, 30fps, MP4 H.264 + AAC)
pronto para upload no YouTube e vínculo no Google Play Console.
"""

import math
import os
import struct
import subprocess
import wave
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = "/home/antigravity/meu-busao"
PLAY_DIR = os.path.join(ROOT, "play-store")
WORK_DIR = "/tmp/meubusao_video_build"
os.makedirs(WORK_DIR, exist_ok=True)

EVIDENCE_BASE = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/d5016907-44f1-445f-baa5-d14277a0a7b5/browser_evidence"
ICON_PATH = os.path.join(PLAY_DIR, "icon-512x512.png")
OUT_MP4 = os.path.join(PLAY_DIR, "meu-busao-demo-youtube.mp4")

W, H = 1920, 1080


def find_font(bold=True):
    paths = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for p in paths:
        if os.path.exists(p):
            return p
    raise RuntimeError("TTF font not found")


FONT_BOLD = find_font(True)
FONT_REG = find_font(False)


def make_gradient_bg(accent_pos="right"):
    img = Image.new("RGB", (W, H), "#07263D")
    draw = ImageDraw.Draw(img)
    c1 = (7, 38, 61)
    c2 = (16, 86, 138)
    for y in range(H):
        t = y / (H - 1)
        r = int(c1[0] + (c2[0] - c1[0]) * t)
        g = int(c1[1] + (c2[1] - c1[1]) * t)
        b = int(c1[2] + (c2[2] - c1[2]) * t)
        draw.line([(0, y), (W, y)], fill=(r, g, b))

    rgba = img.convert("RGBA")
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    cx = int(W * 0.74) if accent_pos == "right" else W // 2
    cy = int(H * 0.52)
    gdraw.ellipse([(cx - 460, cy - 460), (cx + 460, cy + 460)], fill=(190, 208, 0, 42))
    gdraw.ellipse([(140 - 300, 900 - 300), (140 + 300, 900 + 300)], fill=(26, 160, 220, 45))
    glow = glow.filter(ImageFilter.GaussianBlur(110))
    rgba = Image.alpha_composite(rgba, glow)

    # Top MOVE yellow accent strip
    top_draw = ImageDraw.Draw(rgba)
    top_draw.rectangle([(0, 0), (W, 10)], fill=(190, 208, 0, 255))
    return rgba


def wrap_text(draw, text, font, max_w):
    words = text.split()
    lines, cur = [], ""
    for w in words:
        cand = (cur + " " + w).strip()
        if draw.textlength(cand, font=font) <= max_w:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def paste_phone(canvas, screenshot_path, center_x, center_y, max_h=920):
    raw = Image.open(screenshot_path).convert("RGBA")
    # Crop desktop scrollbar on right edge (16px)
    raw = raw.crop((0, 0, raw.width - 16, raw.height))
    scale = max_h / raw.height
    tw = int(raw.width * scale)
    th = int(raw.height * scale)
    shot = raw.resize((tw, th), Image.Resampling.LANCZOS)

    radius = 38
    mask = Image.new("L", (tw, th), 0)
    ImageDraw.Draw(mask).rounded_rectangle([(0, 0), (tw, th)], radius=radius, fill=255)

    bezel = 14
    px = center_x - tw // 2
    py = center_y - th // 2

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [(px - bezel + 10, py - bezel + 22), (px + tw + bezel + 10, py + th + bezel + 22)],
        radius=radius + bezel,
        fill=(0, 0, 0, 145),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(28))
    canvas = Image.alpha_composite(canvas, shadow)

    frame = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fdraw = ImageDraw.Draw(frame)
    fdraw.rounded_rectangle(
        [(px - bezel, py - bezel), (px + tw + bezel, py + th + bezel)],
        radius=radius + bezel,
        fill=(12, 22, 34, 255),
        outline=(255, 255, 255, 80),
        width=3,
    )
    canvas = Image.alpha_composite(canvas, frame)
    canvas.paste(shot, (px, py), mask)
    return canvas


def draw_step_dots(draw, active_idx, total=5):
    start_x = 120
    y = H - 72
    for i in range(total):
        if i == active_idx:
            draw.rounded_rectangle([(start_x, y - 6), (start_x + 48, y + 6)], radius=6, fill=(190, 208, 0, 255))
            start_x += 62
        else:
            draw.ellipse([(start_x, y - 6), (start_x + 12, y + 6)], fill=(255, 255, 255, 95))
            start_x += 26


def render_intro_or_outro(is_outro=False):
    canvas = make_gradient_bg(accent_pos="center")
    draw = ImageDraw.Draw(canvas)

    # App icon centered near top
    icon = Image.open(ICON_PATH).convert("RGBA").resize((200, 200), Image.Resampling.LANCZOS)
    mask = Image.new("L", (200, 200), 0)
    ImageDraw.Draw(mask).rounded_rectangle([(0, 0), (200, 200)], radius=44, fill=255)

    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([(W // 2 - 100, 175), (W // 2 + 100, 375)], radius=44, fill=(0, 0, 0, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    canvas = Image.alpha_composite(canvas, shadow)
    canvas.paste(icon, (W // 2 - 100, 160), mask)

    draw = ImageDraw.Draw(canvas)
    f_pill = ImageFont.truetype(FONT_BOLD, 30)
    f_title = ImageFont.truetype(FONT_BOLD, 88)
    f_sub = ImageFont.truetype(FONT_REG, 40)
    f_chip = ImageFont.truetype(FONT_BOLD, 30)
    f_foot = ImageFont.truetype(FONT_REG, 26)

    if not is_outro:
        pill = "BELO HORIZONTE • DADOS OFICIAIS SUMOB / BHTRANS"
        pw = int(draw.textlength(pill, font=f_pill)) + 56
        draw.rounded_rectangle([(W // 2 - pw // 2, 404), (W // 2 + pw // 2, 462)], radius=29, fill=(190, 208, 0, 255))
        draw.text((W // 2, 433), pill, fill="#082438", font=f_pill, anchor="mm")

        draw.text((W // 2, 560), "Meu Busão — Horários BH", fill="#FFFFFF", font=f_title, anchor="mm")
        draw.text(
            (W // 2, 650),
            "Horários em tempo real, Direta/Paradora, Meu Ponto, Alarmes e Google Maps",
            fill="#D6ECFC",
            font=f_sub,
            anchor="mm",
        )

        chips = ["326 Linhas de BH", "Direta e Paradora", "Previsão no Seu Ponto", "Funciona Offline"]
    else:
        pill = "BAIXE GRÁTIS NO ANDROID E NA WEB"
        pw = int(draw.textlength(pill, font=f_pill)) + 56
        draw.rounded_rectangle([(W // 2 - pw // 2, 404), (W // 2 + pw // 2, 462)], radius=29, fill=(190, 208, 0, 255))
        draw.text((W // 2, 433), pill, fill="#082438", font=f_pill, anchor="mm")

        draw.text((W // 2, 560), "Meu Busão — Horários BH", fill="#FFFFFF", font=f_title, anchor="mm")
        draw.text(
            (W // 2, 650),
            "Disponível na Google Play Store e em routegenpro.com",
            fill="#D6ECFC",
            font=f_sub,
            anchor="mm",
        )
        chips = ["100% Gratuito", "Android & Web", "Atualização Diária", "Sem Cadastro"]

    # Draw horizontal chips row on dedicated RGBA overlay for true glass alpha-blending
    chip_widths = [int(draw.textlength(c, font=f_chip)) + 52 for c in chips]
    gap = 24
    total_w = sum(chip_widths) + gap * (len(chips) - 1)
    cx = (W - total_w) // 2
    cy = 755
    glass = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glass)
    for cw in chip_widths:
        gdraw.rounded_rectangle(
            [(cx, cy), (cx + cw, cy + 64)],
            radius=32,
            fill=(255, 255, 255, 28),
            outline=(190, 208, 0, 210),
            width=2,
        )
        cx += cw + gap
    canvas = Image.alpha_composite(canvas, glass)
    draw = ImageDraw.Draw(canvas)
    cx = (W - total_w) // 2
    for c, cw in zip(chips, chip_widths):
        draw.text((cx + cw // 2, cy + 32), c, fill="#FFFFFF", font=f_chip, anchor="mm")
        cx += cw + gap

    footer = "App independente • Dados públicos abertos da Prefeitura de Belo Horizonte (SUMOB/PBH)"
    draw.text((W // 2, H - 56), footer, fill="#CBE4F7", font=f_foot, anchor="mm")

    out = os.path.join(WORK_DIR, "scene_06_outro.png" if is_outro else "scene_00_intro.png")
    canvas.convert("RGB").save(out, "PNG")
    return out


def render_feature_slide(idx, tag, title, subtitle, bullets, screenshot_path):
    canvas = make_gradient_bg(accent_pos="right")
    canvas = paste_phone(canvas, screenshot_path, center_x=1485, center_y=548, max_h=920)

    # Small brand header top-left
    mini_icon = Image.open(ICON_PATH).convert("RGBA").resize((54, 54), Image.Resampling.LANCZOS)
    mask = Image.new("L", (54, 54), 0)
    ImageDraw.Draw(mask).rounded_rectangle([(0, 0), (54, 54)], radius=12, fill=255)
    canvas.paste(mini_icon, (110, 62), mask)

    draw = ImageDraw.Draw(canvas)
    f_brand = ImageFont.truetype(FONT_BOLD, 30)
    f_tag = ImageFont.truetype(FONT_BOLD, 28)
    f_title = ImageFont.truetype(FONT_BOLD, 66)
    f_sub = ImageFont.truetype(FONT_REG, 33)
    f_bul = ImageFont.truetype(FONT_BOLD, 29)

    draw.text((182, 89), "Meu Busão • BH", fill="#E4F2FC", font=f_brand, anchor="lm")

    # Feature tag pill
    tw = int(draw.textlength(tag, font=f_tag)) + 48
    draw.rounded_rectangle([(110, 168), (110 + tw, 222)], radius=27, fill=(190, 208, 0, 255))
    draw.text((110 + tw // 2, 195), tag, fill="#082438", font=f_tag, anchor="mm")

    # Title
    y = 264
    for line in wrap_text(draw, title, f_title, 990):
        draw.text((110, y), line, fill="#FFFFFF", font=f_title, anchor="lt")
        y += 82

    # Subtitle
    y += 14
    for line in wrap_text(draw, subtitle, f_sub, 980):
        draw.text((110, y), line, fill="#CFE8FA", font=f_sub, anchor="lt")
        y += 46

    # Bullet cards with true alpha-blended dark-glass fill
    y += 38
    card_h = 84
    card_right = 1120
    glass = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glass)
    by = y
    for _ in bullets:
        gdraw.rounded_rectangle(
            [(110, by), (card_right, by + card_h)],
            radius=20,
            fill=(255, 255, 255, 24),
            outline=(255, 255, 255, 65),
            width=2,
        )
        by += card_h + 22
    canvas = Image.alpha_composite(canvas, glass)
    draw = ImageDraw.Draw(canvas)

    by = y
    for b in bullets:
        # Green/yellow check circle
        draw.ellipse([(134, by + 22), (174, by + 62)], fill=(190, 208, 0, 255))
        draw.line([(145, by + 42), (152, by + 49), (165, by + 34)], fill=(8, 36, 56, 255), width=5)
        draw.text((196, by + card_h // 2), b, fill="#FFFFFF", font=f_bul, anchor="lm")
        by += card_h + 22

    # Step dots on RGBA overlay
    dots_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_step_dots(ImageDraw.Draw(dots_layer), idx, total=5)
    canvas = Image.alpha_composite(canvas, dots_layer)

    out = os.path.join(WORK_DIR, f"scene_{idx+1:02d}.png")
    canvas.convert("RGB").save(out, "PNG")
    return out


def generate_music_wav(duration_sec, wav_path):
    """Gera uma trilha instrumental leve, moderna e agradável (acordes quentes + pulso suave) sem direitos autorais."""
    sr = 44100
    n_samples = int(duration_sec * sr)

    # Warm uplifting progression in C major / A minor (C - G - Am - F), 2 seconds per chord
    chords = [
        [261.63, 329.63, 392.00, 523.25],  # Cmaj
        [196.00, 293.66, 392.00, 493.88],  # Gmaj
        [220.00, 329.63, 440.00, 523.25],  # Am7
        [174.61, 261.63, 349.23, 440.00],  # Fmaj
    ]
    arp_patterns = [
        [523.25, 659.25, 783.99, 659.25],
        [493.88, 587.33, 783.99, 587.33],
        [523.25, 659.25, 880.00, 659.25],
        [440.00, 523.25, 698.46, 523.25],
    ]

    chord_len = 2.0
    beat_len = 0.5  # 120 BPM

    buf = bytearray(n_samples * 4)  # stereo 16-bit
    two_pi = 2.0 * math.pi

    for i in range(n_samples):
        t = i / sr
        c_idx = int(t // chord_len) % len(chords)
        c_local = t % chord_len
        beat_idx = int(t // beat_len) % 4
        b_local = t % beat_len

        # Global fade in (1.2s) & fade out (2.2s)
        env = 1.0
        if t < 1.2:
            env = t / 1.2
        elif t > duration_sec - 2.2:
            env = max(0.0, (duration_sec - t) / 2.2)

        # Soft pad chord envelope
        pad_env = math.sin(min(1.0, c_local / 0.25) * math.pi * 0.5) * (0.85 + 0.15 * math.cos(two_pi * c_local / chord_len))
        pad = 0.0
        for f in chords[c_idx]:
            pad += math.sin(two_pi * f * t) * 0.11

        # Gentle marimba/kalimba arpeggio pluck every beat
        af = arp_patterns[c_idx][beat_idx]
        pluck_env = math.exp(-b_local * 7.5)
        pluck = (math.sin(two_pi * af * t) + 0.25 * math.sin(two_pi * af * 2.0 * t)) * pluck_env * 0.14

        # Subtle warm bass note on beat 0 and 2
        bass_f = chords[c_idx][0] * 0.5
        bass_env = math.exp(-(t % 1.0) * 3.5)
        bass = math.sin(two_pi * bass_f * t) * bass_env * 0.16

        # Slight stereo width
        left = (pad * pad_env + pluck * 0.92 + bass) * env * 0.72
        right = (pad * pad_env + pluck * 1.08 + bass) * env * 0.72

        li = max(-32767, min(32767, int(left * 32767)))
        ri = max(-32767, min(32767, int(right * 32767)))
        struct.pack_into("<hh", buf, i * 4, li, ri)

    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(buf)


def build_video():
    slides = [
        (render_intro_or_outro(False), 4.5),
        (
            render_feature_slide(
                0,
                "1 • BUSCA INTELIGENTE",
                "Todas as 326 linhas de Belo Horizonte",
                "Encontre sua linha digitando o número, nome ou bairro, ou navegue pela lista organizada.",
                [
                    "Filtros por MOVE, Alimentadora e Suplementar",
                    "Linhas favoritas e recentes sempre no topo",
                    "Base atualizada diariamente (SUMOB / BHTrans)",
                ],
                f"{EVIDENCE_BASE}/91c963bdaf2d7508dc2e12aff4e5449f/final_step_2.png",
            ),
            6.5,
        ),
        (
            render_feature_slide(
                1,
                "2 • DIRETA, PARADORA E RETORNO",
                "Nunca mais pegue o ônibus errado",
                "Modalidades explícitas para linhas como a 51 e seletor rápido de Ida e Retorno (Centro → Estação).",
                [
                    "Separação clara: Paradora, Direta e Madrugão",
                    "Previsão de retorno do Centro para a Estação",
                    "Arte da frota BH: MOVE amarelo e Alimentadora",
                ],
                f"{EVIDENCE_BASE}/aa6ef90f00c2b3be94e7d27734ac2326/final_step_10.png",
            ),
            7.0,
        ),
        (
            render_feature_slide(
                2,
                "3 • HORÁRIO AGORA + MEU PONTO",
                "Saiba quanto falta até o seu ponto",
                "Destaque automático do próximo ônibus agora e cálculo do tempo médio até a rua onde você embarca.",
                [
                    "Identifica Dia Útil, Sábado e Domingo sozinho",
                    "Contagem regressiva em tempo real na tela",
                    "Marque Meu Ponto no itinerário em 1 toque",
                ],
                f"{EVIDENCE_BASE}/9f2f55d5d190e4d820c9cf4b638c3551/final_step_18.png",
            ),
            7.0,
        ),
        (
            render_feature_slide(
                3,
                "4 • ALARMES DE ÔNIBUS",
                "Sinal e notificação ao sair de casa",
                "Programe alertas para o horário do seu ônibus favorito e seja avisado antes de perder a viagem.",
                [
                    "Avise na hora ou de 5 a 30 minutos antes",
                    "Repetição diária, dias úteis ou avulsa",
                    "Toque sonoro e notificação push no Android",
                ],
                f"{EVIDENCE_BASE}/e34d93f29d0626920a757586890424cc/final_step_4.png",
            ),
            6.5,
        ),
        (
            render_feature_slide(
                4,
                "5 • MAPA E GOOGLE MAPS",
                "Visualize todo o trajeto no mapa",
                "Confira o percurso completo rua por rua com pontos clicáveis e abra direto no Google Maps.",
                [
                    "Marcadores de início, fim e todas as paradas",
                    "Alternância rápida entre mapa de rua e satélite",
                    "Rota direta no aplicativo Google Maps",
                ],
                f"{EVIDENCE_BASE}/a213d81248f778b7e2d7de06f174101f/final_step_48.png",
            ),
            6.0,
        ),
        (render_intro_or_outro(True), 5.0),
    ]

    trans_dur = 0.65
    total_dur = sum(d for _, d in slides) - trans_dur * (len(slides) - 1)
    print(f"Total video duration: {total_dur:.2f}s across {len(slides)} scenes")

    music_wav = os.path.join(WORK_DIR, "music.wav")
    generate_music_wav(total_dur + 0.5, music_wav)

    # Build ultra-fast, razor-sharp 1080p 30fps video:
    # Decode each PNG ONCE in RAM (loop=size=1) instead of re-decoding PNG from disk 30x/sec!
    cmd = ["ffmpeg", "-y"]
    for img_path, _ in slides:
        cmd += ["-i", img_path]
    cmd += ["-i", music_wav]

    fc = []
    for idx, (_, dur) in enumerate(slides):
        frames = int(round(dur * 30))
        fc.append(
            f"[{idx}:v]scale=1920:1080,setsar=1,format=yuv420p,"
            f"loop=loop={frames-1}:size=1:start=0,fps=30,setpts=PTS-STARTPTS[v{idx}]"
        )

    # Chain smooth xfade transitions
    transitions = ["fade", "smoothleft", "smoothleft", "smoothleft", "smoothleft", "fade"]
    offset = slides[0][1] - trans_dur
    prev = "v0"
    for idx in range(1, len(slides)):
        nxt = f"v{idx}"
        out_lbl = f"xf{idx}" if idx < len(slides) - 1 else "vmerged"
        tr = transitions[idx - 1]
        fc.append(f"[{prev}][{nxt}]xfade=transition={tr}:duration={trans_dur:.2f}:offset={offset:.2f}[{out_lbl}]")
        offset += slides[idx][1] - trans_dur
        prev = out_lbl

    # Subtle fade in/out + fast animated MOVE-yellow progress bar along bottom edge
    fc.append(f"[vmerged]fade=t=in:st=0:d=0.6,fade=t=out:st={total_dur-0.8:.2f}:d=0.8[vfaded]")
    fc.append(f"color=c=0xBED000:s=1920x8:r=30:d={total_dur:.2f}[bar]")
    fc.append(f"[vfaded][bar]overlay=x='-w+(w*t/{total_dur:.2f})':y=H-8:shortest=1[vout]")

    audio_idx = len(slides)
    fc.append(f"[{audio_idx}:a]atrim=0:{total_dur:.2f},asetpts=PTS-STARTPTS[aout]")

    cmd += [
        "-filter_complex", ";".join(fc),
        "-map", "[vout]",
        "-map", "[aout]",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "19",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "192k",
        "-movflags", "+faststart",
        "-r", "30",
        OUT_MP4,
    ]

    print("Running FFmpeg...")
    subprocess.run(cmd, check=True)
    size_mb = os.path.getsize(OUT_MP4) / (1024 * 1024)
    print(f"SUCCESS: {OUT_MP4} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    build_video()
