#!/usr/bin/env python3
"""
Sincronizador oficial dos dados de transporte coletivo de Belo Horizonte (SUMOB / BHTrans).
Indexa linhas, sublinhas (Direta, Semi-Expressa, Paradora, Madrugão, Via...), ponto de retorno
(sentido Centro -> Estação em linhas radiais de PC único), horários, itinerários e trajetos em SQLite.
"""

import csv
import io
import json
import math
import os
import re
import sqlite3
import sys
import time
import urllib.request
import zipfile
from collections import defaultdict
from datetime import datetime, timezone

GTFS_URL = os.environ.get(
    "SUMOB_GTFS_URL",
    "https://s3.amazonaws.com/mobilibus-uploads/gtfs/GTFSBHTRANS.zip",
)
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
ZIP_PATH = os.path.join(DATA_DIR, "GTFSBHTRANS.zip")
DB_PATH = os.path.join(DATA_DIR, "meubusao.db")
TMP_DB_PATH = os.path.join(DATA_DIR, "meubusao.db.tmp")


def parse_hms_to_minutes(hms: str):
    if not hms:
        return None
    parts = hms.strip().split(":")
    if len(parts) < 2:
        return None
    try:
        h = int(parts[0])
        m = int(parts[1])
        return h * 60 + m
    except ValueError:
        return None


def format_minutes_hhmm(total_minutes: int) -> str:
    h = (total_minutes // 60) % 24
    m = total_minutes % 60
    return f"{h:02d}:{m:02d}"


def clean_street_name(stop_name: str) -> str:
    """Extrai o nome do logradouro (rua/avenida/estação) de um nome de parada da BHTrans."""
    if not stop_name:
        return ""
    name = stop_name.strip()
    if re.match(r"^(Esta[çc][ãa]o|Terminal|Ponto\s+Final|PC\s*\d)", name, re.IGNORECASE):
        return name
    cleaned = re.sub(r"[,\s]+(n[º°o\.]*\s*)?\d+[A-Za-z]?(\s*[-/]\s*\d+[A-Za-z]?)?$", "", name).strip()
    cleaned = re.sub(r"[,\s]+(s/n|sn|km\s*\d+.*)$", "", cleaned, flags=re.IGNORECASE).strip()
    cleaned = re.sub(r"\s*,\s*$", "", cleaned).strip()
    return cleaned or name


def classify_service_mode(route_long_name: str, headsign: str, subline: str, has_multiple_subs: bool = False):
    """
    Identifica de forma explícita a modalidade operacional da sublinha:
    - direta: 'Direta', 'Direta Manhã', 'Direta Tarde', 'Retorno Expresso', etc.
    - semi_expressa: 'Semi-Expressa'
    - madrugao: 'Madrugão'
    - paradora: sublinha principal quando a linha possui variantes diretas/semi-expressas (ou linha paradora)
    - variante: 'Via ...', 'Não Atendimento ...', etc.
    """
    hs = (headsign or "").strip()
    hs_up = hs.upper()
    rn_up = (route_long_name or "").upper()

    # Extrair detalhe entre parênteses no headsign, ex: "Estação Pampulha (Direta Manha)" -> "Direta Manha"
    paren_match = re.search(r"\(([^)]+)\)", hs)
    detail = paren_match.group(1).strip() if paren_match else ""

    if "MADRUG" in hs_up or "MADRUG" in rn_up:
        return "madrugao", "Madrugão", detail or "Madrugão"

    if "SEMI-EXPRESS" in hs_up or "SEMI EXPRESS" in hs_up:
        return "semi_expressa", "Semi-Expressa", detail or "Semi-Expressa"

    if "DIRETA" in hs_up or "DIRETO" in hs_up or "EXPRESS" in hs_up:
        label = detail if detail else "Direta"
        # Normaliza acentuação comum da base SUMOB
        label = re.sub(r"\bManha\b", "Manhã", label, flags=re.IGNORECASE)
        label = re.sub(r"\bEstacao\b", "Estação", label, flags=re.IGNORECASE)
        label = re.sub(r"\bParana\b", "Paraná", label, flags=re.IGNORECASE)
        return "direta", label, label

    if "DIRETA" in rn_up or "DIRETO" in rn_up:
        return "direta", "Direta", detail or "Direta"

    if detail:
        label = re.sub(r"\bEstacao\b", "Estação", detail, flags=re.IGNORECASE)
        label = re.sub(r"\bNao\b", "Não", label, flags=re.IGNORECASE)
        return "variante", label, label

    return "paradora", "Paradora" if has_multiple_subs else "Principal", ""


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    return 2 * r * math.asin(math.sqrt(max(0.0, min(1.0, a))))


def detect_round_trip(stops_list):
    """
    Detecta se um sentido/sublinha faz Ida e Volta saindo e retornando ao mesmo PC (linha radial/circular).
    Retorna (is_round_trip, return_seq, return_stop_name, return_offset_min).
    """
    if len(stops_list) < 6:
        return 0, 0, "", 0
    first = stops_list[0]
    last = stops_list[-1]
    # Se origem e destino ficam a menos de 900m entre si, é viagem de Ida + Retorno ao mesmo PC
    loop_dist = haversine_km(first["lat"], first["lon"], last["lat"], last["lon"])
    if loop_dist > 0.9:
        return 0, 0, "", 0

    # Encontra a parada geograficamente mais distante do ponto de partida (ponto de retorno no Centro/Bairro)
    best_idx = 0
    best_dist = -1.0
    for i, st in enumerate(stops_list):
        if i == 0 or i == len(stops_list) - 1:
            continue
        d = haversine_km(first["lat"], first["lon"], st["lat"], st["lon"])
        if d > best_dist:
            best_dist = d
            best_idx = i

    if best_dist < 0.8 or best_idx == 0:
        return 0, 0, "", 0

    ret = stops_list[best_idx]
    return 1, ret["seq"], ret["stop_name"], ret["time_offset_min"]


def simplify_polyline(points, tolerance=0.00012):
    """Algoritmo Douglas-Peucker para otimizar polilinhas mantendo fidelidade nas ruas."""
    if len(points) <= 2:
        return points

    def sq_seg_dist(p, a, b):
        x, y = a[0], a[1]
        dx = b[0] - x
        dy = b[1] - y
        if dx != 0 or dy != 0:
            t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy)
            if t > 1:
                x, y = b[0], b[1]
            elif t > 0:
                x += dx * t
                y += dy * t
        dx = p[0] - x
        dy = p[1] - y
        return dx * dx + dy * dy

    sq_tol = tolerance * tolerance
    stack = [(0, len(points) - 1)]
    keep = [False] * len(points)
    keep[0] = True
    keep[-1] = True

    while stack:
        first, last = stack.pop()
        max_sq_dist = 0.0
        index = first
        for i in range(first + 1, last):
            d = sq_seg_dist(points[i], points[first], points[last])
            if d > max_sq_dist:
                index = i
                max_sq_dist = d
        if max_sq_dist > sq_tol:
            keep[index] = True
            stack.append((first, index))
            stack.append((index, last))

    return [[round(p[0], 5), round(p[1], 5)] for p, k in zip(points, keep) if k]


def download_gtfs(force: bool = False):
    os.makedirs(DATA_DIR, exist_ok=True)
    if not force and os.path.exists(ZIP_PATH) and os.path.getsize(ZIP_PATH) > 1_000_000:
        print(f"[sync] Usando arquivo existente: {ZIP_PATH}")
        return
    print(f"[sync] Baixando feed oficial SUMOB/BHTrans de {GTFS_URL}...")
    req = urllib.request.Request(
        GTFS_URL,
        headers={"User-Agent": "MeuBusao/1.3 (+https://prefeitura.pbh.gov.br/sumob)"},
    )
    tmp_zip = ZIP_PATH + ".download"
    with urllib.request.urlopen(req, timeout=60) as resp, open(tmp_zip, "wb") as out:
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            out.write(chunk)
    os.replace(tmp_zip, ZIP_PATH)
    print(f"[sync] Download concluído ({os.path.getsize(ZIP_PATH) / (1024*1024):.1f} MB).")


def build_database():
    t0 = time.time()
    print("[sync] Iniciando indexação v1.3 do GTFS oficial SUMOB/BHTrans (sublinhas Direta/Paradora + retorno)...")

    if os.path.exists(TMP_DB_PATH):
        os.remove(TMP_DB_PATH)

    conn = sqlite3.connect(TMP_DB_PATH)
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute("PRAGMA temp_store=MEMORY")

    conn.executescript(
        """
        CREATE TABLE meta (
            key TEXT PRIMARY KEY,
            value TEXT
        );

        CREATE TABLE routes (
            route_id TEXT PRIMARY KEY,
            short_name TEXT NOT NULL,
            long_name TEXT NOT NULL,
            agency_id TEXT,
            agency_name TEXT,
            is_suplementar INTEGER DEFAULT 0,
            fare REAL,
            color TEXT,
            text_color TEXT,
            search_text TEXT
        );
        CREATE INDEX idx_routes_short ON routes(short_name);

        CREATE TABLE directions (
            direction_key TEXT PRIMARY KEY,
            route_id TEXT NOT NULL,
            direction_id TEXT,
            direction_name TEXT NOT NULL,
            headsign TEXT,
            subline TEXT,
            service_mode TEXT DEFAULT 'paradora',
            mode_label TEXT DEFAULT 'Principal',
            is_round_trip INTEGER DEFAULT 0,
            return_seq INTEGER DEFAULT 0,
            return_stop_name TEXT DEFAULT '',
            return_offset_min INTEGER DEFAULT 0,
            shape_id TEXT,
            trip_count INTEGER DEFAULT 0,
            avg_duration_min INTEGER DEFAULT 0,
            stops_count INTEGER DEFAULT 0,
            streets_json TEXT
        );
        CREATE INDEX idx_directions_route ON directions(route_id);

        CREATE TABLE departures (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            route_id TEXT NOT NULL,
            direction_key TEXT NOT NULL,
            day_type TEXT NOT NULL,
            departure_time TEXT NOT NULL,
            minutes_from_midnight INTEGER NOT NULL,
            duration_min INTEGER,
            subline TEXT,
            headsign TEXT
        );
        CREATE INDEX idx_departures_route_day ON departures(route_id, day_type, minutes_from_midnight);

        CREATE TABLE itinerary_stops (
            direction_key TEXT NOT NULL,
            seq INTEGER NOT NULL,
            stop_id TEXT,
            stop_name TEXT NOT NULL,
            street_name TEXT NOT NULL,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            time_offset_min INTEGER DEFAULT 0,
            PRIMARY KEY (direction_key, seq)
        );

        CREATE TABLE shapes (
            shape_id TEXT PRIMARY KEY,
            coords_json TEXT NOT NULL,
            bounds_json TEXT NOT NULL
        );
        """
    )

    with zipfile.ZipFile(ZIP_PATH, "r") as z:
        feed_info = {}
        if "feed_info.txt" in z.namelist():
            with z.open("feed_info.txt") as f:
                for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                    feed_info = row
                    break

        agencies = {}
        with z.open("agency.txt") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                agencies[row["agency_id"]] = row["agency_name"].strip()

        service_day_type = {}
        with z.open("calendar.txt") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                sid = row["service_id"].strip()
                if row.get("monday") == "1":
                    service_day_type[sid] = "util"
                elif row.get("saturday") == "1":
                    service_day_type[sid] = "sabado"
                elif row.get("sunday") == "1":
                    service_day_type[sid] = "domingo"

        fare_prices = {}
        if "fare_attributes.txt" in z.namelist():
            with z.open("fare_attributes.txt") as f:
                for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                    try:
                        fare_prices[row["fare_id"].strip()] = float(row["price"])
                    except (ValueError, KeyError):
                        pass

        route_fares = {}
        if "fare_rules.txt" in z.namelist():
            with z.open("fare_rules.txt") as f:
                for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                    rid = row.get("route_id", "").strip()
                    fid = row.get("fare_id", "").strip()
                    if rid and fid in fare_prices:
                        route_fares[rid] = fare_prices[fid]

        routes_map = {}  # route_id -> (short_name, long_name)
        route_rows = []
        with z.open("routes.txt") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                rid = row["route_id"].strip()
                short_name = row["route_short_name"].strip()
                long_name = row["route_long_name"].strip()
                agency_id = row.get("agency_id", "").strip()
                agency_name = agencies.get(agency_id, "SUMOB / BHTrans")
                is_sup = 1 if ("Suplementar" in agency_name or agency_id == "39102") else 0
                fare = route_fares.get(rid)
                color = (row.get("route_color") or "012841").strip().lstrip("#").upper()
                text_color = (row.get("route_text_color") or "FFFFFF").strip().lstrip("#").upper()
                search_text = f"{short_name} {long_name}".lower()
                routes_map[rid] = (short_name, long_name)
                route_rows.append(
                    (rid, short_name, long_name, agency_id, agency_name, is_sup, fare, color, text_color, search_text)
                )
        conn.executemany("INSERT INTO routes VALUES (?,?,?,?,?,?,?,?,?,?)", route_rows)
        print(f"[sync] {len(route_rows)} linhas carregadas.")

        stops_map = {}
        with z.open("stops.txt") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                try:
                    stops_map[row["stop_id"].strip()] = (
                        row["stop_name"].strip(),
                        float(row["stop_lat"]),
                        float(row["stop_lon"]),
                    )
                except (ValueError, KeyError):
                    pass
        print(f"[sync] {len(stops_map)} pontos de parada carregados.")

        # Primeiro passe em trips.txt para descobrir quais rotas têm múltiplas modalidades distintas
        raw_trips = []
        route_modes_found = defaultdict(set)
        with z.open("trips.txt") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, "utf-8-sig")):
                sid = row["service_id"].strip()
                day_type = service_day_type.get(sid)
                if not day_type:
                    continue
                rid = row["route_id"].strip()
                if rid not in routes_map:
                    continue
                headsign = row.get("trip_headsign", "").strip()
                # Ignora variantes exclusivas de Carnaval se aparecerem em serviços regulares
                if "CARNAVAL" in headsign.upper():
                    continue
                subline = row.get("trip_short_name", "").strip() or "01"
                dir_id = row.get("direction_id", "0").strip() or "0"
                dir_name = row.get("trip_direction_name", "").strip() or headsign or f"PC{int(dir_id)+1 if dir_id.isdigit() else dir_id}"
                shape_id = row.get("shape_id", "").strip()
                tid = row["trip_id"].strip()

                _, long_name = routes_map[rid]
                mode, mode_label, _ = classify_service_mode(long_name, headsign, subline, False)
                route_modes_found[rid].add((dir_id, mode, mode_label))
                raw_trips.append((tid, rid, day_type, dir_id, dir_name, headsign, subline, shape_id))

        # Agrupar por (route_id, direction_id, direction_name, mode, mode_label)
        # Assim: Linha 51 separa explicitamente Paradora (01), Direta Manhã (03), Direta Tarde (05) e Madrugão (02),
        # sem criar duplicatas desnecessárias para sublinhas com mesma operação.
        trip_info = {}
        dir_meta = {}
        rep_trip_for_dir = {}
        rep_trip_score = {}

        # Saber se uma rota tem variantes diretas/semi-expressas para rotular a sublinha 01 explicitamente como "Paradora"
        route_has_express_variant = {}
        for rid, mset in route_modes_found.items():
            modes = {m[1] for m in mset}
            route_has_express_variant[rid] = bool(modes & {"direta", "semi_expressa"})

        for tid, rid, day_type, dir_id, dir_name, headsign, subline, shape_id in raw_trips:
            _, long_name = routes_map[rid]
            has_exp = route_has_express_variant.get(rid, False)
            mode, mode_label, detail = classify_service_mode(long_name, headsign, subline, has_exp)

            # Chave única que preserva PC1/PC2 E separa Direta / Semi-Expressa / Paradora / Madrugão / Variantes relevantes
            variant_slug = f"{mode}:{mode_label}"
            direction_key = f"{rid}|{dir_id}|{dir_name}|{variant_slug}"

            trip_info[tid] = (rid, direction_key, day_type, subline, headsign, shape_id)

            if direction_key not in dir_meta:
                dir_meta[direction_key] = {
                    "route_id": rid,
                    "direction_id": dir_id,
                    "direction_name": dir_name,
                    "headsign": headsign,
                    "subline": subline,
                    "service_mode": mode,
                    "mode_label": mode_label,
                    "shape_id": shape_id,
                    "trip_count": 0,
                    "shape_counts": defaultdict(int),
                    "durations": [],
                }
            dir_meta[direction_key]["trip_count"] += 1
            if shape_id:
                dir_meta[direction_key]["shape_counts"][shape_id] += 1

            score = (10 if day_type == "util" else 2) + (5 if subline in ("01", "1") else 0) + (2 if shape_id else 0)
            if direction_key not in rep_trip_score or score > rep_trip_score[direction_key]:
                rep_trip_score[direction_key] = score
                rep_trip_for_dir[direction_key] = tid

        rep_trip_ids = set(rep_trip_for_dir.values())
        print(f"[sync] {len(trip_info)} viagens regulares em {len(dir_meta)} sentidos/modalidades.")

        # Streaming pass único em stop_times.txt
        trip_first = {}
        trip_last = {}
        rep_stops = defaultdict(list)

        print("[sync] Processando stop_times.txt em streaming...")
        with z.open("stop_times.txt") as f:
            reader = csv.reader(io.TextIOWrapper(f, "utf-8-sig"))
            header = next(reader)
            idx_tid = header.index("trip_id")
            idx_arr = header.index("arrival_time")
            idx_dep = header.index("departure_time")
            idx_sid = header.index("stop_id")
            idx_seq = header.index("stop_sequence")

            count = 0
            for row in reader:
                count += 1
                tid = row[idx_tid]
                if tid not in trip_info:
                    continue
                seq = int(row[idx_seq])
                dep_str = row[idx_dep] or row[idx_arr]
                dep_min = parse_hms_to_minutes(dep_str)
                if dep_min is None:
                    continue

                if tid not in trip_first or seq < trip_first[tid][0]:
                    trip_first[tid] = (seq, dep_min)
                if tid not in trip_last or seq > trip_last[tid][0]:
                    trip_last[tid] = (seq, dep_min)

                if tid in rep_trip_ids:
                    rep_stops[tid].append((seq, row[idx_sid], dep_min))

        print(f"[sync] {count:,} registros de stop_times lidos em {time.time()-t0:.1f}s.")

        seen_dep = set()
        dep_rows = []
        for tid, info in trip_info.items():
            if tid not in trip_first:
                continue
            rid, dkey, day_type, subline, headsign, _ = info
            first_min = trip_first[tid][1]
            last_min = trip_last[tid][1] if tid in trip_last else first_min
            duration = max(0, last_min - first_min)
            if 5 <= duration <= 240:
                dir_meta[dkey]["durations"].append(duration)

            hhmm = format_minutes_hhmm(first_min)
            dedup_key = (dkey, day_type, first_min, subline)
            if dedup_key in seen_dep:
                continue
            seen_dep.add(dedup_key)
            dep_rows.append((rid, dkey, day_type, hhmm, first_min, duration, subline, headsign))

        conn.executemany(
            "INSERT INTO departures (route_id, direction_key, day_type, departure_time, minutes_from_midnight, duration_min, subline, headsign) VALUES (?,?,?,?,?,?,?,?)",
            dep_rows,
        )
        print(f"[sync] {len(dep_rows):,} horários de partida indexados.")

        used_shapes = set()
        dir_rows = []
        stop_rows = []
        round_trip_count = 0

        for dkey, meta in dir_meta.items():
            best_shape = meta["shape_id"]
            if meta["shape_counts"]:
                best_shape = max(meta["shape_counts"].items(), key=lambda x: x[1])[0]
            if best_shape:
                used_shapes.add(best_shape)

            durations = meta["durations"]
            avg_dur = int(round(sum(durations) / len(durations))) if durations else 0

            rep_tid = rep_trip_for_dir.get(dkey)
            raw_stops = sorted(rep_stops.get(rep_tid, []), key=lambda x: x[0])
            base_min = raw_stops[0][2] if raw_stops else 0

            streets_seq = []
            seen_last_street = None
            built_stops = []
            seq_idx = 0
            for _, stop_id, dep_min in raw_stops:
                sdata = stops_map.get(stop_id)
                if not sdata:
                    continue
                sname, lat, lon = sdata
                street = clean_street_name(sname)
                offset = max(0, dep_min - base_min)
                seq_idx += 1
                stop_rows.append((dkey, seq_idx, stop_id, sname, street, lat, lon, offset))
                built_stops.append(
                    {"seq": seq_idx, "stop_name": sname, "lat": lat, "lon": lon, "time_offset_min": offset}
                )
                if street and street.lower() != (seen_last_street or "").lower():
                    streets_seq.append(street)
                    seen_last_street = street

            is_rt, ret_seq, ret_name, ret_offset = detect_round_trip(built_stops)
            if is_rt:
                round_trip_count += 1

            dir_rows.append(
                (
                    dkey,
                    meta["route_id"],
                    meta["direction_id"],
                    meta["direction_name"],
                    meta["headsign"],
                    meta["subline"],
                    meta["service_mode"],
                    meta["mode_label"],
                    is_rt,
                    ret_seq,
                    ret_name,
                    ret_offset,
                    best_shape,
                    meta["trip_count"],
                    avg_dur,
                    seq_idx,
                    json.dumps(streets_seq, ensure_ascii=False),
                )
            )

        conn.executemany(
            "INSERT INTO directions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            dir_rows,
        )
        conn.executemany(
            "INSERT INTO itinerary_stops VALUES (?,?,?,?,?,?,?,?)",
            stop_rows,
        )
        print(f"[sync] {len(stop_rows):,} pontos de itinerário indexados ({round_trip_count} sentidos com Ida+Retorno detectado).")

        shape_points = defaultdict(list)
        with z.open("shapes.txt") as f:
            reader = csv.reader(io.TextIOWrapper(f, "utf-8-sig"))
            header = next(reader)
            i_sid = header.index("shape_id")
            i_lat = header.index("shape_pt_lat")
            i_lon = header.index("shape_pt_lon")
            i_seq = header.index("shape_pt_sequence")

            for row in reader:
                sid = row[i_sid]
                if sid not in used_shapes:
                    continue
                shape_points[sid].append((int(row[i_seq]), float(row[i_lat]), float(row[i_lon])))

        shape_rows = []
        for sid, pts in shape_points.items():
            pts.sort(key=lambda x: x[0])
            coords = [(p[1], p[2]) for p in pts]
            simplified = simplify_polyline(coords, tolerance=0.00010)
            lats = [p[0] for p in simplified]
            lons = [p[1] for p in simplified]
            bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]
            shape_rows.append((sid, json.dumps(simplified), json.dumps(bounds)))

        conn.executemany("INSERT INTO shapes VALUES (?,?,?)", shape_rows)
        print(f"[sync] {len(shape_rows)} trajetos georreferenciados otimizados.")

        now_iso = datetime.now(timezone.utc).isoformat()
        meta_items = [
            ("feed_version", feed_info.get("feed_version", "")),
            ("feed_publisher", "SUMOB / BHTrans (Prefeitura de Belo Horizonte)"),
            ("feed_source_url", "https://portalsumob.pbh.gov.br/quadrodehorario"),
            ("gtfs_url", GTFS_URL),
            ("synced_at", now_iso),
            ("routes_count", str(len(route_rows))),
            ("departures_count", str(len(dep_rows))),
        ]
        conn.executemany("INSERT OR REPLACE INTO meta VALUES (?,?)", meta_items)

    conn.commit()
    conn.close()
    os.replace(TMP_DB_PATH, DB_PATH)
    size_mb = os.path.getsize(DB_PATH) / (1024 * 1024)
    print(f"[sync] Concluído com sucesso em {time.time()-t0:.1f}s! Banco: {DB_PATH} ({size_mb:.1f} MB)")


def main():
    force = "--force" in sys.argv
    download_gtfs(force=force)
    build_database()


if __name__ == "__main__":
    main()
