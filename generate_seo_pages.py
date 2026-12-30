#!/usr/bin/env python3
"""
Gera páginas estáticas programáticas de SEO para o catálogo de linhas do Meu Busão:
  - dist/linhas/index.html                (hub geral das cidades ativas)
  - dist/linhas/<cidade>/index.html       (diretório filtrável por cidade)
  - dist/linhas/<cidade>/<slug>.html      (página individual por linha com horários,
                                           itinerário, KPIs, FAQ e JSON-LD)
  - dist/sitemap.xml                      (preserva as URLs centrais de public/sitemap.xml
                                           e acrescenta /linhas/ e todas as páginas geradas)

100% biblioteca padrão do Python 3.12. Nunca gera páginas "finas" sem dados reais.
"""

from __future__ import annotations

import glob
import html
import json
import os
import re
import shutil
import time
import unicodedata
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from typing import Any

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
DIST_DIR = os.path.join(BASE_DIR, "dist")
REGISTRY_FALLBACK = os.path.join(BASE_DIR, "cities", "registry.json")

SITE_ORIGIN = "https://meubusao.app"
OG_IMAGE_URL = f"{SITE_ORIGIN}/og-cover.jpg"
ADSENSE_CLIENT = "ca-pub-9195249549051056"
ADSENSE_SLOT = "9505622092"
PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=br.com.meubusao.bh"

CITY_GUIDE_MAP: dict[str, str] = {
    "bh": "guias/belo-horizonte.html",
    "rmbh": "guias/grande-bh-rmbh.html",
    "contagem": "guias/grande-bh-rmbh.html",
    "betim": "guias/grande-bh-rmbh.html",
    "rj": "guias/rio-de-janeiro.html",
    "cwb": "guias/curitiba.html",
    "poa": "guias/porto-alegre.html",
    "juizdefora": "guias/cidades-mineiras.html",
    "uberlandia": "guias/cidades-mineiras.html",
    "montesclaros": "guias/cidades-mineiras.html",
    "uberaba": "guias/cidades-mineiras.html",
    "governadorvaladares": "guias/cidades-mineiras.html",
    "divinopolis": "guias/cidades-mineiras.html",
    "setelagoas": "guias/cidades-mineiras.html",
    "ipatinga": "guias/cidades-mineiras.html",
    "sp": "guias/sao-paulo.html",
    "campinas": "guias/sao-paulo.html",
    "ssa": "guias/salvador.html",
    "for": "guias/fortaleza.html",
    "mcz": "guias/nordeste.html",
    "slz": "guias/nordeste.html",
    "niteroi": "guias/rio-de-janeiro.html",
}

LIVE_GPS_CITIES = {"bh", "rj"}

BRAND_SVG = """<svg viewBox="0 0 28 28" fill="none">
            <rect x="4" y="4" width="20" height="17" rx="4" fill="currentColor"/>
            <rect x="6.5" y="7" width="15" height="6.5" rx="1.5" fill="#0B3D60"/>
            <circle cx="9" cy="17.5" r="1.6" fill="#E87722"/>
            <circle cx="19" cy="17.5" r="1.6" fill="#E87722"/>
            <rect x="6.5" y="21" width="3.5" height="3" rx="1" fill="currentColor"/>
            <rect x="18" y="21" width="3.5" height="3" rx="1" fill="currentColor"/>
          </svg>"""


def esc(value: Any) -> str:
    return html.escape(str(value or ""), quote=True)


def safe_filename(short_name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(short_name).strip().upper())


def natural_sort_key(short_name: str) -> tuple[Any, ...]:
    parts = re.split(r"(\d+)", str(short_name or "").strip().upper())
    return tuple((0, int(p)) if p.isdigit() else (1, p) for p in parts if p)


def slugify_line(short_name: str) -> str:
    raw = unicodedata.normalize("NFD", str(short_name or "").strip())
    ascii_text = "".join(ch for ch in raw if unicodedata.category(ch) != "Mn")
    slug = re.sub(r"[^a-z0-9_-]+", "-", ascii_text.lower())
    slug = re.sub(r"-+", "-", slug).strip("-")
    return slug or "linha"


def format_fare(fare: Any) -> str:
    try:
        val = float(fare)
        if val > 0:
            return f"R$ {val:.2f}".replace(".", ",")
    except (TypeError, ValueError):
        pass
    return ""


def normalize_hex_color(color: Any, fallback: str = "#0B3D60") -> str:
    raw = str(color or "").strip().lstrip("#")
    if re.fullmatch(r"[0-9A-Fa-f]{6}", raw):
        return f"#{raw.upper()}"
    return fallback


def is_very_light_color(hex_color: str) -> bool:
    raw = hex_color.lstrip("#")
    if len(raw) != 6:
        return False
    r, g, b = int(raw[0:2], 16), int(raw[2:4], 16), int(raw[4:6], 16)
    luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
    return luminance > 0.72


def parse_minutes(time_str: str, fallback: int | None = None) -> int | None:
    if isinstance(fallback, (int, float)):
        return int(fallback)
    m = re.match(r"^(\d{1,2}):(\d{2})", str(time_str or "").strip())
    if not m:
        return None
    hh, mm = int(m.group(1)), int(m.group(2))
    if 0 <= hh <= 35 and 0 <= mm <= 59:
        return hh * 60 + mm
    return None


def extract_times_list(entries: Any) -> list[tuple[str, int | None]]:
    if not isinstance(entries, list):
        return []
    out: list[tuple[str, int | None]] = []
    seen: set[str] = set()
    for item in entries:
        if isinstance(item, dict):
            tstr = str(item.get("time") or item.get("departure_time") or "").strip()
            mins = parse_minutes(tstr, item.get("minutes") if item.get("minutes") is not None else item.get("minutes_from_midnight"))
        else:
            tstr = str(item or "").strip()
            mins = parse_minutes(tstr)
        if not tstr:
            continue
        tshort = tstr[:5] if re.match(r"^\d{2}:\d{2}", tstr) else tstr
        if tshort not in seen:
            seen.add(tshort)
            out.append((tshort, mins))
    return out


def extract_streets_list(itin: dict[str, Any]) -> list[str]:
    streets_raw = itin.get("streets") or []
    result: list[str] = []
    seen: set[str] = set()
    for s in streets_raw:
        if isinstance(s, dict):
            name = str(s.get("street_name") or s.get("name") or "").strip()
        else:
            name = str(s or "").strip()
        key = name.lower()
        if name and key not in seen:
            seen.add(key)
            result.append(name)
    if not result:
        for st in itin.get("stops") or []:
            if not isinstance(st, dict):
                continue
            name = str(st.get("street_name") or st.get("stop_name") or "").strip()
            key = name.lower()
            if name and key not in seen:
                seen.add(key)
                result.append(name)
    return result


def compute_headway_label(times: list[tuple[str, int | None]]) -> str:
    if len(times) < 2:
        return ""
    mins_list = [m for _, m in times if m is not None]
    if len(mins_list) < 2:
        return ""
    span = max(mins_list) - min(mins_list)
    if span <= 0:
        return ""
    avg = round(span / (len(mins_list) - 1))
    if 1 <= avg <= 240:
        return f"~{avg} min"
    return ""


def truncate_text(text: str, max_len: int) -> str:
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(text) <= max_len:
        return text
    return text[: max_len - 1].rstrip(" ,;:-/") + "…"


def load_json(path: str) -> Any:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def load_active_cities() -> list[dict[str, Any]]:
    path = os.path.join(DIST_DIR, "data", "cities.json")
    if not os.path.exists(path):
        path = REGISTRY_FALLBACK
    if not os.path.exists(path):
        return []
    data = load_json(path)
    items = data.get("cities", data) if isinstance(data, dict) else data
    return [c for c in items if isinstance(c, dict) and c.get("status") == "active"]


def build_detail_index(lines_dir: str) -> dict[str, str]:
    index: dict[str, str] = {}
    if not os.path.isdir(lines_dir):
        return index
    for fp in glob.glob(os.path.join(lines_dir, "*.json")):
        stem = os.path.splitext(os.path.basename(fp))[0]
        index[stem] = fp
        index[stem.upper()] = fp
        index[stem.lower()] = fp
        try:
            # Lê apenas o começo do arquivo para indexar route.short_name rapidamente
            with open(fp, "r", encoding="utf-8") as f:
                snippet = f.read(1024)
            m = re.search(r'"short_name"\s*:\s*"([^"]+)"', snippet)
            if m:
                sname = m.group(1).strip()
                index[sname] = fp
                index[sname.upper()] = fp
                index[safe_filename(sname)] = fp
        except OSError:
            pass
    return index


def find_detail_path(detail_index: dict[str, str], short_name: str) -> str | None:
    sn = str(short_name or "").strip()
    for key in (sn, sn.upper(), sn.lower(), safe_filename(sn), safe_filename(sn).lower()):
        if key in detail_index:
            return detail_index[key]
    return None


def adsense_head_tag() -> str:
    return (
        f'<meta name="google-adsense-account" content="{ADSENSE_CLIENT}" />\n'
        f'  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={ADSENSE_CLIENT}" crossorigin="anonymous"></script>'
    )


def adsense_unit_html() -> str:
    return f"""<div class="seo-ad-wrap" aria-label="Publicidade">
      <span class="seo-ad-label">Publicidade</span>
      <ins class="adsbygoogle"
           style="display:block"
           data-ad-client="{ADSENSE_CLIENT}"
           data-ad-slot="{ADSENSE_SLOT}"
           data-ad-format="auto"
           data-full-width-responsive="true"></ins>
      <script>(adsbygoogle = window.adsbygoogle || []).push({{}});</script>
    </div>"""


def render_header(prefix: str, current: str = "lines") -> str:
    cls_lines = ' class="is-current"' if current == "lines" else ""
    return f"""<header class="ed-header">
    <div class="ed-header-inner">
      <a class="ed-brand" href="{prefix}">
        <span class="ed-brand-mark" aria-hidden="true">
          {BRAND_SVG}
        </span>
        <span>Meu Busão</span>
      </a>
      <nav class="ed-nav" aria-label="Navegação principal">
        <a class="ed-nav-cta" href="{prefix}">Abrir App</a>
        <a{cls_lines} href="{prefix}linhas/">Linhas</a>
        <a href="{prefix}guias/">Guias por Cidade</a>
        <a href="{prefix}guia-uso.html">Como Usar</a>
        <a href="{prefix}sobre.html">Sobre</a>
        <a href="{prefix}contato.html">Contato</a>
      </nav>
    </div>
  </header>"""


def render_footer(prefix: str) -> str:
    return f"""<footer class="ed-footer">
    <div class="ed-footer-inner">
      <div class="ed-footer-links">
        <a href="{prefix}">Início (App)</a>
        <a href="{prefix}linhas/">Linhas e Horários</a>
        <a href="{prefix}guias/">Guias por Cidade</a>
        <a href="{prefix}guia-uso.html">Como Usar</a>
        <a href="{prefix}sobre.html">Sobre</a>
        <a href="{prefix}contato.html">Contato</a>
        <a href="{prefix}termos.html">Termos de Uso</a>
        <a href="{prefix}privacidade.html">Política de Privacidade</a>
      </div>
      <p class="ed-footer-copy">
        <strong>Meu Busão</strong> © 2026 — Informações independentes baseadas em dados públicos oficiais de mobilidade urbana. Consulte também o aplicativo Android gratuito na Google Play.
      </p>
    </div>
  </footer>"""


def json_ld_script(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    raw = raw.replace("</", "<\\/")
    return f'<script type="application/ld+json">{raw}</script>'


def render_line_page(
    city: dict[str, Any],
    line_meta: dict[str, Any],
    detail: dict[str, Any],
    slug: str,
    neighbors: list[dict[str, str]],
    today_iso: str,
) -> tuple[str, bool, bool]:
    cid = city["id"]
    city_name = str(city.get("name") or cid)
    uf = str(city.get("state") or "").upper()
    agency = str(
        (detail.get("route") or {}).get("agency_name")
        or city.get("agency")
        or city.get("agency_name")
        or "Órgão municipal"
    ).strip()
    # Corrige typo frequente da base SUMOB
    agency = agency.replace("Superintedência", "Superintendência")

    route = detail.get("route") or {}
    short_name = str(route.get("short_name") or line_meta.get("short_name") or "").strip()
    long_name = str(route.get("long_name") or line_meta.get("long_name") or f"Linha {short_name}").strip()
    fare_str = format_fare(route.get("fare") if route.get("fare") is not None else line_meta.get("fare"))
    is_sup = bool(route.get("is_suplementar") or line_meta.get("is_suplementar"))
    badge_bg = normalize_hex_color(route.get("color") or line_meta.get("color"), "#0B3D60")
    if is_sup and badge_bg in ("#0B3D60", "#012841"):
        badge_bg = "#D97706"
    badge_fg = "#0B2438" if is_very_light_color(badge_bg) else "#FFFFFF"

    has_live_gps = cid in LIVE_GPS_CITIES
    guide_rel = CITY_GUIDE_MAP.get(cid, "guias/")
    app_url = f"../../?cidade={urllib.parse.quote(cid)}&linha={urllib.parse.quote(short_name)}"
    canonical = f"{SITE_ORIGIN}/linhas/{cid}/{slug}.html"

    directions = detail.get("directions") or []
    schedules = detail.get("schedules") or {}
    itineraries = detail.get("itineraries") or {}

    parsed_dirs: list[dict[str, Any]] = []
    total_departures = 0
    all_unique_streets: list[str] = []
    seen_streets: set[str] = set()
    max_stops = 0

    for d in directions:
        if not isinstance(d, dict):
            continue
        dk = d.get("direction_key") or ""
        sch = schedules.get(dk) or {}
        util_t = extract_times_list(sch.get("util"))
        sab_t = extract_times_list(sch.get("sabado"))
        dom_t = extract_times_list(sch.get("domingo"))
        dir_total = len(util_t) + len(sab_t) + len(dom_t)
        total_departures += dir_total

        itin = itineraries.get(dk) or {}
        streets = extract_streets_list(itin)
        for st in streets:
            sk = st.lower()
            if sk not in seen_streets:
                seen_streets.add(sk)
                all_unique_streets.append(st)
        stops_count = len(itin.get("stops") or []) or int(d.get("stops_count") or 0)
        if stops_count > max_stops:
            max_stops = stops_count

        parsed_dirs.append(
            {
                "key": dk,
                "name": str(d.get("direction_name") or "").strip(),
                "headsign": str(d.get("headsign") or "").strip(),
                "mode_label": str(d.get("mode_label") or "").strip(),
                "is_round_trip": bool(d.get("is_round_trip")),
                "return_stop_name": str(d.get("return_stop_name") or "").strip(),
                "avg_duration_min": int(d.get("avg_duration_min") or 0),
                "stops_count": stops_count,
                "util": util_t,
                "sabado": sab_t,
                "domingo": dom_t,
                "streets": streets,
                "total_deps": dir_total,
            }
        )

    # Fallback se directions vier vazio mas houver chaves em schedules/itineraries
    if not parsed_dirs and (schedules or itineraries):
        all_keys = list(dict.fromkeys(list(schedules.keys()) + list(itineraries.keys())))
        for dk in all_keys:
            sch = schedules.get(dk) or {}
            util_t = extract_times_list(sch.get("util"))
            sab_t = extract_times_list(sch.get("sabado"))
            dom_t = extract_times_list(sch.get("domingo"))
            dir_total = len(util_t) + len(sab_t) + len(dom_t)
            total_departures += dir_total
            itin = itineraries.get(dk) or {}
            streets = extract_streets_list(itin)
            for st in streets:
                sk = st.lower()
                if sk not in seen_streets:
                    seen_streets.add(sk)
                    all_unique_streets.append(st)
            stops_count = len(itin.get("stops") or [])
            if stops_count > max_stops:
                max_stops = stops_count
            parsed_dirs.append(
                {
                    "key": dk,
                    "name": dk or "Itinerário Principal",
                    "headsign": "",
                    "mode_label": "",
                    "is_round_trip": False,
                    "return_stop_name": "",
                    "avg_duration_min": 0,
                    "stops_count": stops_count,
                    "util": util_t,
                    "sabado": sab_t,
                    "domingo": dom_t,
                    "streets": streets,
                    "total_deps": dir_total,
                }
            )

    # Quality gate rigoroso: exige pelo menos 1 saída real OU 3 ruas/paradas reais
    if total_departures < 1 and len(all_unique_streets) < 3:
        return "", False, True

    # Guarda contra thin content: 0 horários programados E < 5 ruas/paradas => noindex + fora do sitemap
    is_thin = total_departures == 0 and max(len(all_unique_streets), max_stops) < 5

    # Direção principal (com mais saídas úteis ou mais saídas totais)
    primary = max(parsed_dirs, key=lambda x: (len(x["util"]), x["total_deps"], len(x["streets"]))) if parsed_dirs else None
    primary_util = primary["util"] if primary else []
    primary_sab = primary["sabado"] if primary else []
    primary_dom = primary["domingo"] if primary else []
    first_util = primary_util[0][0] if primary_util else ""
    last_util = primary_util[-1][0] if primary_util else ""
    headway_util = compute_headway_label(primary_util)
    avg_dur = primary["avg_duration_min"] if primary else 0

    # KPIs exibindo somente métricas com valor real
    kpis: list[tuple[str, str]] = []
    if first_util:
        kpis.append(("Primeira saída (útil)", first_util))
    if last_util:
        kpis.append(("Última saída (útil)", last_util))
    if primary_util:
        kpis.append(("Saídas (dia útil)", str(len(primary_util))))
    elif total_departures > 0:
        kpis.append(("Saídas registradas", str(total_departures)))
    if avg_dur > 0:
        kpis.append(("Duração média", f"{avg_dur} min"))
    elif max_stops > 0:
        kpis.append(("Paradas no trajeto", str(max_stops)))
    elif len(all_unique_streets) > 0:
        kpis.append(("Vias no itinerário", str(len(all_unique_streets))))

    # Meta title & description otimizados para CTR
    page_title = f"Linha {short_name} ({city_name}) — Horários, Itinerário e Pontos | Meu Busão"
    if len(page_title) > 75:
        page_title = f"Linha {short_name} ({city_name}) — Horários e Pontos | Meu Busão"
    count_bits = []
    if total_departures > 0:
        count_bits.append(f"{total_departures} horários")
    if max_stops > 0:
        count_bits.append(f"{max_stops} paradas")
    elif len(all_unique_streets) > 0:
        count_bits.append(f"{len(all_unique_streets)} vias")
    counts_txt = " e ".join(count_bits)
    fare_bit = f" • Tarifa ref. {fare_str}" if fare_str else ""
    if first_util and last_util:
        meta_desc = (
            f"Linha {short_name} ({long_name}) em {city_name}/{uf}: saídas úteis das {first_util} às {last_util}"
            f"{f' ({counts_txt})' if counts_txt else ''}{fare_bit}. Veja itinerário e pontos no Meu Busão."
        )
    else:
        meta_desc = (
            f"Linha {short_name} ({long_name}) em {city_name}/{uf} ({agency})"
            f"{f': {counts_txt}' if counts_txt else ''}{fare_bit}. Consulte itinerário, pontos e mapa no Meu Busão."
        )
    meta_desc = truncate_text(meta_desc, 160)

    # Renderiza blocos de horários (até 6 sentidos principais)
    schedule_blocks: list[str] = []
    for d in parsed_dirs[:6]:
        if d["total_deps"] == 0:
            continue
        heading_parts = []
        if d["name"]:
            heading_parts.append(d["name"])
        if d["headsign"] and d["headsign"].lower() != d["name"].lower():
            heading_parts.append(f"→ {d['headsign']}")
        dir_title = " ".join(heading_parts) or "Sentido principal"
        if d["mode_label"] and d["mode_label"].lower() not in ("principal", ""):
            dir_title += f" ({d['mode_label']})"

        meta_bits = []
        if d["avg_duration_min"] > 0:
            meta_bits.append(f"~{d['avg_duration_min']} min")
        if d["stops_count"] > 0:
            meta_bits.append(f"{d['stops_count']} paradas")
        if d["is_round_trip"] and d["return_stop_name"]:
            meta_bits.append(f"Retorno: {d['return_stop_name']}")
        meta_line = " • ".join(meta_bits)

        day_sections = []
        day_defs = [
            ("Dias Úteis", d["util"], True),
            ("Sábado", d["sabado"], False),
            ("Domingo e Feriados", d["domingo"], False),
        ]
        for label, tlist, is_open in day_defs:
            if not tlist:
                continue
            hw = compute_headway_label(tlist)
            extra = f" • {tlist[0][0]}–{tlist[-1][0]}" + (f" ({hw})" if hw else "") if len(tlist) >= 2 else ""
            pills = "".join(f'<span class="seo-time-pill">{esc(t)}</span>' for t, _ in tlist)
            open_attr = " open" if is_open else ""
            day_sections.append(
                f"""<details class="seo-day-section"{open_attr}>
          <summary><span>{esc(label)}</span><span class="seo-day-count">{len(tlist)} saídas{esc(extra)}</span></summary>
          <div class="seo-times-grid">{pills}</div>
        </details>"""
            )
        if day_sections:
            schedule_blocks.append(
                f"""<div class="seo-dir-block">
        <div class="seo-dir-head">
          <h3>{esc(dir_title)}</h3>
          {f'<span class="seo-dir-meta">{esc(meta_line)}</span>' if meta_line else ''}
        </div>
        {''.join(day_sections)}
      </div>"""
            )

    if schedule_blocks:
        extra_dirs_note = ""
        if len([d for d in parsed_dirs if d["total_deps"] > 0]) > 6:
            extra_dirs_note = f'<p class="ed-meta" style="margin-top:10px;">Esta linha possui variações adicionais. <a href="{esc(app_url)}">Abra no aplicativo web</a> para consultar todos os sub-itinerários.</p>'
        schedules_html = f"""<article class="ed-card" id="horarios">
      <h2>Quadro de horários — Linha {esc(short_name)}</h2>
      <p>Saídas programadas no ponto de controle de acordo com os dados oficiais de <strong>{esc(agency)}</strong>. Toque em <em>Sábado</em> ou <em>Domingo e Feriados</em> para expandir os demais quadros.</p>
      {''.join(schedule_blocks)}
      {extra_dirs_note}
    </article>"""
    else:
        schedules_html = f"""<article class="ed-card" id="horarios">
      <h2>Horários em tempo real — Linha {esc(short_name)}</h2>
      <p>Para a linha <strong>{esc(short_name)}</strong> em {esc(city_name)}, o quadro de partidas varia conforme operação diária de <strong>{esc(agency)}</strong>. Consulte as próximas saídas e o mapa interativo diretamente no aplicativo.</p>
      <div class="seo-cta-bar">
        <a class="ed-btn-primary" href="{esc(app_url)}">Abrir linha {esc(short_name)} no App Web →</a>
      </div>
    </article>"""

    # Itinerário e principais vias (até 2 sentidos principais ou lista agregada)
    itin_blocks: list[str] = []
    dirs_with_streets = [d for d in parsed_dirs if d["streets"]]
    for d in dirs_with_streets[:2]:
        label_parts = []
        if d["name"]:
            label_parts.append(d["name"])
        if d["headsign"] and d["headsign"].lower() != d["name"].lower():
            label_parts.append(f"→ {d['headsign']}")
        dir_label = " ".join(label_parts) or "Trajeto principal"
        lis = "".join(f"<li>{esc(st)}</li>" for st in d["streets"][:60])
        more = (
            f'<p style="font-size:0.84rem;color:var(--ed-muted);margin-top:8px;">+ {len(d["streets"]) - 60} vias adicionais disponíveis no mapa interativo.</p>'
            if len(d["streets"]) > 60
            else ""
        )
        itin_blocks.append(
            f"""<div class="seo-dir-block">
        <div class="seo-dir-head">
          <h3>{esc(dir_label)}</h3>
          <span class="seo-dir-meta">{len(d["streets"])} vias{f' • {d["stops_count"]} paradas' if d["stops_count"] else ''}</span>
        </div>
        <ol class="seo-streets-list">{lis}</ol>
        {more}
      </div>"""
        )

    if itin_blocks:
        itinerary_html = f"""<article class="ed-card" id="itinerario">
      <h2>Itinerário e principais ruas da linha {esc(short_name)}</h2>
      <p>Confira a sequência de vias atendidas em <strong>{esc(city_name)}</strong>. Para ver a estimativa exata de passagem em cada parada e marcar o seu <strong>Meu Ponto</strong>, abra a linha no mapa interativo.</p>
      {''.join(itin_blocks)}
      <div class="ed-tip">
        <strong>Dica prática:</strong> no <a href="{esc(app_url)}">Meu Busão</a> você pode tocar diretamente em um ponto no mapa para salvá-lo como <strong>Meu Ponto</strong> e ativar alertas antes de o ônibus passar.
      </div>
    </article>"""
    else:
        itinerary_html = ""

    # FAQ dinâmico (4 perguntas únicas por linha, espelhadas no JSON-LD)
    if first_util and last_util:
        q1_a = (
            f"Nos dias úteis, a primeira saída programada da linha {short_name} ({long_name}) no sentido principal "
            f"ocorre às {first_util} e a última às {last_util}, totalizando {len(primary_util)} viagens"
            + (f" com intervalo médio aproximado de {headway_util}." if headway_util else ".")
        )
    else:
        q1_a = f"Você pode consultar as próximas partidas atualizadas da linha {short_name} ({long_name}) diretamente no aplicativo web ou Android do Meu Busão."

    sat_sun_parts = []
    if primary_sab:
        sat_sun_parts.append(f"aos sábados ({len(primary_sab)} saídas, das {primary_sab[0][0]} às {primary_sab[-1][0]})")
    if primary_dom:
        sat_sun_parts.append(f"aos domingos e feriados ({len(primary_dom)} saídas, das {primary_dom[0][0]} às {primary_dom[-1][0]})")
    if sat_sun_parts:
        q2_a = f"Sim. No sentido principal, a linha {short_name} opera " + " e ".join(sat_sun_parts) + "."
    else:
        q2_a = f"Os quadros de sábado, domingo e feriados podem variar conforme a programação de {agency}. Confira a aba correspondente no Meu Busão antes de sair."

    if fare_str:
        q3_a = f"A tarifa de referência registrada na base oficial de {agency} para a linha {short_name} é de {fare_str}. Valores promocionais ou integrações podem variar conforme o cartão de bilhetagem de {city_name}."
    else:
        q3_a = f"A tarifa segue a tabela oficial vigente de {agency} em {city_name}. Veja regras de cartão e integração no guia completo da cidade."

    if has_live_gps:
        q4_a = f"Sim! {city_name} conta com rastreamento GPS ao vivo integrado no Meu Busão. Abra a linha {short_name} no aplicativo para acompanhar os veículos em deslocamento no mapa."
    else:
        q4_a = f"No momento, em {city_name} o Meu Busão exibe horários programados oficiais e itinerário completo com estimativa por parada. Assim que {agency} disponibilizar sinal GPS público aberto, a função ao vivo será ativada."

    faqs = [
        (f"Qual o horário da linha {short_name} em {city_name}?", q1_a),
        (f"A linha {short_name} circula aos sábados, domingos e feriados?", q2_a),
        (f"Qual o valor da passagem do ônibus {short_name}?", q3_a),
        (f"A linha {short_name} tem GPS em tempo real no Meu Busão?", q4_a),
    ]

    summary_parts = [f"A linha <strong>{esc(short_name)} — {esc(long_name)}</strong> atende passageiros em <strong>{esc(city_name)} ({esc(uf)})</strong> sob gestão de <strong>{esc(agency)}</strong>."]
    if first_util and last_util:
        summary_parts.append(f"Em dias úteis, o sentido principal tem operação entre <strong>{esc(first_util)}</strong> e <strong>{esc(last_util)}</strong>" + (f" (intervalo médio de <strong>{esc(headway_util)}</strong>)" if headway_util else "") + ".")
    if len(all_unique_streets) >= 3:
        sample_streets = ", ".join(esc(s) for s in all_unique_streets[:4])
        summary_parts.append(f"Entre as vias percorridas estão {sample_streets}.")
    if fare_str:
        summary_parts.append(f"A tarifa de referência é <strong>{esc(fare_str)}</strong>.")

    faq_html = "".join(
        f'<details class="seo-faq-item"><summary>{esc(q)}</summary><p>{esc(a)}</p></details>'
        for q, a in faqs
    )

    # JSON-LD @graph (BreadcrumbList + FAQPage)
    ld_graph = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Início", "item": f"{SITE_ORIGIN}/"},
                    {"@type": "ListItem", "position": 2, "name": "Linhas", "item": f"{SITE_ORIGIN}/linhas/"},
                    {"@type": "ListItem", "position": 3, "name": city_name, "item": f"{SITE_ORIGIN}/linhas/{cid}/"},
                    {"@type": "ListItem", "position": 4, "name": f"Linha {short_name}", "item": canonical},
                ],
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a},
                    }
                    for q, a in faqs
                ],
            },
        ],
    }

    # Linhas vizinhas
    neighbor_cards = ""
    if neighbors:
        cards = []
        for nb in neighbors:
            nb_bg = normalize_hex_color(nb.get("color"), "#0B3D60")
            nb_fg = "#0B2438" if is_very_light_color(nb_bg) else "#FFFFFF"
            cards.append(
                f"""<a class="seo-line-card" href="{esc(nb['href'])}">
          <span class="seo-line-badge is-sm" style="background:{nb_bg};color:{nb_fg};">{esc(nb['short_name'])}</span>
          <span class="seo-line-card-body">
            <span class="seo-line-card-title">{esc(nb['long_name'])}</span>
            <span class="seo-line-card-sub">{esc(city_name)} • Ver horários →</span>
          </span>
        </a>"""
            )
        neighbor_cards = f"""<section class="ed-card">
      <h2>Outras linhas de ônibus em {esc(city_name)}</h2>
      <div class="seo-related-grid">{''.join(cards)}</div>
      <p style="margin:14px 0 0;font-size:0.9rem;"><a href="./"><strong>← Ver todas as linhas de {esc(city_name)}</strong></a> • <a href="../../{esc(guide_rel)}">Guia de transporte de {esc(city_name)} →</a></p>
    </section>"""

    kpis_html = ""
    if kpis:
        kpis_html = '<div class="seo-kpi-grid">' + "".join(
            f'<div class="seo-kpi"><span class="seo-kpi-label">{esc(lbl)}</span><span class="seo-kpi-value">{esc(val)}</span></div>'
            for lbl, val in kpis[:4]
        ) + "</div>"

    meta_pills = [f"<span>{esc(city_name)} — {esc(uf)}</span>", f"<span>Órgão: {esc(agency)}</span>"]
    if fare_str:
        meta_pills.append(f"<span>Tarifa ref.: {esc(fare_str)}</span>")
    if has_live_gps:
        meta_pills.append('<span class="seo-live-pill">GPS ao vivo disponível</span>')

    kicker = "GPS ao Vivo • Horários Oficiais" if has_live_gps else f"Horários Oficiais • {uf}"
    robots_tag = '\n  <meta name="robots" content="noindex, follow" />' if is_thin else ""

    doc = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0B3D60" />{robots_tag}
  <meta name="description" content="{esc(meta_desc)}" />
  <title>{esc(page_title)}</title>
  <link rel="canonical" href="{esc(canonical)}" />
  <meta property="og:type" content="article" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:title" content="{esc(page_title)}" />
  <meta property="og:description" content="{esc(meta_desc)}" />
  <meta property="og:url" content="{esc(canonical)}" />
  <meta property="og:site_name" content="Meu Busão" />
  <meta property="og:image" content="{esc(OG_IMAGE_URL)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{esc(page_title)}" />
  <meta name="twitter:description" content="{esc(meta_desc)}" />
  <meta name="twitter:image" content="{esc(OG_IMAGE_URL)}" />
  <link rel="icon" type="image/svg+xml" href="../../icon.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="../../editorial.css" />
  {adsense_head_tag()}
  {json_ld_script(ld_graph)}
</head>
<body>
  {render_header("../../", current="lines")}

  <main class="ed-main">
    <nav class="ed-breadcrumb" aria-label="Caminho de navegação">
      <a href="../../">Início</a>
      <span>/</span>
      <a href="../">Linhas</a>
      <span>/</span>
      <a href="./">{esc(city_name)}</a>
      <span>/</span>
      <span>Linha {esc(short_name)}</span>
    </nav>

    <section class="ed-hero">
      <span class="ed-kicker">{esc(kicker)}</span>
      <div class="seo-line-hero-head">
        <span class="seo-line-badge" style="background:{badge_bg};color:{badge_fg};">{esc(short_name)}</span>
        <div class="seo-line-hero-title">
          <h1>Linha {esc(short_name)} — {esc(long_name)}</h1>
        </div>
      </div>
      <div class="ed-meta">
        {''.join(meta_pills)}
      </div>
      {kpis_html}
      <div class="seo-cta-bar">
        <a class="ed-btn-primary" href="{esc(app_url)}">📍 Ver GPS e Meu Ponto no App</a>
        <a class="ed-btn-secondary" href="{esc(PLAY_STORE_URL)}" target="_blank" rel="noopener noreferrer">📲 Baixar App Android Grátis</a>
      </div>
    </section>

    {adsense_unit_html()}

    {schedules_html}

    {itinerary_html}

    <article class="ed-card" id="faq">
      <h2>Resumo e Perguntas Frequentes</h2>
      <p>{' '.join(summary_parts)}</p>
      <div class="seo-faq-list">{faq_html}</div>
    </article>

    {neighbor_cards}

    <section class="ed-cta">
      <div>
        <h2>Acompanhe a linha {esc(short_name)} com menos cliques</h2>
        <p>Favorite sua linha para abrir direto na inicialização, marque o Meu Ponto e compartilhe "Estou a caminho." pelo WhatsApp.</p>
      </div>
      <div class="ed-cta-actions">
        <a class="ed-btn-primary" href="{esc(app_url)}">Abrir no App Web</a>
        <a class="ed-btn-secondary" href="{esc(PLAY_STORE_URL)}" target="_blank" rel="noopener noreferrer">Google Play</a>
      </div>
    </section>
  </main>

  {render_footer("../../")}
</body>
</html>
"""
    return doc, True, is_thin


def render_city_hub(
    city: dict[str, Any],
    entries: list[dict[str, str]],
    today_iso: str,
) -> str:
    cid = city["id"]
    city_name = str(city.get("name") or cid)
    uf = str(city.get("state") or "").upper()
    agency = str(city.get("agency") or city.get("agency_name") or "Órgão municipal").strip()
    has_live_gps = cid in LIVE_GPS_CITIES
    guide_rel = CITY_GUIDE_MAP.get(cid, "guias/")
    canonical = f"{SITE_ORIGIN}/linhas/{cid}/"
    app_city_url = f"../../?cidade={urllib.parse.quote(cid)}"

    page_title = f"Linhas de Ônibus em {city_name} ({uf}) — Horários e Itinerários | Meu Busão"
    meta_desc = truncate_text(
        f"Lista completa com {len(entries)} linhas de ônibus em {city_name} ({uf}) — {agency}. "
        f"Pesquise por número ou nome do bairro e consulte horários, itinerários e pontos.",
        160,
    )

    ld_graph = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "CollectionPage",
                "name": page_title,
                "url": canonical,
                "inLanguage": "pt-BR",
                "description": meta_desc,
                "dateModified": today_iso,
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": 1, "name": "Início", "item": f"{SITE_ORIGIN}/"},
                    {"@type": "ListItem", "position": 2, "name": "Linhas", "item": f"{SITE_ORIGIN}/linhas/"},
                    {"@type": "ListItem", "position": 3, "name": city_name, "item": canonical},
                ],
            },
        ],
    }

    cards_html = []
    for e in entries:
        bg = normalize_hex_color(e.get("color"), "#0B3D60")
        fg = "#0B2438" if is_very_light_color(bg) else "#FFFFFF"
        sub = e.get("sub") or f"{city_name} • Ver horários →"
        search_txt = f"{e['short_name']} {e['long_name']}".lower()
        cards_html.append(
            f"""<a class="seo-line-card" href="{esc(e['href'])}" data-search="{esc(search_txt)}">
          <span class="seo-line-badge is-sm" style="background:{bg};color:{fg};">{esc(e['short_name'])}</span>
          <span class="seo-line-card-body">
            <span class="seo-line-card-title">{esc(e['long_name'])}</span>
            <span class="seo-line-card-sub">{esc(sub)}</span>
          </span>
        </a>"""
        )

    kicker = f"{uf} • GPS ao Vivo" if has_live_gps else f"{uf} • {agency}"
    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0B3D60" />
  <meta name="description" content="{esc(meta_desc)}" />
  <title>{esc(page_title)}</title>
  <link rel="canonical" href="{esc(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:title" content="{esc(page_title)}" />
  <meta property="og:description" content="{esc(meta_desc)}" />
  <meta property="og:url" content="{esc(canonical)}" />
  <meta property="og:site_name" content="Meu Busão" />
  <meta property="og:image" content="{esc(OG_IMAGE_URL)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{esc(page_title)}" />
  <meta name="twitter:description" content="{esc(meta_desc)}" />
  <meta name="twitter:image" content="{esc(OG_IMAGE_URL)}" />
  <link rel="icon" type="image/svg+xml" href="../../icon.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="../../editorial.css" />
  {adsense_head_tag()}
  {json_ld_script(ld_graph)}
</head>
<body>
  {render_header("../../", current="lines")}

  <main class="ed-main ed-main-wide">
    <nav class="ed-breadcrumb" aria-label="Caminho de navegação">
      <a href="../../">Início</a>
      <span>/</span>
      <a href="../">Linhas</a>
      <span>/</span>
      <span>{esc(city_name)}</span>
    </nav>

    <section class="ed-hero">
      <span class="ed-kicker">{esc(kicker)}</span>
      <h1>Linhas de Ônibus em {esc(city_name)} ({esc(uf)})</h1>
      <p>Catálogo completo com <strong>{len(entries)} linhas</strong> de {esc(agency)}. Pesquise pelo número ou nome do bairro para abrir horários de dias úteis, sábados, domingos e itinerário completo.</p>
      <div class="seo-cta-bar">
        <a class="ed-btn-primary" href="{esc(app_city_url)}">🗺️ Abrir {esc(city_name)} no App Web</a>
        <a class="ed-btn-secondary" href="{esc(PLAY_STORE_URL)}" target="_blank" rel="noopener noreferrer">📲 Baixar App Android</a>
      </div>
    </section>

    {adsense_unit_html()}

    <section class="ed-card">
      <div class="seo-search-box">
        <input id="line-dir-filter" class="seo-search-input" type="search" placeholder="Filtrar linha por número ou destino (ex: Centro, 51, Estação)..." autocomplete="off" aria-label="Filtrar linhas" />
        <span id="line-dir-count" class="seo-search-count">{len(entries)} linhas</span>
      </div>
      <div id="line-dir-grid" class="seo-line-grid">
        {''.join(cards_html)}
      </div>
      <div id="line-dir-empty" class="seo-empty-filter" hidden>Nenhuma linha encontrada com esse termo. Tente outro número ou bairro.</div>
    </section>

    <section class="ed-cta">
      <div>
        <h2>Quer ver o guia completo de {esc(city_name)}?</h2>
        <p>Entenda cartões de bilhetagem, integrações, estações e dicas práticas do transporte público local.</p>
      </div>
      <div class="ed-cta-actions">
        <a class="ed-btn-primary" href="../../{esc(guide_rel)}">Ler Guia de {esc(city_name)}</a>
        <a class="ed-btn-secondary" href="../">Outras cidades</a>
      </div>
    </section>
  </main>

  {render_footer("../../")}

  <script>
  (function() {{
    var input = document.getElementById("line-dir-filter");
    var grid = document.getElementById("line-dir-grid");
    var countEl = document.getElementById("line-dir-count");
    var emptyEl = document.getElementById("line-dir-empty");
    if (!input || !grid) return;
    var cards = Array.prototype.slice.call(grid.querySelectorAll(".seo-line-card"));
    function norm(s) {{
      return (s || "").toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
    }}
    var indexed = cards.map(function(c) {{
      return {{ el: c, txt: norm(c.getAttribute("data-search")) }};
    }});
    input.addEventListener("input", function() {{
      var q = norm(input.value.trim());
      var shown = 0;
      for (var i = 0; i < indexed.length; i++) {{
        var match = !q || indexed[i].txt.indexOf(q) !== -1;
        indexed[i].el.style.display = match ? "" : "none";
        if (match) shown++;
      }}
      if (countEl) countEl.textContent = shown + (shown === 1 ? " linha" : " linhas");
      if (emptyEl) emptyEl.hidden = shown > 0;
    }});
  }})();
  </script>
</body>
</html>
"""


def render_master_hub(city_summaries: list[dict[str, Any]], total_pages: int, today_iso: str) -> str:
    canonical = f"{SITE_ORIGIN}/linhas/"
    page_title = "Catálogo de Linhas e Horários de Ônibus por Cidade — Meu Busão"
    meta_desc = truncate_text(
        f"Consulte {total_pages} páginas de linhas de ônibus em {len(city_summaries)} localidades brasileiras "
        f"(MG, SP, RJ, BA, CE, AL, MA, PR e RS): horários, itinerários, tarifas e GPS ao vivo.",
        160,
    )
    ld_data = {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": page_title,
        "url": canonical,
        "inLanguage": "pt-BR",
        "description": meta_desc,
        "dateModified": today_iso,
    }

    cards = []
    for cs in city_summaries:
        badge_cls = "ed-city-badge is-live" if cs["has_gps"] else "ed-city-badge"
        badge_txt = f"{cs['uf']} • GPS ao vivo" if cs["has_gps"] else f"{cs['uf']} • {cs['agency']}"
        cards.append(
            f"""<a class="ed-city-card" href="./{esc(cs['id'])}/">
          <span class="{badge_cls}">{esc(badge_txt)}</span>
          <h3>{esc(cs['name'])}</h3>
          <p>{cs['total_lines']} linhas catalogadas com acesso rápido a horários, itinerários e mapa interativo.</p>
          <span class="ed-city-link">Ver todas as linhas →</span>
        </a>"""
        )

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#0B3D60" />
  <meta name="description" content="{esc(meta_desc)}" />
  <title>{esc(page_title)}</title>
  <link rel="canonical" href="{esc(canonical)}" />
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:title" content="{esc(page_title)}" />
  <meta property="og:description" content="{esc(meta_desc)}" />
  <meta property="og:url" content="{esc(canonical)}" />
  <meta property="og:site_name" content="Meu Busão" />
  <meta property="og:image" content="{esc(OG_IMAGE_URL)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{esc(page_title)}" />
  <meta name="twitter:description" content="{esc(meta_desc)}" />
  <meta name="twitter:image" content="{esc(OG_IMAGE_URL)}" />
  <link rel="icon" type="image/svg+xml" href="../icon.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="../editorial.css" />
  {adsense_head_tag()}
  {json_ld_script(ld_data)}
</head>
<body>
  {render_header("../", current="lines")}

  <main class="ed-main ed-main-wide">
    <nav class="ed-breadcrumb" aria-label="Caminho de navegação">
      <a href="../">Início</a>
      <span>/</span>
      <span>Linhas e Horários</span>
    </nav>

    <section class="ed-hero">
      <span class="ed-kicker">Catálogo Nacional • {len(city_summaries)} localidades ativas</span>
      <h1>Linhas e Horários de Ônibus por Cidade</h1>
      <p>Escolha sua cidade para pesquisar linhas municipais e metropolitanas por número ou bairro, consultar quadros de horários oficiais, itinerários rua a rua e abrir o GPS em tempo real quando disponível.</p>
      <div class="seo-cta-bar">
        <a class="ed-btn-primary" href="../">Abrir Aplicativo Web</a>
        <a class="ed-btn-secondary" href="{esc(PLAY_STORE_URL)}" target="_blank" rel="noopener noreferrer">📲 Baixar App Android Grátis</a>
      </div>
    </section>

    <section class="ed-card">
      <h2>Selecione a cidade</h2>
      <div class="ed-grid">
        {''.join(cards)}
      </div>
    </section>

    <section class="ed-cta">
      <div>
        <h2>Quer avisos de embarque e linhas favoritas?</h2>
        <p>Use o aplicativo gratuito do Meu Busão no Android ou no navegador para salvar o seu ponto exato e receber alarmes.</p>
      </div>
      <div class="ed-cta-actions">
        <a class="ed-btn-primary" href="{esc(PLAY_STORE_URL)}" target="_blank" rel="noopener noreferrer">Google Play</a>
        <a class="ed-btn-secondary" href="../guias/">Guias por Cidade</a>
      </div>
    </section>
  </main>

  {render_footer("../")}
</body>
</html>
"""


def _write_urlset(out_path: str, entries: list[tuple[str, str, str, str]]) -> int:
    seen: set[str] = set()
    lines_xml = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for loc, lastmod, changefreq, priority in entries:
        if not loc or loc in seen:
            continue
        seen.add(loc)
        lines_xml.append(
            f"  <url>\n    <loc>{esc(loc)}</loc>\n    <lastmod>{esc(lastmod)}</lastmod>\n"
            f"    <changefreq>{esc(changefreq)}</changefreq>\n    <priority>{esc(priority)}</priority>\n  </url>"
        )
    lines_xml.append("</urlset>\n")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines_xml))
    return len(seen)


def write_sitemap_index(
    core_extra_urls: list[tuple[str, str, str]],
    city_line_urls: dict[str, list[tuple[str, str, str]]],
    today_iso: str,
) -> tuple[int, int]:
    sitemaps_dir = os.path.join(DIST_DIR, "sitemaps")
    if os.path.exists(sitemaps_dir):
        shutil.rmtree(sitemaps_dir)
    os.makedirs(sitemaps_dir, exist_ok=True)

    core_entries: list[tuple[str, str, str, str]] = []
    public_sitemap = os.path.join(PUBLIC_DIR, "sitemap.xml")
    if os.path.exists(public_sitemap):
        tree = ET.parse(public_sitemap)
        root = tree.getroot()
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        for url_el in root.findall("sm:url", ns):
            loc = (url_el.findtext("sm:loc", default="", namespaces=ns) or "").strip()
            if not loc:
                continue
            lastmod = (url_el.findtext("sm:lastmod", default=today_iso, namespaces=ns) or today_iso).strip()
            changefreq = (url_el.findtext("sm:changefreq", default="weekly", namespaces=ns) or "weekly").strip()
            priority = (url_el.findtext("sm:priority", default="0.8", namespaces=ns) or "0.8").strip()
            core_entries.append((loc, lastmod, changefreq, priority))

    for loc, changefreq, priority in core_extra_urls:
        core_entries.append((loc, today_iso, changefreq, priority))

    total_urls = _write_urlset(os.path.join(sitemaps_dir, "core.xml"), core_entries)
    child_sitemaps = [f"{SITE_ORIGIN}/sitemaps/core.xml"]

    for cid in sorted(city_line_urls.keys()):
        entries = [(loc, today_iso, cf, pr) for loc, cf, pr in city_line_urls[cid]]
        if not entries:
            continue
        fname = f"linhas-{cid}.xml"
        total_urls += _write_urlset(os.path.join(sitemaps_dir, fname), entries)
        child_sitemaps.append(f"{SITE_ORIGIN}/sitemaps/{fname}")

    idx_lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for sm_loc in child_sitemaps:
        idx_lines.append(
            f"  <sitemap>\n    <loc>{esc(sm_loc)}</loc>\n    <lastmod>{esc(today_iso)}</lastmod>\n  </sitemap>"
        )
    idx_lines.append("</sitemapindex>\n")
    with open(os.path.join(DIST_DIR, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write("\n".join(idx_lines))
    return total_urls, len(child_sitemaps)


def generate_seo_pages() -> None:
    t0 = time.time()
    if not os.path.isdir(DIST_DIR):
        raise SystemExit(f"Diretório dist/ não encontrado em {DIST_DIR}. Rode export_static.py primeiro.")

    linhas_root = os.path.join(DIST_DIR, "linhas")
    if os.path.exists(linhas_root):
        shutil.rmtree(linhas_root)
    os.makedirs(linhas_root, exist_ok=True)

    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    active_cities = load_active_cities()

    core_sitemap_extras: list[tuple[str, str, str]] = [(f"{SITE_ORIGIN}/linhas/", "weekly", "0.9")]
    city_sitemap_urls: dict[str, list[tuple[str, str, str]]] = {}
    city_summaries: list[dict[str, Any]] = []
    grand_generated = 0
    grand_skipped = 0
    grand_thin = 0

    print("=== Gerando catálogo programático SEO (/linhas/) ===")
    for city in active_cities:
        cid = city["id"]
        city_name = str(city.get("name") or cid)
        uf = str(city.get("state") or "").upper()
        agency = str(city.get("agency") or city.get("agency_name") or "Órgão municipal").strip()

        if cid == "bh":
            lines_json_path = os.path.join(DIST_DIR, "data", "lines.json")
            lines_dir = os.path.join(DIST_DIR, "data", "lines")
        else:
            lines_json_path = os.path.join(DIST_DIR, "data", "cities", cid, "lines.json")
            lines_dir = os.path.join(DIST_DIR, "data", "cities", cid, "lines")

        if not os.path.exists(lines_json_path):
            print(f"  - {cid:20s}: lines.json ausente em dist/ (pulando)")
            continue

        lines_payload = load_json(lines_json_path)
        raw_lines = lines_payload.get("lines", lines_payload) if isinstance(lines_payload, dict) else lines_payload
        if not isinstance(raw_lines, list) or not raw_lines:
            print(f"  - {cid:20s}: lista de linhas vazia (pulando)")
            continue

        raw_lines = sorted(raw_lines, key=lambda r: natural_sort_key(str(r.get("short_name") or "")))
        detail_index = build_detail_index(lines_dir)

        city_out_dir = os.path.join(linhas_root, cid)
        os.makedirs(city_out_dir, exist_ok=True)

        # Atribui slugs determinísticos sem colisão
        used_slugs: set[str] = set()
        line_records: list[dict[str, Any]] = []
        for lm in raw_lines:
            sn = str(lm.get("short_name") or "").strip()
            if not sn:
                continue
            base_slug = slugify_line(sn)
            slug = base_slug
            counter = 2
            while slug in used_slugs:
                slug = f"{base_slug}-{counter}"
                counter += 1
            used_slugs.add(slug)
            line_records.append({"meta": lm, "short_name": sn, "slug": slug})

        # Primeiro passo: determina quais linhas passam no quality gate e guarda detail carregado
        rendered_flags: list[tuple[dict[str, Any], dict[str, Any] | None]] = []
        generated_for_city: list[dict[str, str]] = []
        skipped_city = 0

        for rec in line_records:
            fp = find_detail_path(detail_index, rec["short_name"])
            detail: dict[str, Any] | None = None
            if fp and os.path.exists(fp):
                try:
                    detail = load_json(fp)
                except (OSError, json.JSONDecodeError):
                    detail = None
            rendered_flags.append((rec, detail))

        # Prepara índice de links (fallback para app direto se não houver página individual)
        link_infos: list[dict[str, str]] = []
        for rec, detail in rendered_flags:
            lm = rec["meta"]
            sn = rec["short_name"]
            ln = str((detail or {}).get("route", {}).get("long_name") or lm.get("long_name") or f"Linha {sn}").strip()
            color = (detail or {}).get("route", {}).get("color") or lm.get("color") or "0B3D60"
            fare_str = format_fare((detail or {}).get("route", {}).get("fare") if detail else lm.get("fare"))
            has_detail = False
            if detail:
                dirs = detail.get("directions") or []
                scheds = detail.get("schedules") or {}
                itins = detail.get("itineraries") or {}
                dep_cnt = sum(
                    len(extract_times_list((scheds.get(k) or {}).get(dt)))
                    for k in scheds
                    for dt in ("util", "sabado", "domingo")
                )
                street_cnt = max((len(extract_streets_list(it)) for it in itins.values()), default=0)
                has_detail = dep_cnt >= 1 or street_cnt >= 3

            href = f"./{rec['slug']}.html" if has_detail else f"../../?cidade={urllib.parse.quote(cid)}&linha={urllib.parse.quote(sn)}"
            sub_bits = []
            if fare_str:
                sub_bits.append(fare_str)
            sub_bits.append("Ver horários →" if has_detail else "Abrir no app →")
            link_infos.append(
                {
                    "short_name": sn,
                    "long_name": ln,
                    "color": str(color),
                    "href": href,
                    "sub": " • ".join(sub_bits),
                    "slug": rec["slug"],
                    "has_detail": "1" if has_detail else "0",
                }
            )

        # Renderiza páginas individuais
        gen_only = [info for info in link_infos if info["has_detail"] == "1"]
        gen_index_map = {info["slug"]: idx for idx, info in enumerate(gen_only)}

        for idx, (rec, detail) in enumerate(rendered_flags):
            info = link_infos[idx]
            if info["has_detail"] != "1" or not detail:
                skipped_city += 1
                continue
            pos = gen_index_map[rec["slug"]]
            neighbors: list[dict[str, str]] = []
            if len(gen_only) > 1:
                for offset in range(1, min(9, len(gen_only))):
                    nb = gen_only[(pos + offset) % len(gen_only)]
                    neighbors.append(nb)

            html_doc, ok, is_thin = render_line_page(city, rec["meta"], detail, rec["slug"], neighbors, today_iso)
            if not ok:
                info["has_detail"] = "0"
                info["href"] = f"../../?cidade={urllib.parse.quote(cid)}&linha={urllib.parse.quote(rec['short_name'])}"
                info["sub"] = "Abrir no app →"
                skipped_city += 1
                continue

            out_file = os.path.join(city_out_dir, f"{rec['slug']}.html")
            with open(out_file, "w", encoding="utf-8") as f:
                f.write(html_doc)
            generated_for_city.append(info)
            if is_thin:
                grand_thin += 1
            else:
                city_sitemap_urls.setdefault(cid, []).append(
                    (f"{SITE_ORIGIN}/linhas/{cid}/{rec['slug']}.html", "weekly", "0.65")
                )

        # Renderiza hub da cidade
        hub_html = render_city_hub(city, link_infos, today_iso)
        with open(os.path.join(city_out_dir, "index.html"), "w", encoding="utf-8") as f:
            f.write(hub_html)
        core_sitemap_extras.append((f"{SITE_ORIGIN}/linhas/{cid}/", "weekly", "0.8"))

        gen_cnt = len(generated_for_city)
        grand_generated += gen_cnt
        grand_skipped += skipped_city
        city_summaries.append(
            {
                "id": cid,
                "name": city_name,
                "uf": uf,
                "agency": agency,
                "has_gps": cid in LIVE_GPS_CITIES,
                "total_lines": len(link_infos),
                "generated": gen_cnt,
            }
        )
        print(f"  - {cid:20s}: {len(link_infos):4d} linhas | {gen_cnt:4d} páginas criadas | {skipped_city:3d} puladas (sem dados suficientes)")

    # Hub geral /linhas/index.html
    master_html = render_master_hub(city_summaries, grand_generated, today_iso)
    with open(os.path.join(linhas_root, "index.html"), "w", encoding="utf-8") as f:
        f.write(master_html)

    # Sitemap Index em dist/sitemap.xml + sitemaps/core.xml + sitemaps/linhas-<cid>.xml
    total_urls, total_sitemaps = write_sitemap_index(core_sitemap_extras, city_sitemap_urls, today_iso)
    elapsed = time.time() - t0
    print(
        f"=== SEO concluído em {elapsed:.2f}s | {len(city_summaries)} cidades | "
        f"{grand_generated} páginas ({grand_thin} noindex/thin) | {grand_skipped} puladas | "
        f"{total_urls} URLs em {total_sitemaps} sitemaps ==="
    )


if __name__ == "__main__":
    generate_seo_pages()
