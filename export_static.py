#!/usr/bin/env python3
"""
Exporta o banco SQLite do Meu Busão para um pacote 100% estático em ./dist/
Compatível com GitHub Pages, Netlify, Vercel, Cloudflare Pages e com o APK Android.
"""

import json
import os
import re
import shutil
import sqlite3
import urllib.parse

from server import build_google_maps_urls, natural_route_sort_key

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
DB_PATH = os.path.join(BASE_DIR, "data", "meubusao.db")
DIST_DIR = os.path.join(BASE_DIR, "dist")


def safe_filename(short_name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", short_name.strip().upper())


def export_static():
    if not os.path.exists(DB_PATH):
        raise SystemExit(f"Banco não encontrado em {DB_PATH}. Rode sync_gtfs.py primeiro.")

    if os.path.exists(DIST_DIR):
        shutil.rmtree(DIST_DIR)
    os.makedirs(os.path.join(DIST_DIR, "data", "lines"), exist_ok=True)

    # Copiar arquivos estáticos de public/
    for root, _, files in os.walk(PUBLIC_DIR):
        rel = os.path.relpath(root, PUBLIC_DIR)
        target_dir = DIST_DIR if rel == "." else os.path.join(DIST_DIR, rel)
        os.makedirs(target_dir, exist_ok=True)
        for fname in files:
            shutil.copy2(os.path.join(root, fname), os.path.join(target_dir, fname))

    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row

    meta = {row["key"]: row["value"] for row in conn.execute("SELECT key, value FROM meta")}

    routes = [
        dict(r)
        for r in conn.execute(
            """
            SELECT route_id, short_name, long_name, agency_name, is_suplementar, fare, color
            FROM routes
            """
        ).fetchall()
    ]
    routes.sort(key=lambda r: natural_route_sort_key(r["short_name"]))

    # status.json
    status_payload = {
        "ready": True,
        "static_mode": True,
        "syncing": False,
        "has_google_maps_key": False,
        "google_maps_api_key": "",
        "meta": meta,
    }
    with open(os.path.join(DIST_DIR, "data", "status.json"), "w", encoding="utf-8") as f:
        json.dump(status_payload, f, ensure_ascii=False, separators=(",", ":"))

    # lines.json (lista enxuta)
    lines_list = [
        {
            "short_name": r["short_name"],
            "long_name": r["long_name"],
            "is_suplementar": r["is_suplementar"],
            "fare": r["fare"],
            "color": (r["color"] or "012841").upper(),
        }
        for r in routes
    ]
    with open(os.path.join(DIST_DIR, "data", "lines.json"), "w", encoding="utf-8") as f:
        json.dump({"count": len(lines_list), "lines": lines_list}, f, ensure_ascii=False, separators=(",", ":"))

    # Pré-carregar shapes em memória
    shapes_map = {}
    for row in conn.execute("SELECT shape_id, coords_json, bounds_json FROM shapes"):
        shapes_map[row["shape_id"]] = (
            json.loads(row["coords_json"]),
            json.loads(row["bounds_json"]),
        )

    # Exportar cada linha completa (horários + itinerários + shapes + Google Maps URLs)
    total_bytes = 0
    for r in routes:
        rid = r["route_id"]
        short_name = r["short_name"]

        dir_rows = conn.execute(
            """
            SELECT direction_key, direction_id, direction_name, headsign, subline,
                   service_mode, mode_label, is_round_trip, return_seq, return_stop_name, return_offset_min,
                   shape_id, trip_count, avg_duration_min, stops_count, streets_json
            FROM directions
            WHERE route_id = ?
            ORDER BY direction_id ASC,
                     CASE service_mode WHEN 'paradora' THEN 0 WHEN 'direta' THEN 1 WHEN 'semi_expressa' THEN 2 WHEN 'variante' THEN 3 ELSE 4 END ASC,
                     trip_count DESC
            """,
            (rid,),
        ).fetchall()

        directions = []
        schedules = {}
        itineraries = {}

        for d in dir_rows:
            dkey = d["direction_key"]
            streets = json.loads(d["streets_json"] or "[]")
            directions.append(
                {
                    "direction_key": dkey,
                    "direction_id": d["direction_id"],
                    "direction_name": d["direction_name"],
                    "headsign": d["headsign"],
                    "subline": d["subline"],
                    "service_mode": d["service_mode"],
                    "mode_label": d["mode_label"],
                    "is_round_trip": d["is_round_trip"],
                    "return_seq": d["return_seq"],
                    "return_stop_name": d["return_stop_name"],
                    "return_offset_min": d["return_offset_min"],
                    "avg_duration_min": d["avg_duration_min"],
                    "stops_count": d["stops_count"],
                }
            )
            schedules[dkey] = {"util": [], "sabado": [], "domingo": []}

            stops = [
                {
                    "seq": s["seq"],
                    "stop_name": s["stop_name"],
                    "street_name": s["street_name"],
                    "lat": round(s["lat"], 5),
                    "lon": round(s["lon"], 5),
                    "time_offset_min": s["time_offset_min"],
                }
                for s in conn.execute(
                    """
                    SELECT seq, stop_name, street_name, lat, lon, time_offset_min
                    FROM itinerary_stops
                    WHERE direction_key = ?
                    ORDER BY seq ASC
                    """,
                    (dkey,),
                ).fetchall()
            ]

            shape, bounds = shapes_map.get(d["shape_id"], ([], None))
            if not bounds and stops:
                lats = [s["lat"] for s in stops]
                lons = [s["lon"] for s in stops]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]

            gmaps = build_google_maps_urls(stops, shape)

            itineraries[dkey] = {
                "route_short_name": short_name,
                "route_long_name": r["long_name"],
                "direction": {
                    "direction_key": dkey,
                    "direction_name": d["direction_name"],
                    "headsign": d["headsign"],
                    "service_mode": d["service_mode"],
                    "mode_label": d["mode_label"],
                    "is_round_trip": d["is_round_trip"],
                    "return_seq": d["return_seq"],
                    "return_stop_name": d["return_stop_name"],
                    "return_offset_min": d["return_offset_min"],
                    "avg_duration_min": d["avg_duration_min"],
                    "stops_count": len(stops),
                },
                "streets": streets,
                "stops": stops,
                "shape": shape,
                "bounds": bounds,
                "google_maps": gmaps,
            }

        for dep in conn.execute(
            """
            SELECT direction_key, day_type, departure_time, minutes_from_midnight, duration_min, subline
            FROM departures
            WHERE route_id = ?
            ORDER BY minutes_from_midnight ASC, subline ASC
            """,
            (rid,),
        ).fetchall():
            dkey = dep["direction_key"]
            dtype = dep["day_type"]
            if dkey in schedules and dtype in schedules[dkey]:
                schedules[dkey][dtype].append(
                    {
                        "time": dep["departure_time"],
                        "minutes": dep["minutes_from_midnight"],
                        "duration": dep["duration_min"],
                        "subline": dep["subline"],
                    }
                )

        route_out = {
            "short_name": short_name,
            "long_name": r["long_name"],
            "agency_name": r["agency_name"],
            "is_suplementar": r["is_suplementar"],
            "fare": r["fare"],
            "color": (r["color"] or "012841").upper(),
            "sumob_url": f"https://portalsumob.pbh.gov.br/quadrodehorario?linha={urllib.parse.quote(short_name)}",
        }

        line_payload = {
            "route": route_out,
            "directions": directions,
            "schedules": schedules,
            "itineraries": itineraries,
        }

        fpath = os.path.join(DIST_DIR, "data", "lines", f"{safe_filename(short_name)}.json")
        raw = json.dumps(line_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        with open(fpath, "wb") as f:
            f.write(raw)
        total_bytes += len(raw)

    # Exportar Explore BH (pontos turísticos + 50 bares/restaurantes cruzados com as linhas)
    from explore_bh_data import build_stops_index, enrich_explore_places

    explore_places = enrich_explore_places(conn)
    explore_payload = {
        "count": len(explore_places),
        "tourism_count": sum(1 for p in explore_places if p["type"] == "turismo"),
        "bars_count": sum(1 for p in explore_places if p["type"] == "bar"),
        "restaurants_count": sum(1 for p in explore_places if p["type"] == "restaurante"),
        "food_count": sum(1 for p in explore_places if p["type"] in ("bar", "restaurante")),
        "places": explore_places,
    }
    explore_raw = json.dumps(explore_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with open(os.path.join(DIST_DIR, "data", "explore_bh.json"), "wb") as f:
        f.write(explore_raw)

    # Exportar índice espacial compacto de paradas para 'Como Chegar' e 'Perto de Mim'
    stops_idx = build_stops_index(conn)
    stops_raw = json.dumps(stops_idx, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with open(os.path.join(DIST_DIR, "data", "stops_index.json"), "wb") as f:
        f.write(stops_raw)

    # v2.0 — Exportar registro Multi-Cidades (cities.json) e Notícias Oficiais (news_bh.json)
    cities_src = os.path.join(BASE_DIR, "cities", "registry.json")
    if os.path.exists(cities_src):
        shutil.copy2(cities_src, os.path.join(DIST_DIR, "data", "cities.json"))

    from fetch_official_news import fetch_official_news

    news_bh = fetch_official_news("bh")
    news_raw = json.dumps(news_bh, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with open(os.path.join(DIST_DIR, "data", "news_bh.json"), "wb") as f:
        f.write(news_raw)

    conn.close()
    print(
        f"[export] {len(routes)} linhas exportadas ({total_bytes / (1024*1024):.2f} MB) | "
        f"explore_bh.json ({len(explore_places)} locais, {len(explore_raw)/1024:.1f} KB) | "
        f"stops_index.json ({len(stops_idx['s'])} paradas, {len(stops_raw)/(1024*1024):.2f} MB) | "
        f"news_bh.json ({len(news_bh['items'])} notícias, live={news_bh['live']})."
    )


if __name__ == "__main__":
    export_static()
