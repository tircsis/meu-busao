#!/usr/bin/env python3
"""
Coletor e exportador isolado das capitais brasileiras — Meu Busão (Onda 1)
Gera dist/data/cities/<city_id>/ no mesmo contrato JSON de export_static.py:
  - status.json
  - lines.json
  - lines/<SAFE_CODE>.json
  - stops_index.json
  - explore_<city_id>.json
  - news_<city_id>.json

Capitais suportadas (Onda 1 — fontes oficiais públicas verificadas):
  - poa  (GTFS oficial EPTC / Dados Abertos Porto Alegre)
  - cwb  (Espelho diário oficial URBS / C3SL UFPR — JSON.XZ)
  - rj   (GTFS oficial SMTR / Data.Rio — com expansão de frequencies.txt)

Zero dependências externas (apenas biblioteca padrão Python).
Falhas em uma capital nunca interrompem as demais nem BH/MG.
"""

import argparse
import datetime
import json
import lzma
import math
import os
import re
import sys
import time
import urllib.request
from collections import defaultdict

from server import build_google_maps_urls, natural_route_sort_key
from sync_cities_mg import (
    BASE_DIR,
    CACHE_DIR,
    DIST_CITIES_DIR,
    UA,
    build_gtfs_city,
    cap_shape,
    commit_city_dir,
    export_city_explore,
    export_city_news,
    prepare_city_dir,
    safe_filename,
    write_json,
)
from sync_gtfs import (
    classify_service_mode,
    clean_street_name,
    detect_round_trip,
    format_minutes_hhmm,
    parse_hms_to_minutes,
)

POA_CKAN_URL = "https://dadosabertos.poa.br/api/3/action/package_show?id=gtfs"
POA_GTFS_FALLBACK_URL = (
    "https://dadosabertos.poa.br/dataset/1fe9c2c1-9fbe-48ea-841b-61e30597ecd6/"
    "resource/b3bce61f-78ee-49eb-be57-6236d82bd5e0/download/arquivo-gtfs.zip"
)
RJ_GTFS_URL = "https://dados.mobilidade.rio/gtfs/schedule"
CWB_MIRROR_URL = "https://dadosabertos.c3sl.ufpr.br/curitibaurbs/"
GEOREDUS_GTFS_URL = (
    "https://georedus-prod-public-sa-east-1.s3.sa-east-1.amazonaws.com/"
    "data_download/cem/gtfs/GTFS.zip"
)

GEOREDUS_CAPITALS = {
    "sp": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "sao paulo/",
        "agency_name": "SPTrans",
        "portal_url": "https://www.sptrans.com.br/",
        "fare": 5.30,
        "default_color": "1D4ED8",
        "city_label": "São Paulo",
        "clean_cittati": False,
        "bus_only": True,
        "shape_tolerance": 0.00032,
        "shape_max_pts": 120,
    },
    "ssa": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "salvador",
        "agency_name": "SEMOB / Integra",
        "portal_url": "https://mobilidade.salvador.ba.gov.br/",
        "fare": 5.90,
        "default_color": "0369A1",
        "city_label": "Salvador",
        "clean_cittati": True,
        "bus_only": True,
        "shape_tolerance": 0.00030,
        "shape_max_pts": 130,
    },
    "for": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "fortaleza",
        "agency_name": "ETUFOR / Prefeitura de Fortaleza",
        "portal_url": "https://www.fortaleza.ce.gov.br/institucional/a-secretaria-329",
        "fare": 5.40,
        "default_color": "0F766E",
        "city_label": "Fortaleza",
        "clean_cittati": True,
        "bus_only": True,
        "shape_tolerance": 0.00025,
        "shape_max_pts": 150,
    },
    "mcz": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "maceio",
        "agency_name": "DMTT / Prefeitura de Maceió",
        "portal_url": "https://maceio.al.gov.br/secretarias-e-orgaos/dmtt",
        "fare": 4.00,
        "default_color": "0284C7",
        "city_label": "Maceió",
        "clean_cittati": True,
        "bus_only": True,
        "shape_tolerance": 0.00022,
        "shape_max_pts": 160,
    },
    "slz": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "sao luis",
        "agency_name": "SMTT / Prefeitura de São Luís",
        "portal_url": "https://www.saoluis.ma.gov.br/smtt",
        "fare": 4.20,
        "default_color": "B45309",
        "city_label": "São Luís",
        "clean_cittati": True,
        "bus_only": True,
        "shape_tolerance": 0.00022,
        "shape_max_pts": 160,
    },
    "campinas": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "campinas",
        "agency_name": "EMDEC / Prefeitura de Campinas",
        "portal_url": "https://www.emdec.com.br/",
        "fare": 6.00,
        "default_color": "15803D",
        "city_label": "Campinas",
        "clean_cittati": True,
        "bus_only": True,
        "shape_tolerance": 0.00025,
        "shape_max_pts": 150,
    },
    "niteroi": {
        "nested_zip_url": GEOREDUS_GTFS_URL,
        "nested_member_match": "niteroi",
        "agency_name": "SMU / NitTrans",
        "portal_url": "https://nittrans.niteroi.rj.gov.br/",
        "fare": 4.45,
        "default_color": "0E7490",
        "city_label": "Niterói",
        "clean_cittati": True,
        "bus_only": True,
        "shape_tolerance": 0.00025,
        "shape_max_pts": 150,
    },
}

URBS_COLOR_MAP = {
    "VERMELHA": "DC2626",
    "EXPRESSO": "DC2626",
    "PRATA": "475569",
    "LIGEIRINHO": "475569",
    "VERDE": "15803D",
    "INTERBAIRROS": "15803D",
    "LARANJA": "EA580C",
    "FEEDER": "EA580C",
    "ALIMENTADOR": "EA580C",
    "AMARELA": "CA8A04",
    "CONVENCIONAL": "CA8A04",
    "AZUL": "1D4ED8",
    "TRONCAL": "1D4ED8",
}


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def _parse_br_float(val) -> float | None:
    if val is None:
        return None
    s = str(val).strip().replace(",", ".")
    if not s:
        return None
    try:
        v = float(s)
        return v if math.isfinite(v) else None
    except ValueError:
        return None


def discover_poa_gtfs_url() -> str:
    try:
        req = urllib.request.Request(POA_CKAN_URL, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        resources = (data.get("result") or {}).get("resources") or []
        best_url = ""
        best_mod = ""
        for res in resources:
            fmt = str(res.get("format") or "").upper()
            u = str(res.get("url") or "").strip()
            mod = str(res.get("last_modified") or res.get("created") or "")
            if u and ("ZIP" in fmt or u.lower().endswith(".zip")):
                if mod >= best_mod:
                    best_mod = mod
                    best_url = u
        if best_url:
            return best_url
    except Exception as exc:
        print(f"  [poa] Aviso CKAN ({exc}); usando URL direta de fallback.")
    return POA_GTFS_FALLBACK_URL


def build_porto_alegre(force: bool = False):
    url = discover_poa_gtfs_url()
    cfg = {
        "url": url,
        "agency_name": "EPTC",
        "portal_url": "https://prefeitura.poa.br/eptc",
        "fare": 5.0,
        "default_color": "0F4C81",
        "city_label": "Porto Alegre",
        "clean_cittati": False,
        "shape_tolerance": 0.00022,
        "shape_max_pts": 180,
    }
    build_gtfs_city("poa", cfg, force=force)


def build_rio(force: bool = False):
    cfg = {
        "url": RJ_GTFS_URL,
        "agency_name": "SMTR / Data.Rio",
        "portal_url": "https://transportes.prefeitura.rio/",
        "fare": 4.7,
        "default_color": "0369A1",
        "city_label": "Rio de Janeiro",
        "clean_cittati": False,
        "shape_tolerance": 0.00028,
        "shape_max_pts": 150,
    }
    build_gtfs_city("rj", cfg, force=force)


def _download_cwb_xz(cache_dir: str, latest: str, kind: str, force: bool = False) -> list:
    os.makedirs(cache_dir, exist_ok=True)
    fname = f"{latest}_{kind}.json.xz"
    fpath = os.path.join(cache_dir, fname)
    if force or not os.path.exists(fpath) or os.path.getsize(fpath) < 100:
        url = f"{CWB_MIRROR_URL}{fname}"
        tmp = fpath + ".part"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as resp, open(tmp, "wb") as out:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                out.write(chunk)
        os.replace(tmp, fpath)
    with open(fpath, "rb") as f:
        raw = lzma.decompress(f.read())
    return json.loads(raw.decode("utf-8", errors="replace"))


def _pick_latest_cwb_date(cache_dir: str) -> str:
    try:
        req = urllib.request.Request(CWB_MIRROR_URL, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=20) as resp:
            html_txt = resp.read().decode("utf-8", errors="replace")
        dates = sorted(set(re.findall(r"(\d{4}_\d{2}_\d{2})_linhas\.json\.xz", html_txt)))
        if dates:
            return dates[-1]
    except Exception as exc:
        print(f"  [cwb] Aviso ao listar espelho C3SL ({exc}); buscando cache local.")
    if os.path.isdir(cache_dir):
        local = sorted(set(re.findall(r"(\d{4}_\d{2}_\d{2})_linhas\.json\.xz", " ".join(os.listdir(cache_dir)))))
        if local:
            return local[-1]
    raise RuntimeError("Não foi possível determinar a data mais recente do espelho URBS/C3SL.")


def _resolve_urbs_color(nome_cor: str, categoria: str) -> str:
    for key in (str(nome_cor or "").strip().upper(), str(categoria or "").strip().upper()):
        for label, hex_col in URBS_COLOR_MAP.items():
            if label in key:
                return hex_col
    return "0F4C81"


def _dist_sq(p1, p2) -> float:
    dy = p1[0] - p2[0]
    dx = p1[1] - p2[1]
    return dy * dy + dx * dx


def build_curitiba(force: bool = False):
    t0 = time.time()
    city_id = "cwb"
    agency_name = "URBS"
    portal_url = "https://www.urbs.curitiba.pr.gov.br/"
    cwb_cache = os.path.join(CACHE_DIR, "cwb")
    os.makedirs(cwb_cache, exist_ok=True)

    print("[cwb] Consultando espelho diário oficial URBS / UFPR C3SL...")
    latest = _pick_latest_cwb_date(cwb_cache)
    feed_version = latest.replace("_", "")

    linhas_raw = _download_cwb_xz(cwb_cache, latest, "linhas", force=force)
    tabela_raw = _download_cwb_xz(cwb_cache, latest, "tabelaLinha", force=force)
    pontos_raw = _download_cwb_xz(cwb_cache, latest, "pontosLinha", force=force)
    shapes_raw = _download_cwb_xz(cwb_cache, latest, "shapeLinha", force=force)

    # Indexa linhas
    linhas_meta = {}
    for row in linhas_raw:
        cod = str(row.get("COD") or "").strip().upper()
        if not cod:
            continue
        nome = re.sub(r"\s+", " ", str(row.get("NOME") or cod).strip())
        cat = str(row.get("CATEGORIA_SERVICO") or "").strip()
        cor = _resolve_urbs_color(row.get("NOME_COR") or "", cat)
        linhas_meta[cod] = {
            "cod": cod,
            "name": nome,
            "category": cat,
            "color": cor,
        }

    # Indexa paradas por (COD, ITINERARY_ID, SENTIDO)
    pts_by_cod = defaultdict(lambda: defaultdict(list))
    for row in pontos_raw:
        cod = str(row.get("COD") or "").strip().upper()
        if not cod:
            continue
        lat = _parse_br_float(row.get("LAT"))
        lon = _parse_br_float(row.get("LON"))
        if lat is None or lon is None or abs(lat) < 1 or abs(lon) < 1:
            continue
        itin_id = str(row.get("ITINERARY_ID") or "0").strip()
        sentido = re.sub(r"\s+", " ", str(row.get("SENTIDO") or "").strip()) or "Itinerário"
        try:
            seq = int(float(row.get("SEQ") or 0))
        except ValueError:
            seq = 0
        num = str(row.get("NUM") or "").strip()
        nome = re.sub(r"\s+", " ", str(row.get("NOME") or "").strip())
        # Remove listas extensas de outras linhas no nome do terminal URBS (ex.: "Terminal X - 200 - ... - 203 - ...")
        if " - " in nome and nome.lower().startswith(("terminal ", "estação ", "estacao ")):
            nome = nome.split(" - ")[0].strip()
        pts_by_cod[cod][(itin_id, sentido)].append((seq, num, nome, lat, lon))

    # Indexa horários por (COD, NUM) -> day_type -> set(hhmm)
    day_map = {"1": "util", "2": "sabado", "3": "domingo"}
    tab_by_cod_num = defaultdict(lambda: defaultdict(lambda: {"util": set(), "sabado": set(), "domingo": set()}))
    for row in tabela_raw:
        cod = str(row.get("COD") or "").strip().upper()
        num = str(row.get("NUM") or "").strip()
        dia = day_map.get(str(row.get("DIA") or "").strip())
        hora = str(row.get("HORA") or "").strip()
        if not cod or not num or not dia or not re.match(r"^\d{2}:\d{2}$", hora):
            continue
        tab_by_cod_num[cod][num][dia].add(hora)

    # Indexa shapes por COD -> SHP -> [[lat, lon], ...]
    shapes_by_cod = defaultdict(lambda: defaultdict(list))
    for row in shapes_raw:
        cod = str(row.get("COD") or "").strip().upper()
        shp = str(row.get("SHP") or "").strip()
        if not cod or not shp:
            continue
        lat = _parse_br_float(row.get("LAT"))
        lon = _parse_br_float(row.get("LON"))
        if lat is None or lon is None or abs(lat) < 1 or abs(lon) < 1:
            continue
        shapes_by_cod[cod][shp].append([lat, lon])

    tmp_dir = prepare_city_dir(city_id)
    lines_list = []
    total_bytes = 0
    total_departures = 0
    dirs_index_list = []
    stops_by_id = {}

    sorted_cods = sorted(linhas_meta.keys(), key=natural_route_sort_key)
    for cod in sorted_cods:
        meta = linhas_meta[cod]
        dir_groups = pts_by_cod.get(cod)
        if not dir_groups:
            continue

        # Seleciona até 6 sentidos mais completos
        sorted_groups = sorted(dir_groups.items(), key=lambda kv: (-len(kv[1]), kv[0][0]))[:6]
        has_multi = len(sorted_groups) > 2
        directions = []
        schedules = {}
        itineraries = {}

        cod_shapes = shapes_by_cod.get(cod, {})
        cod_tab = tab_by_cod_num.get(cod, {})

        used_nums = set()
        for dir_id, ((itin_id, sentido), raw_stops) in enumerate(sorted_groups):
            raw_stops.sort(key=lambda x: x[0])
            if len(raw_stops) < 2:
                continue

            # Calcula distância Haversine acumulada para estimar time_offset_min (~18 km/h = 300 m/min)
            stops_out = []
            streets = []
            cum_m = 0.0
            prev_pt = None
            for idx_s, (_, num, st_name, lat, lon) in enumerate(raw_stops, start=1):
                if prev_pt is not None:
                    cum_m += _haversine_m(prev_pt[0], prev_pt[1], lat, lon)
                prev_pt = (lat, lon)
                offset = 0 if idx_s == 1 else max(1, int(round(cum_m / 300.0)))
                street = clean_street_name(st_name)
                if street and (not streets or streets[-1].lower() != street.lower()):
                    streets.append(street)
                stops_out.append({
                    "seq": idx_s,
                    "stop_name": st_name,
                    "street_name": street,
                    "lat": round(lat, 5),
                    "lon": round(lon, 5),
                    "time_offset_min": offset,
                    "_num": num,
                })

            raw_dur = stops_out[-1]["time_offset_min"] if stops_out else 35
            avg_dur = max(15, min(120, int(raw_dur)))
            if raw_dur > 0 and raw_dur != avg_dur:
                scale = avg_dur / raw_dur
                for st in stops_out:
                    st["time_offset_min"] = int(round(st["time_offset_min"] * scale))

            # Casa horários na tabelaLinha pelo ponto inicial (fallback: 3 primeiros pontos, depois maior ponto não usado)
            matched_sched = {"util": set(), "sabado": set(), "domingo": set()}
            candidate_nums = [s["_num"] for s in stops_out[:3] if s.get("_num")]
            matched_num = ""
            for cn in candidate_nums:
                if cn in cod_tab:
                    matched_sched = cod_tab[cn]
                    matched_num = cn
                    break
            if not any(matched_sched.values()) and cod_tab:
                # Fallback para linhas circulares/expressas onde o ponto inicial na tabela difere do SEQ=1
                remaining = [(n, sc) for n, sc in cod_tab.items() if n not in used_nums] or list(cod_tab.items())
                remaining.sort(key=lambda kv: -(len(kv[1]["util"]) + len(kv[1]["sabado"]) + len(kv[1]["domingo"])))
                matched_num, matched_sched = remaining[0]
            if matched_num:
                used_nums.add(matched_num)

            # Remove chave interna _num antes de exportar
            stop_nums = [st.pop("_num", "") for st in stops_out]

            # Associa melhor shape (menor distância início+fim)
            best_shape = []
            if cod_shapes:
                p_start = (stops_out[0]["lat"], stops_out[0]["lon"])
                p_end = (stops_out[-1]["lat"], stops_out[-1]["lon"])
                best_score = float("inf")
                best_raw = None
                for sh_pts in cod_shapes.values():
                    if len(sh_pts) < 2:
                        continue
                    score = _dist_sq(sh_pts[0], p_start) + _dist_sq(sh_pts[-1], p_end)
                    if score < best_score:
                        best_score = score
                        best_raw = sh_pts
                if best_raw:
                    best_shape = cap_shape(best_raw, tolerance=0.00022, max_pts=160)

            bounds = None
            ref_pts = best_shape if best_shape else [[s["lat"], s["lon"]] for s in stops_out]
            if ref_pts:
                lats = [p[0] for p in ref_pts]
                lons = [p[1] for p in ref_pts]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]

            is_rt, ret_seq, ret_name, ret_off = detect_round_trip(stops_out)
            s_mode, mode_label, _ = classify_service_mode(meta["name"], sentido, meta["category"], has_multi)
            dk = f"{cod}_d{dir_id}_{itin_id}"
            gmaps = build_google_maps_urls(stops_out, best_shape)

            sched_dir = {}
            dir_dep_total = 0
            for dt in ("util", "sabado", "domingo"):
                items = []
                for hhmm in sorted(matched_sched.get(dt, set())):
                    m_val = parse_hms_to_minutes(hhmm + ":00")
                    if m_val is None:
                        continue
                    items.append({
                        "time": hhmm,
                        "minutes": m_val % 1440,
                        "duration": avg_dur,
                        "subline": "",
                    })
                sched_dir[dt] = items
                dir_dep_total += len(items)
            total_departures += dir_dep_total
            schedules[dk] = sched_dir

            directions.append({
                "direction_key": dk,
                "direction_id": dir_id,
                "direction_name": sentido,
                "headsign": sentido,
                "subline": "",
                "service_mode": s_mode,
                "mode_label": mode_label,
                "is_round_trip": is_rt,
                "return_seq": ret_seq,
                "return_stop_name": ret_name,
                "return_offset_min": ret_off,
                "avg_duration_min": avg_dur,
                "stops_count": len(stops_out),
            })

            itineraries[dk] = {
                "route_short_name": cod,
                "route_long_name": meta["name"],
                "direction": {
                    "direction_key": dk,
                    "direction_name": sentido,
                    "headsign": sentido,
                    "service_mode": s_mode,
                    "mode_label": mode_label,
                    "is_round_trip": is_rt,
                    "return_seq": ret_seq,
                    "return_stop_name": ret_name,
                    "return_offset_min": ret_off,
                    "avg_duration_min": avg_dur,
                    "stops_count": len(stops_out),
                },
                "streets": streets,
                "stops": stops_out,
                "shape": best_shape,
                "bounds": bounds,
                "google_maps": gmaps,
            }

            didx = len(dirs_index_list)
            dirs_index_list.append([
                cod,
                meta["name"],
                dk,
                sentido,
                mode_label or "Principal",
                s_mode or "paradora",
                int(is_rt or 0),
                int(ret_seq or 0),
                int(ret_off or 0),
                meta["color"],
                0,
            ])
            for st_out, num in zip(stops_out, stop_nums):
                sid = num or f"{st_out['lat']:.5f},{st_out['lon']:.5f}"
                entry = stops_by_id.get(sid)
                if entry is None:
                    entry = [st_out["lat"], st_out["lon"], st_out["stop_name"], []]
                    stops_by_id[sid] = entry
                entry[3].append([didx, st_out["seq"], st_out["time_offset_min"]])

        if not directions:
            continue

        line_payload = {
            "route": {
                "short_name": cod,
                "long_name": meta["name"],
                "agency_name": agency_name,
                "is_suplementar": 0,
                "fare": 6.0,
                "color": meta["color"],
                "sumob_url": portal_url,
            },
            "directions": directions,
            "schedules": schedules,
            "itineraries": itineraries,
        }
        total_bytes += write_json(os.path.join(tmp_dir, "lines", f"{safe_filename(cod)}.json"), line_payload)
        lines_list.append({
            "short_name": cod,
            "long_name": meta["name"],
            "is_suplementar": 0,
            "fare": 6.0,
            "color": meta["color"],
        })

    if not lines_list:
        raise RuntimeError("Nenhuma linha válida extraída para Curitiba (cwb).")

    write_json(os.path.join(tmp_dir, "lines.json"), {"count": len(lines_list), "lines": lines_list})
    stops_bytes = write_json(
        os.path.join(tmp_dir, "stops_index.json"),
        {"d": dirs_index_list, "s": list(stops_by_id.values())},
    )
    write_json(
        os.path.join(tmp_dir, "status.json"),
        {
            "ready": True,
            "static_mode": True,
            "city_id": city_id,
            "syncing": False,
            "meta": {
                "feed_version": feed_version,
                "routes_count": len(lines_list),
                "departures_count": total_departures,
                "stops_count": len(stops_by_id),
                "agency_name": agency_name,
            },
        },
    )
    export_city_explore(city_id, tmp_dir)
    export_city_news(city_id, tmp_dir)
    commit_city_dir(city_id, tmp_dir)
    print(
        f"[cwb] OK em {time.time() - t0:.1f}s: {len(lines_list)} linhas "
        f"({total_bytes / (1024 * 1024):.2f} MB) | {len(stops_by_id)} paradas "
        f"(stops_index {stops_bytes / 1024:.0f} KB) | {total_departures} horários | v{feed_version}"
    )


def main():
    all_cities = ["poa", "cwb", "rj"] + list(GEOREDUS_CAPITALS.keys())
    parser = argparse.ArgumentParser(description="Sincroniza e exporta capitais e grandes polos brasileiros — Meu Busão.")
    parser.add_argument("--city", help=f"Executar apenas uma cidade ({', '.join(all_cities)}).")
    parser.add_argument("--force", action="store_true", help="Ignorar cache local.")
    args = parser.parse_args()

    targets = [args.city.strip().lower()] if args.city else all_cities
    os.makedirs(DIST_CITIES_DIR, exist_ok=True)

    failed = []
    for cid in targets:
        try:
            if cid == "poa":
                build_porto_alegre(force=args.force)
            elif cid == "cwb":
                build_curitiba(force=args.force)
            elif cid == "rj":
                build_rio(force=args.force)
            elif cid in GEOREDUS_CAPITALS:
                build_gtfs_city(cid, GEOREDUS_CAPITALS[cid], force=args.force)
            else:
                print(f"[aviso] Capital/cidade desconhecida: {cid}")
        except Exception as exc:
            failed.append(cid)
            print(f"[erro] Falha ao sincronizar '{cid}': {exc}", file=sys.stderr)

    if failed:
        print(f"[resumo] Cidades com erro (demais preservadas): {', '.join(failed)}", file=sys.stderr)
        sys.exit(1 if args.city else 0)


if __name__ == "__main__":
    main()
