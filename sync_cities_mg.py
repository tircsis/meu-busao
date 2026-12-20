#!/usr/bin/env python3
"""
Coletor e exportador isolado das cidades mineiras — Meu Busão v2.1
Gera dist/data/cities/<city_id>/ no mesmo contrato JSON de export_static.py:
  - status.json
  - lines.json
  - lines/<SAFE_CODE>.json
  - stops_index.json (quando houver coordenadas de paradas)
  - news_<city_id>.json

Cidades suportadas (fontes oficiais públicas verificadas):
  - contagem     (GTFS Cittati / TransCon)
  - juizdefora   (GTFS Cittati / SMU / Via JF)
  - betim        (API pública Bus2You / ECOS Prefeitura de Betim)
  - montesclaros (Portal oficial Consórcio MocBus / MCTrans)

Zero dependências externas (apenas biblioteca padrão Python).
Falhas em uma cidade nunca interrompem as demais nem o build de BH.
"""

import argparse
import concurrent.futures
import csv
import datetime
import html
import io
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request
import zipfile
from collections import defaultdict

from fetch_official_news import fetch_official_news
from server import build_google_maps_urls, natural_route_sort_key
from sync_gtfs import (
    classify_service_mode,
    clean_street_name,
    detect_round_trip,
    format_minutes_hhmm,
    parse_hms_to_minutes,
    simplify_polyline,
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CACHE_DIR = os.path.join(BASE_DIR, "data", "cities_cache")
DIST_CITIES_DIR = os.path.join(BASE_DIR, "dist", "data", "cities")

UA = "Mozilla/5.0 (compatible; MeuBusao/2.1; +https://meubusao.app/)"

GTFS_CITIES = {
    "contagem": {
        "url": "https://servicos.cittati.com.br/GTFS_PLATAFORMA/TRANSCON/GTFS_TRANSCON.zip",
        "agency_name": "TransCon",
        "portal_url": "https://www.transcon.contagem.mg.gov.br/portal/servicos/1025/transporte-coletivo/",
        "fare": 6.75,
        "default_color": "0F4C81",
        "city_label": "Contagem",
    },
    "juizdefora": {
        "url": "https://servicos.cittati.com.br/GTFS_PLATAFORMA/JUIZDEFORA/GTFS_JUIZDEFORA.zip",
        "agency_name": "SMU / Via JF",
        "portal_url": "https://www.pjf.mg.gov.br/onibus/itinerario/",
        "fare": 0.0,
        "default_color": "155E75",
        "city_label": "Juiz de Fora",
    },
    "rmbh": {
        "url": "https://servicos.cittati.com.br/GTFS_PLATAFORMA/SINTRAM/GTFS_SINTRAM.zip",
        "agency_name": "SEINFRA / DER-MG (RMBH)",
        "portal_url": "https://www.der.mg.gov.br/servicos/informacoes-sobre-horarios-e-tarifas-de-onibus-da-regiao-metropolitana-de-belo-horizonte",
        "fare": 0.0,
        "default_color": "B91C1C",
        "city_label": "Região Metropolitana de BH",
        "is_metropolitano": 1,
        "shape_tolerance": 0.00025,
        "shape_max_pts": 180,
    },
}

RMBH_INTEGRATION_RE = re.compile(
    r"TERMINAL|VILARINHO|S[AÃ]O GABRIEL|ELDORADO|BARREIRO|DIAMANTE|JUSTIN[OÓ]POLIS|"
    r"MORRO ALTO|S[AÃ]O BENEDITO|BERNARDO MONTEIRO|IBIRIT[EÉ]|SARZEDO|ESTA[CÇ][AÃ]O|"
    r"METR[OÔ]|MOVE|INTEGRA|BELO HORIZONTE|\bBH\b|B\.?\s*HTE|CIDADE ADMINISTRATIVA|"
    r"AEROPORTO|CONFINS|RODOVI[AÁ]RIA|SAVASSI|HOSPITAL|PRA[CÇ]A|CENTRO",
    re.IGNORECASE,
)

CITTATI_MUNICIPALITY_RE = (
    r"(?:Contagem|Juiz\s+de\s+Fora|Betim|Belo\s+Horizonte|Ribeir[aã]o\s+das\s+Neves|"
    r"Santa\s+Luzia|Vespasiano|Lagoa\s+Santa|Sabar[aá]|Nova\s+Lima|Ibirit[eé]|Sarzedo|"
    r"Esmeraldas|Pedro\s+Leopoldo|Matozinhos|Caet[eé]|Brumadinho|Igarap[eé]|"
    r"S[aã]o\s+Joaquim\s+de\s+Bicas|Mateus\s+Leme|Juatuba|Confins|S[aã]o\s+Jos[eé]\s+da\s+Lapa|"
    r"Raposos|Rio\s+Acima|M[aá]rio\s+Campos|Florestal|Jaboticatubas|Taquara[cç]u\s+de\s+Minas|"
    r"Nova\s+Uni[aã]o|Baldim|Capim\s+Branco|MG|Minas\s+Gerais)"
)


def safe_filename(short_name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(short_name).strip().upper())


def clean_cittati_stop_name(raw_name: str, city_label: str = "") -> str:
    """Remove sufixos redundantes de cidade/estado/CEP/país nos nomes de parada do Cittati."""
    name = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not name:
        return ""
    # Remove padrões do tipo "Contagem - Minas Gerais 32052 Brasil", "Juiz de Fora - MG 36030-142 Brasil"
    name = re.sub(
        rf"\s*[-,]?\s*{CITTATI_MUNICIPALITY_RE}"
        r"(?:\s*[-,]\s*(?:Minas\s+Gerais|MG))?(?:\s+\d{5}-?\d{0,3})?(?:\s+Brasil)?\s*$",
        "",
        name,
        flags=re.IGNORECASE,
    )
    if city_label:
        name = re.sub(
            rf"\s+{re.escape(city_label)}\s*$",
            "",
            name,
            flags=re.IGNORECASE,
        )
    name = re.sub(r"\s+Brasil\s*$", "", name, flags=re.IGNORECASE)
    name = re.sub(r"\s*[-,]\s*$", "", name).strip()
    return name or raw_name.strip()


def decode_polyline(encoded: str):
    """Decodifica Google Encoded Polyline (precisão 5) em [[lat, lon], ...]."""
    points = []
    if not encoded:
        return points
    index = 0
    length = len(encoded)
    lat = 0
    lng = 0
    while index < length:
        shift = 0
        result = 0
        while index < length:
            b = ord(encoded[index]) - 63
            index += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlat = ~(result >> 1) if (result & 1) else (result >> 1)
        lat += dlat

        shift = 0
        result = 0
        while index < length:
            b = ord(encoded[index]) - 63
            index += 1
            result |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20:
                break
        dlng = ~(result >> 1) if (result & 1) else (result >> 1)
        lng += dlng
        points.append([round(lat / 1e5, 5), round(lng / 1e5, 5)])
    return points


def cap_shape(points, tolerance=0.00018, max_pts=240):
    if not points:
        return []
    pts = simplify_polyline(points, tolerance=tolerance)
    if len(pts) > max_pts:
        step = max(1, len(pts) // max_pts)
        sampled = pts[::step]
        if sampled[-1] != pts[-1]:
            sampled.append(pts[-1])
        pts = sampled
    return [[round(float(p[0]), 5), round(float(p[1]), 5)] for p in pts]


def write_json(path: str, payload, compact: bool = True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = json.dumps(
        payload,
        ensure_ascii=False,
        separators=(",", ":") if compact else None,
        indent=None if compact else 2,
    ).encode("utf-8")
    with open(path, "wb") as f:
        f.write(raw)
    return len(raw)


def prepare_city_dir(city_id: str) -> str:
    out_dir = os.path.join(DIST_CITIES_DIR, city_id)
    tmp_dir = out_dir + ".tmp"
    if os.path.exists(tmp_dir):
        shutil.rmtree(tmp_dir)
    os.makedirs(os.path.join(tmp_dir, "lines"), exist_ok=True)
    return tmp_dir


def commit_city_dir(city_id: str, tmp_dir: str):
    out_dir = os.path.join(DIST_CITIES_DIR, city_id)
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)
    os.rename(tmp_dir, out_dir)


def export_city_explore(city_id: str, out_dir: str):
    from explore_cities_mg import build_city_explore_payload
    payload = build_city_explore_payload(city_id, city_dir=out_dir)
    return write_json(os.path.join(out_dir, f"explore_{city_id}.json"), payload)


def export_city_news(city_id: str, out_dir: str):
    news = fetch_official_news(city_id)
    return write_json(os.path.join(out_dir, f"news_{city_id}.json"), news)


def download_with_cache(city_id: str, url: str, force: bool = False, max_age_sec: int = 43200) -> str:
    os.makedirs(CACHE_DIR, exist_ok=True)
    zip_path = os.path.join(CACHE_DIR, f"{city_id}.zip")
    if not force and os.path.exists(zip_path):
        age = time.time() - os.path.getmtime(zip_path)
        if age < max_age_sec and os.path.getsize(zip_path) > 10000:
            return zip_path

    tmp_zip = zip_path + ".part"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as resp, open(tmp_zip, "wb") as out:
            shutil.copyfileobj(resp, out)
        if not zipfile.is_zipfile(tmp_zip):
            raise RuntimeError("Arquivo baixado não é um ZIP válido.")
        os.replace(tmp_zip, zip_path)
        return zip_path
    except Exception as exc:
        if os.path.exists(tmp_zip):
            os.remove(tmp_zip)
        if os.path.exists(zip_path) and zipfile.is_zipfile(zip_path):
            print(f"  [aviso] Download falhou para {city_id} ({exc}); usando cache local.")
            return zip_path
        raise


def build_gtfs_city(city_id: str, cfg: dict, force: bool = False):
    t0 = time.time()
    print(f"[{city_id}] Baixando/lendo GTFS oficial...")
    zip_path = download_with_cache(city_id, cfg["url"], force=force)
    tmp_dir = prepare_city_dir(city_id)
    city_label = cfg.get("city_label", "")
    agency_name = cfg["agency_name"]
    default_color = cfg.get("default_color", "0F4C81")
    default_fare = float(cfg.get("fare", 0.0) or 0.0)
    is_metro = bool(cfg.get("is_metropolitano"))
    shape_tolerance = float(cfg.get("shape_tolerance", 0.00018))
    shape_max_pts = int(cfg.get("shape_max_pts", 240))

    with zipfile.ZipFile(zip_path, "r") as z:
        names = set(z.namelist())

        # agency.txt (operadoras / consórcios)
        agencies_map = {}
        if "agency.txt" in names:
            with z.open("agency.txt") as f:
                rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                for row in rdr:
                    aid = (row.get("agency_id") or "").strip()
                    aname = re.sub(r"\s+", " ", (row.get("agency_name") or "").strip())
                    if aid and aname:
                        agencies_map[aid] = aname

        # feed_info.txt
        feed_version = datetime.date.today().strftime("%Y%m%d")
        if "feed_info.txt" in names:
            with z.open("feed_info.txt") as f:
                rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                for row in rdr:
                    fv = (row.get("feed_start_date") or row.get("feed_version") or "").strip()
                    if fv and re.match(r"^\d{8}", fv):
                        feed_version = fv[:8]
                    break

        # fare_attributes.txt (fallback para default_fare)
        fare_val = default_fare
        if fare_val <= 0 and "fare_attributes.txt" in names:
            with z.open("fare_attributes.txt") as f:
                rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                for row in rdr:
                    try:
                        p = float((row.get("price") or "0").replace(",", "."))
                        if p > 0:
                            fare_val = p
                            break
                    except ValueError:
                        pass

        # calendar.txt -> service_id -> set(day_types)
        service_days = defaultdict(set)
        if "calendar.txt" in names:
            with z.open("calendar.txt") as f:
                rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                for row in rdr:
                    sid = (row.get("service_id") or "").strip()
                    if not sid:
                        continue
                    if any((row.get(d) or "").strip() == "1" for d in ("monday", "tuesday", "wednesday", "thursday", "friday")):
                        service_days[sid].add("util")
                    if (row.get("saturday") or "").strip() == "1":
                        service_days[sid].add("sabado")
                    if (row.get("sunday") or "").strip() == "1":
                        service_days[sid].add("domingo")

        # routes.txt
        routes = {}
        with z.open("routes.txt") as f:
            rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            for row in rdr:
                rid = (row.get("route_id") or "").strip()
                short = (row.get("route_short_name") or "").strip()
                if not rid or not short:
                    continue
                long_name = re.sub(r"\s+", " ", (row.get("route_long_name") or short).strip())
                color = (row.get("route_color") or "").strip().upper().lstrip("#")
                if not re.match(r"^[0-9A-F]{6}$", color):
                    color = default_color
                aid = (row.get("agency_id") or "").strip()
                op_name = agencies_map.get(aid, "")
                routes[rid] = {
                    "route_id": rid,
                    "short_name": short,
                    "long_name": long_name,
                    "color": color,
                    "agency_name": agency_name,
                    "operator_name": op_name,
                    "fare": fare_val,
                    "is_suplementar": 0,
                    "is_integration": 1 if (is_metro and RMBH_INTEGRATION_RE.search(long_name)) else 0,
                }

        # stops.txt
        stops_map = {}
        with z.open("stops.txt") as f:
            rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            for row in rdr:
                sid = (row.get("stop_id") or "").strip()
                if not sid:
                    continue
                try:
                    lat = float(row.get("stop_lat") or "")
                    lon = float(row.get("stop_lon") or "")
                except ValueError:
                    continue
                clean_nm = clean_cittati_stop_name(row.get("stop_name") or "", city_label)
                stops_map[sid] = (clean_nm, lat, lon)

        # trips.txt -> map trip_id to (route_id, dir_key, dir_id, headsign, shape_id, day_types)
        trips = {}
        dir_groups = defaultdict(list)  # route_id -> dict-like
        dir_meta = {}  # dir_key -> info
        route_dir_keys = defaultdict(set)

        with z.open("trips.txt") as f:
            rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            for row in rdr:
                rid = (row.get("route_id") or "").strip()
                tid = (row.get("trip_id") or "").strip()
                sid = (row.get("service_id") or "").strip()
                if rid not in routes or not tid:
                    continue
                dtypes = service_days.get(sid)
                if not dtypes:
                    # Inferência defensiva para feeds Cittati (sufixo _U_, _S_, _D_)
                    if "_S_" in sid:
                        dtypes = {"sabado"}
                    elif "_D_" in sid:
                        dtypes = {"domingo"}
                    else:
                        dtypes = {"util"}

                dir_id_raw = (row.get("direction_id") or "0").strip()
                try:
                    dir_id = int(dir_id_raw)
                except ValueError:
                    dir_id = 0
                shape_id = (row.get("shape_id") or "").strip()
                headsign = re.sub(r"\s+", " ", (row.get("trip_headsign") or routes[rid]["long_name"]).strip())
                hs_norm = re.sub(r"[^A-Z0-9]+", "", headsign.upper())[:18] or f"D{dir_id}"
                dkey = f"{rid}_d{dir_id}_{shape_id or hs_norm}"
                trips[tid] = (rid, dkey, tuple(sorted(dtypes)))
                route_dir_keys[rid].add(dkey)
                if dkey not in dir_meta:
                    dir_meta[dkey] = {
                        "route_id": rid,
                        "direction_key": dkey,
                        "direction_id": dir_id,
                        "headsign": headsign,
                        "shape_id": shape_id,
                        "trip_count": 0,
                    }
                dir_meta[dkey]["trip_count"] += 1

        # Pass 1 sobre stop_times.txt: primeiro/último horário e contagem de paradas por trip_id
        trip_stats = {}  # tid -> [min_seq, first_min, max_seq, last_min, count]
        with z.open("stop_times.txt") as f:
            rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            for row in rdr:
                tid = (row.get("trip_id") or "").strip()
                if tid not in trips:
                    continue
                try:
                    seq = int(row.get("stop_sequence") or "0")
                except ValueError:
                    continue
                dep_s = (row.get("departure_time") or row.get("arrival_time") or "").strip()
                mval = parse_hms_to_minutes(dep_s)
                if mval is None:
                    continue
                st = trip_stats.get(tid)
                if st is None:
                    trip_stats[tid] = [seq, mval, seq, mval, 1]
                else:
                    st[4] += 1
                    if seq < st[0]:
                        st[0] = seq
                        st[1] = mval
                    if seq > st[2]:
                        st[2] = seq
                        st[3] = mval

        # Escolhe 1 viagem representativa (mais paradas) por direction_key e agrupa partidas
        rep_trip_by_dir = {}  # dkey -> (tid, stop_count)
        departures_by_dir = defaultdict(lambda: {"util": {}, "sabado": {}, "domingo": {}})
        dir_durations = defaultdict(list)

        for tid, st in trip_stats.items():
            rid, dkey, dtypes = trips[tid]
            first_m = st[1]
            last_m = st[3]
            scount = st[4]
            dur = last_m - first_m
            if dur < 5 or dur > 240:
                dur = 40
            dir_durations[dkey].append(dur)

            cur_rep = rep_trip_by_dir.get(dkey)
            if cur_rep is None or scount > cur_rep[1]:
                rep_trip_by_dir[dkey] = (tid, scount)

            hhmm = format_minutes_hhmm(first_m)
            for dt in dtypes:
                bucket = departures_by_dir[dkey][dt]
                if hhmm not in bucket:
                    bucket[hhmm] = {
                        "time": hhmm,
                        "minutes": first_m % 1440,
                        "duration": dur,
                        "subline": "",
                    }

        rep_trip_ids = {tid: dkey for dkey, (tid, _) in rep_trip_by_dir.items()}
        rep_rows_by_dir = defaultdict(list)

        # Pass 2 sobre stop_times.txt: somente paradas das viagens representativas
        with z.open("stop_times.txt") as f:
            rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            for row in rdr:
                tid = (row.get("trip_id") or "").strip()
                dkey = rep_trip_ids.get(tid)
                if not dkey:
                    continue
                sid = (row.get("stop_id") or "").strip()
                if sid not in stops_map:
                    continue
                try:
                    seq = int(row.get("stop_sequence") or "0")
                except ValueError:
                    continue
                t_m = parse_hms_to_minutes((row.get("arrival_time") or row.get("departure_time") or "").strip())
                rep_rows_by_dir[dkey].append((seq, sid, t_m))

        # Carregar somente shapes usados pelas direções válidas
        needed_shapes = {dir_meta[dk]["shape_id"] for dk in rep_trip_by_dir if dir_meta[dk]["shape_id"]}
        raw_shapes = defaultdict(list)
        if "shapes.txt" in names and needed_shapes:
            with z.open("shapes.txt") as f:
                rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                for row in rdr:
                    shid = (row.get("shape_id") or "").strip()
                    if shid not in needed_shapes:
                        continue
                    try:
                        seq = int(row.get("shape_pt_sequence") or "0")
                        lat = float(row.get("shape_pt_lat") or "")
                        lon = float(row.get("shape_pt_lon") or "")
                    except ValueError:
                        continue
                    raw_shapes[shid].append((seq, lat, lon))

        shapes_simplified = {}
        for shid, pts in raw_shapes.items():
            pts.sort(key=lambda x: x[0])
            coords = [[p[1], p[2]] for p in pts]
            shapes_simplified[shid] = cap_shape(coords, tolerance=shape_tolerance, max_pts=shape_max_pts)

    # Ordenar rotas e exportar JSONs
    sorted_routes = sorted(routes.values(), key=lambda r: natural_route_sort_key(r["short_name"]))
    lines_list = []
    total_bytes = 0
    total_departures = 0
    dirs_index_list = []
    stops_by_id = {}

    for r in sorted_routes:
        rid = r["route_id"]
        short_name = r["short_name"]
        dkeys = [dk for dk in route_dir_keys[rid] if dk in rep_trip_by_dir]
        if not dkeys:
            continue

        # Mantém até 6 direções/sublinhas mais relevantes por linha para evitar redundância de variantes Cittati
        dkeys.sort(key=lambda dk: (dir_meta[dk]["direction_id"], -dir_meta[dk]["trip_count"]))
        selected_dkeys = []
        per_dir_count = defaultdict(int)
        for dk in dkeys:
            did = dir_meta[dk]["direction_id"]
            if per_dir_count[did] >= 3:
                continue
            per_dir_count[did] += 1
            selected_dkeys.append(dk)

        has_multi = len(selected_dkeys) > 2 or any(v > 1 for v in per_dir_count.values())
        directions = []
        schedules = {}
        itineraries = {}

        for dk in selected_dkeys:
            dm = dir_meta[dk]
            durs = dir_durations[dk]
            avg_dur = int(round(sum(durs) / len(durs))) if durs else 40
            s_mode, mode_label, _ = classify_service_mode(r["long_name"], dm["headsign"], "", has_multi)
            dir_name = "Ida" if dm["direction_id"] == 0 else "Volta"
            if dm["headsign"]:
                dir_name = dm["headsign"]

            raw_stops = sorted(rep_rows_by_dir[dk], key=lambda x: x[0])
            base_min = next((x[2] for x in raw_stops if x[2] is not None), 0)
            stops_out = []
            streets = []
            for idx_s, (_, sid, t_m) in enumerate(raw_stops, start=1):
                st_name, lat, lon = stops_map[sid]
                street = clean_street_name(st_name)
                if street and (not streets or streets[-1].lower() != street.lower()):
                    streets.append(street)
                offset = max(0, (t_m - base_min)) if t_m is not None else int(round((idx_s - 1) * avg_dur / max(1, len(raw_stops) - 1)))
                stops_out.append({
                    "seq": idx_s,
                    "stop_name": st_name,
                    "street_name": street,
                    "lat": round(lat, 5),
                    "lon": round(lon, 5),
                    "time_offset_min": int(offset),
                })

            is_rt, ret_seq, ret_name, ret_off = detect_round_trip(stops_out)
            if has_multi and mode_label == "Principal":
                mode_label = f"Sentido {dm['direction_id'] + 1}"

            shape = shapes_simplified.get(dm["shape_id"], [])
            bounds = None
            if shape:
                lats = [p[0] for p in shape]
                lons = [p[1] for p in shape]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]
            elif stops_out:
                lats = [s["lat"] for s in stops_out]
                lons = [s["lon"] for s in stops_out]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]

            gmaps = build_google_maps_urls(stops_out, shape)

            dir_obj = {
                "direction_key": dk,
                "direction_id": dm["direction_id"],
                "direction_name": dir_name,
                "headsign": dm["headsign"],
                "subline": "",
                "service_mode": s_mode,
                "mode_label": mode_label,
                "is_round_trip": is_rt,
                "return_seq": ret_seq,
                "return_stop_name": ret_name,
                "return_offset_min": ret_off,
                "avg_duration_min": avg_dur,
                "stops_count": len(stops_out),
            }
            directions.append(dir_obj)

            sched_dir = {}
            for dt in ("util", "sabado", "domingo"):
                items = list(departures_by_dir[dk][dt].values())
                items.sort(key=lambda x: x["minutes"])
                sched_dir[dt] = items
                total_departures += len(items)
            schedules[dk] = sched_dir

            itineraries[dk] = {
                "route_short_name": short_name,
                "route_long_name": r["long_name"],
                "direction": {
                    "direction_key": dk,
                    "direction_name": dir_name,
                    "headsign": dm["headsign"],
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
                "shape": shape,
                "bounds": bounds,
                "google_maps": gmaps,
            }

            # Popula índice espacial (stops_index.json)
            didx = len(dirs_index_list)
            dirs_index_list.append([
                short_name,
                r["long_name"],
                dk,
                dir_name,
                mode_label or "Principal",
                s_mode or "paradora",
                int(is_rt or 0),
                int(ret_seq or 0),
                int(ret_off or 0),
                r["color"],
                0,
            ])
            for idx_s, (_, sid, _) in enumerate(raw_stops, start=1):
                st_out = stops_out[idx_s - 1]
                entry = stops_by_id.get(sid)
                if entry is None:
                    entry = [st_out["lat"], st_out["lon"], st_out["stop_name"], []]
                    stops_by_id[sid] = entry
                entry[3].append([didx, st_out["seq"], st_out["time_offset_min"]])

        if not directions:
            continue

        route_meta = {
            "short_name": short_name,
            "long_name": r["long_name"],
            "agency_name": agency_name,
            "is_suplementar": 0,
            "fare": fare_val,
            "color": r["color"],
            "sumob_url": cfg["portal_url"],
        }
        line_summary = {
            "short_name": short_name,
            "long_name": r["long_name"],
            "is_suplementar": 0,
            "fare": fare_val,
            "color": r["color"],
        }
        if r.get("operator_name"):
            route_meta["operator_name"] = r["operator_name"]
        if is_metro:
            route_meta["source_city"] = city_id
            route_meta["is_metropolitano"] = 1
            route_meta["is_integration"] = r["is_integration"]
            line_summary["source_city"] = city_id
            line_summary["is_metropolitano"] = 1
            line_summary["is_integration"] = r["is_integration"]
            if r.get("operator_name"):
                line_summary["operator_name"] = r["operator_name"]

        line_payload = {
            "route": route_meta,
            "directions": directions,
            "schedules": schedules,
            "itineraries": itineraries,
        }
        total_bytes += write_json(os.path.join(tmp_dir, "lines", f"{safe_filename(short_name)}.json"), line_payload)
        lines_list.append(line_summary)

    if not lines_list:
        raise RuntimeError(f"Nenhuma linha válida extraída para {city_id}.")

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
        f"[{city_id}] OK em {time.time() - t0:.1f}s: {len(lines_list)} linhas "
        f"({total_bytes / (1024*1024):.2f} MB) | {len(stops_by_id)} paradas "
        f"(stops_index {stops_bytes / 1024:.0f} KB) | {total_departures} horários | v{feed_version}"
    )


def _fetch_text(url: str, data: bytes = None, headers: dict = None, timeout: int = 15) -> str:
    hdrs = {"User-Agent": UA}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def build_betim(force: bool = False):
    t0 = time.time()
    city_id = "betim"
    project_id = "58mjg"
    agency_name = "ECOS / Prefeitura de Betim"
    portal_url = "https://www.betim.mg.gov.br/horarios-do-transporte-publico"
    color = "0E7490"
    print(f"[{city_id}] Buscando lista oficial de linhas (Bus2You {project_id})...")

    page_html = _fetch_text(f"https://editor.mobilibus.com/web/bus2you/{project_id}", timeout=20)
    opts = re.findall(r'<option[^>]+value="([^"]+)"[^>]*>([^<]+)</option>', page_html)
    route_entries = []
    for rid, label in opts:
        rid = rid.strip()
        label = html.unescape(label).strip()
        if not rid or not label or "selecione" in label.lower():
            continue
        if " - " in label:
            short, long_n = label.split(" - ", 1)
        else:
            short, long_n = label, label
        route_entries.append((rid, short.strip(), long_n.strip()))

    if not route_entries:
        raise RuntimeError("Nenhuma linha encontrada na página oficial de Betim (Bus2You).")

    def fetch_one(entry):
        rid, short, long_n = entry
        info_raw = _fetch_text(
            "https://editor.mobilibus.com/web/get-route-info",
            data=rid.encode("utf-8"),
            headers={"Content-Type": "text/plain"},
            timeout=15,
        )
        tt_raw = _fetch_text(
            f"https://editor.mobilibus.com/web/timetable-by-service/{project_id}/{urllib.parse.quote(rid)}",
            timeout=15,
        )
        return rid, short, long_n, json.loads(info_raw), json.loads(tt_raw)

    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(fetch_one, e) for e in route_entries]
        for fut in concurrent.futures.as_completed(futs):
            try:
                results.append(fut.result())
            except Exception as exc:
                print(f"  [betim] falha em linha: {exc}")

    if not results:
        raise RuntimeError("Falha ao buscar detalhes de todas as linhas de Betim.")

    results.sort(key=lambda x: natural_route_sort_key(x[1]))
    tmp_dir = prepare_city_dir(city_id)
    lines_list = []
    total_bytes = 0
    total_departures = 0
    dirs_index_list = []
    stops_by_id = {}

    for rid, short_name, long_name, trips_arr, tt_obj in results:
        if not isinstance(trips_arr, list) or not trips_arr:
            continue
        trip_templates = (tt_obj or {}).get("tripTemplate") or {}
        services = (tt_obj or {}).get("services") or []

        # Mapear departures por tripId e por tripName
        deps_by_trip = defaultdict(lambda: {"util": {}, "sabado": {}, "domingo": {}})
        deps_by_name = defaultdict(lambda: {"util": {}, "sabado": {}, "domingo": {}})
        for sv in services:
            sv_name = (sv.get("serviceName") or "").lower()
            if "sab" in sv_name or "sáb" in sv_name:
                day_type = "sabado"
            elif "dom" in sv_name or "fer" in sv_name:
                day_type = "domingo"
            else:
                day_type = "util"
            for d_obj in (sv.get("directions") or []):
                tname_key = re.sub(r"\s+", " ", (d_obj.get("tripName") or "").strip()).lower()
                for dep in (d_obj.get("departures") or []):
                    tstr = str(dep.get("time") or "").strip()
                    if not re.match(r"^\d{2}:\d{2}$", tstr):
                        continue
                    tid = str(dep.get("tripId") or "")
                    mins = parse_hms_to_minutes(tstr)
                    if mins is None:
                        continue
                    item = {"time": tstr, "minutes": mins % 1440, "duration": 40, "subline": ""}
                    if tid and tstr not in deps_by_trip[tid][day_type]:
                        deps_by_trip[tid][day_type][tstr] = item
                    if tname_key and tstr not in deps_by_name[tname_key][day_type]:
                        deps_by_name[tname_key][day_type][tstr] = item

        # Mapear ruas de tripTemplate por tripId
        streets_by_trip = {}
        for tmpl in trip_templates.values():
            tid = str(tmpl.get("tripId") or "")
            if tid and tmpl.get("streets"):
                streets_by_trip[tid] = [str(s).strip() for s in tmpl["streets"] if str(s).strip()]

        directions = []
        schedules = {}
        itineraries = {}

        for idx_t, tr in enumerate(trips_arr):
            tid = str(tr.get("tripId") or idx_t)
            tname = re.sub(r"\s+", " ", (tr.get("tripName") or long_name).strip())
            dkey = f"betim_{rid}_{tid}"
            dir_id = int(tr.get("dir") or (0 if idx_t == 0 else 1))
            avg_dur = int(round(float(tr.get("totalTime") or 40)))
            if avg_dur < 5 or avg_dur > 240:
                avg_dur = 40

            stops_out = []
            streets = list(streets_by_trip.get(tid) or [])
            raw_stops = tr.get("stops") or []
            for seq_i, s in enumerate(raw_stops, start=1):
                try:
                    lat = float(s.get("lat"))
                    lon = float(s.get("lon"))
                except (TypeError, ValueError):
                    continue
                sname = str(s.get("stopName") or "").strip()
                street = clean_street_name(sname)
                if not streets_by_trip.get(tid) and street and (not streets or streets[-1].lower() != street.lower()):
                    streets.append(street)
                off = int(round(float(s.get("time") or 0)))
                stops_out.append({
                    "seq": seq_i,
                    "stop_name": sname,
                    "street_name": street,
                    "lat": round(lat, 5),
                    "lon": round(lon, 5),
                    "time_offset_min": max(0, off),
                })

            shape = cap_shape(decode_polyline(tr.get("shape") or ""))
            bounds = None
            if shape:
                lats = [p[0] for p in shape]
                lons = [p[1] for p in shape]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]
            elif stops_out:
                lats = [s["lat"] for s in stops_out]
                lons = [s["lon"] for s in stops_out]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]

            is_rt, ret_seq, ret_name, ret_off = detect_round_trip(stops_out)
            gmaps = build_google_maps_urls(stops_out, shape)
            mode_label = "Principal" if len(trips_arr) == 1 else f"Sentido {idx_t + 1}"

            dir_obj = {
                "direction_key": dkey,
                "direction_id": dir_id,
                "direction_name": tname,
                "headsign": tname,
                "subline": "",
                "service_mode": "paradora",
                "mode_label": mode_label,
                "is_round_trip": is_rt,
                "return_seq": ret_seq,
                "return_stop_name": ret_name,
                "return_offset_min": ret_off,
                "avg_duration_min": avg_dur,
                "stops_count": len(stops_out),
            }
            directions.append(dir_obj)

            bucket_src = deps_by_trip.get(tid) or deps_by_name.get(tname.lower()) or {"util": {}, "sabado": {}, "domingo": {}}
            sched_dir = {}
            for dt in ("util", "sabado", "domingo"):
                items = []
                for it in bucket_src[dt].values():
                    items.append({
                        "time": it["time"],
                        "minutes": it["minutes"],
                        "duration": avg_dur,
                        "subline": "",
                    })
                items.sort(key=lambda x: x["minutes"])
                sched_dir[dt] = items
                total_departures += len(items)
            schedules[dkey] = sched_dir

            itineraries[dkey] = {
                "route_short_name": short_name,
                "route_long_name": long_name,
                "direction": {
                    "direction_key": dkey,
                    "direction_name": tname,
                    "headsign": tname,
                    "service_mode": "paradora",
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
                "shape": shape,
                "bounds": bounds,
                "google_maps": gmaps,
            }

            didx = len(dirs_index_list)
            dirs_index_list.append([
                short_name,
                long_name,
                dkey,
                tname,
                mode_label,
                "paradora",
                int(is_rt or 0),
                int(ret_seq or 0),
                int(ret_off or 0),
                color,
                0,
            ])
            for s_idx, s in enumerate(raw_stops):
                if s_idx >= len(stops_out):
                    break
                sid = str(s.get("stopId") or f"{stops_out[s_idx]['lat']},{stops_out[s_idx]['lon']}")
                st_out = stops_out[s_idx]
                entry = stops_by_id.get(sid)
                if entry is None:
                    entry = [st_out["lat"], st_out["lon"], st_out["stop_name"], []]
                    stops_by_id[sid] = entry
                entry[3].append([didx, st_out["seq"], st_out["time_offset_min"]])

        if not directions:
            continue

        line_payload = {
            "route": {
                "short_name": short_name,
                "long_name": long_name,
                "agency_name": agency_name,
                "is_suplementar": 0,
                "fare": 5.95,
                "color": color,
                "sumob_url": portal_url,
            },
            "directions": directions,
            "schedules": schedules,
            "itineraries": itineraries,
        }
        total_bytes += write_json(os.path.join(tmp_dir, "lines", f"{safe_filename(short_name)}.json"), line_payload)
        lines_list.append({
            "short_name": short_name,
            "long_name": long_name,
            "is_suplementar": 0,
            "fare": 5.95,
            "color": color,
        })

    if not lines_list:
        raise RuntimeError("Nenhuma linha válida exportada para Betim.")

    feed_version = datetime.date.today().strftime("%Y%m%d")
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
        f"[{city_id}] OK em {time.time() - t0:.1f}s: {len(lines_list)} linhas "
        f"({total_bytes / (1024*1024):.2f} MB) | {len(stops_by_id)} paradas "
        f"(stops_index {stops_bytes / 1024:.0f} KB) | {total_departures} horários | v{feed_version}"
    )


def _clean_html_text(fragment: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", fragment or "")
    txt = html.unescape(txt)
    return re.sub(r"\s+", " ", txt).strip()


def _parse_mocbus_block(block_html: str):
    """Extrai lista de ruas e horários (util, sabado, domingo) de um bloco IDA ou VOLTA do MocBus."""
    streets = []
    # Extrai itens no formato "<b>1</b> : R. EXEMPLO<br>" ou "1 : R. EXEMPLO"
    text_lines = re.sub(r"<br\s*/?>", "\n", block_html, flags=re.IGNORECASE)
    text_lines = re.sub(r"</?(?:div|p|td|tr|li)[^>]*>", "\n", text_lines, flags=re.IGNORECASE)
    plain = html.unescape(re.sub(r"<[^>]+>", " ", text_lines))
    for ln in plain.splitlines():
        ln = re.sub(r"\s+", " ", ln).strip()
        m = re.match(r"^\d{1,3}\s*[:\-]\s*(.+)$", ln)
        if m:
            st = m.group(1).strip().rstrip(".,;")
            if st and len(st) >= 3 and not re.match(r"^\d{2}:\d{2}", st):
                streets.append(st)

    schedules = {"util": [], "sabado": [], "domingo": []}
    markers = [
        ("util", re.search(r"Hor[áa]rios\s+em\s+dias\s+[úu]teis", block_html, re.IGNORECASE)),
        ("sabado", re.search(r"Hor[áa]rios\s+aos\s+s[áa]bados", block_html, re.IGNORECASE)),
        ("domingo", re.search(r"Hor[áa]rios\s+aos\s+domingos", block_html, re.IGNORECASE)),
    ]
    present = [(k, m.start(), m.end()) for k, m in markers if m]
    present.sort(key=lambda x: x[1])
    for i, (dtype, _, start_end) in enumerate(present):
        seg_end = present[i + 1][1] if i + 1 < len(present) else len(block_html)
        seg_txt = _clean_html_text(block_html[start_end:seg_end])
        if "não opera" in seg_txt.lower() or "nao opera" in seg_txt.lower():
            continue
        seen = set()
        for hhmm in re.findall(r"\b([01]\d|2[0-3]):([0-5]\d)\b", seg_txt):
            tstr = f"{hhmm[0]}:{hhmm[1]}"
            if tstr in seen:
                continue
            seen.add(tstr)
            mins = parse_hms_to_minutes(tstr)
            if mins is not None:
                schedules[dtype].append({"time": tstr, "minutes": mins % 1440, "duration": 45, "subline": ""})
        schedules[dtype].sort(key=lambda x: x["minutes"])

    return streets, schedules


def build_montesclaros(force: bool = False):
    t0 = time.time()
    city_id = "montesclaros"
    agency_name = "MCTrans / MocBus"
    portal_url = "https://www.mocbus.com.br/index.php/consulta-por-linhas"
    color = "125C87"
    print(f"[{city_id}] Buscando lista oficial de linhas (MocBus)...")

    page_html = _fetch_text(portal_url, timeout=20)
    opts = re.findall(r'<option[^>]+value="([^"]+)"[^>]*>([^<]+)</option>', page_html)
    route_entries = []
    seen_codes = set()
    for code, label in opts:
        code = code.strip()
        label = html.unescape(label).strip()
        if not code or code in seen_codes or not re.match(r"^[A-Za-z0-9_-]{1,12}$", code):
            continue
        seen_codes.add(code)
        long_n = label.split("-", 1)[1].strip() if "-" in label else label
        route_entries.append((code, re.sub(r"\s+", " ", long_n)))

    if not route_entries:
        raise RuntimeError("Nenhuma linha encontrada no portal MocBus.")

    def fetch_one(entry):
        code, long_n = entry
        data = urllib.parse.urlencode({"linha": code}).encode("utf-8")
        body = _fetch_text(
            "https://www.mocbus.com.br/index.php/get-linha",
            data=data,
            headers={
                "X-Requested-With": "XMLHttpRequest",
                "Referer": portal_url,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            timeout=15,
        )
        return code, long_n, body

    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        futs = [ex.submit(fetch_one, e) for e in route_entries]
        for fut in concurrent.futures.as_completed(futs):
            try:
                results.append(fut.result())
            except Exception as exc:
                print(f"  [montesclaros] falha em linha: {exc}")

    results.sort(key=lambda x: natural_route_sort_key(x[0]))
    tmp_dir = prepare_city_dir(city_id)
    lines_list = []
    total_bytes = 0
    total_departures = 0

    for short_name, long_name, body_html in results:
        if "não autorizado" in body_html.lower():
            continue
        parts = re.split(r"(?=VIAGEM\s+DE\s+VOLTA)", body_html, maxsplit=1, flags=re.IGNORECASE)
        blocks = []
        if parts:
            blocks.append((0, "Ida", parts[0]))
        if len(parts) > 1:
            blocks.append((1, "Volta", parts[1]))

        directions = []
        schedules = {}
        itineraries = {}

        for did, label, bhtml in blocks:
            streets, sched = _parse_mocbus_block(bhtml)
            dep_count = sum(len(sched[k]) for k in ("util", "sabado", "domingo"))
            if dep_count == 0 and not streets:
                continue
            dkey = f"moc_{short_name}_{did}"
            total_departures += dep_count

            # Tenta extrair subtítulo "BAIRRO A para BAIRRO B:"
            m_sub = re.search(r"([A-ZÀ-Ú0-9 \.\-\/]{4,60}\s+para\s+(?:a|o)?\s*[A-ZÀ-Ú0-9 \.\-\/]{4,60})\s*:", _clean_html_text(bhtml), re.IGNORECASE)
            dir_name = m_sub.group(1).strip() if m_sub else f"{label} — {long_name}"

            directions.append({
                "direction_key": dkey,
                "direction_id": did,
                "direction_name": dir_name,
                "headsign": dir_name,
                "subline": "",
                "service_mode": "paradora",
                "mode_label": label,
                "is_round_trip": 0,
                "return_seq": 0,
                "return_stop_name": "",
                "return_offset_min": 0,
                "avg_duration_min": 45,
                "stops_count": 0,
            })
            schedules[dkey] = sched
            itineraries[dkey] = {
                "route_short_name": short_name,
                "route_long_name": long_name,
                "direction": {
                    "direction_key": dkey,
                    "direction_name": dir_name,
                    "headsign": dir_name,
                    "service_mode": "paradora",
                    "mode_label": label,
                    "is_round_trip": 0,
                    "return_seq": 0,
                    "return_stop_name": "",
                    "return_offset_min": 0,
                    "avg_duration_min": 45,
                    "stops_count": 0,
                },
                "streets": streets,
                "stops": [],
                "shape": [],
                "bounds": None,
                "google_maps": {},
            }

        if not directions:
            continue

        line_payload = {
            "route": {
                "short_name": short_name,
                "long_name": long_name,
                "agency_name": agency_name,
                "is_suplementar": 0,
                "fare": 0.0,
                "color": color,
                "sumob_url": portal_url,
            },
            "directions": directions,
            "schedules": schedules,
            "itineraries": itineraries,
        }
        total_bytes += write_json(os.path.join(tmp_dir, "lines", f"{safe_filename(short_name)}.json"), line_payload)
        lines_list.append({
            "short_name": short_name,
            "long_name": long_name,
            "is_suplementar": 0,
            "fare": 0.0,
            "color": color,
        })

    if not lines_list:
        raise RuntimeError("Nenhuma linha válida extraída para Montes Claros.")

    feed_version = datetime.date.today().strftime("%Y%m%d")
    write_json(os.path.join(tmp_dir, "lines.json"), {"count": len(lines_list), "lines": lines_list})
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
                "stops_count": 0,
                "agency_name": agency_name,
            },
        },
    )
    export_city_explore(city_id, tmp_dir)
    export_city_news(city_id, tmp_dir)
    commit_city_dir(city_id, tmp_dir)
    print(
        f"[{city_id}] OK em {time.time() - t0:.1f}s: {len(lines_list)} linhas "
        f"({total_bytes / 1024:.1f} KB) | {total_departures} horários | v{feed_version}"
    )


def main():
    parser = argparse.ArgumentParser(description="Sincroniza e exporta cidades mineiras (Meu Busão v2.1).")
    parser.add_argument("--city", help="Executar apenas uma cidade/região (contagem, juizdefora, betim, montesclaros, rmbh).")
    parser.add_argument("--force", action="store_true", help="Ignorar cache local de ZIPs GTFS.")
    args = parser.parse_args()

    all_cities = ["contagem", "juizdefora", "betim", "montesclaros", "rmbh"]
    targets = [args.city.strip().lower()] if args.city else all_cities
    os.makedirs(DIST_CITIES_DIR, exist_ok=True)

    failed = []
    for cid in targets:
        try:
            if cid in GTFS_CITIES:
                build_gtfs_city(cid, GTFS_CITIES[cid], force=args.force)
            elif cid == "betim":
                build_betim(force=args.force)
            elif cid == "montesclaros":
                build_montesclaros(force=args.force)
            else:
                print(f"[aviso] Cidade desconhecida: {cid}")
        except Exception as exc:
            failed.append(cid)
            print(f"[erro] Falha ao sincronizar '{cid}': {exc}", file=sys.stderr)

    if failed:
        print(f"[resumo] Cidades com erro (demais preservadas): {', '.join(failed)}", file=sys.stderr)
        sys.exit(1 if args.city else 0)


if __name__ == "__main__":
    main()
