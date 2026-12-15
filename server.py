#!/usr/bin/env python3
"""
Servidor Web + API REST do sistema Meu Busão (Belo Horizonte - SUMOB / BHTrans).
"""

import json
import mimetypes
import os
import re
import sqlite3
import subprocess
import sys
import threading
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
DB_PATH = os.path.join(BASE_DIR, "data", "meubusao.db")
SYNC_SCRIPT = os.path.join(BASE_DIR, "sync_gtfs.py")

PORT = int(os.environ.get("PORT", "8080"))
HOST = os.environ.get("HOST", "0.0.0.0")
GOOGLE_MAPS_API_KEY = os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()

_sync_lock = threading.Lock()
_sync_state = {"running": False, "last_error": None, "last_started": 0.0}
SYNC_COOLDOWN_SECONDS = 60.0


def natural_route_sort_key(short_name: str):
    """Ordena linhas de forma natural: 10, 21, 51, 101, 5102, S19, S50, SC01A."""
    s = (short_name or "").strip().upper()
    m = re.match(r"^(\d+)([A-Z]*)$", s)
    if m:
        return (0, "", int(m.group(1)), m.group(2))
    m2 = re.match(r"^([A-Z]+)(\d+)([A-Z]*)$", s)
    if m2:
        return (1, m2.group(1), int(m2.group(2)), m2.group(3))
    return (2, s, 0, "")


def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def build_google_maps_urls(stops, shape):
    """Constrói URLs do Google Maps (Directions completo com waypoints e Embed) a partir do itinerário real."""
    pts = []
    if stops and len(stops) >= 2:
        pts = [(s["lat"], s["lon"]) for s in stops]
    elif shape and len(shape) >= 2:
        pts = [(p[0], p[1]) for p in shape]

    if len(pts) < 2:
        return {
            "directions_url": "https://www.google.com/maps/@-19.9191,-43.9386,13z",
            "embed_url": "https://maps.google.com/maps?q=Belo+Horizonte,MG&z=13&output=embed",
        }

    origin = pts[0]
    destination = pts[-1]

    def dist_sq(a, b):
        return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2

    is_circular = dist_sq(origin, destination) < 0.00002  # ~400m
    max_wp = 8
    inner_pts = pts[1:-1]
    waypoints = []
    if inner_pts:
        if len(inner_pts) <= max_wp:
            waypoints = inner_pts
        else:
            step = (len(inner_pts) - 1) / (max_wp - 1) if max_wp > 1 else 1
            for i in range(max_wp):
                idx = int(round(i * step))
                idx = min(idx, len(inner_pts) - 1)
                waypoints.append(inner_pts[idx])

    orig_str = f"{origin[0]:.5f},{origin[1]:.5f}"
    dest_str = f"{destination[0]:.5f},{destination[1]:.5f}"
    wp_str = "|".join(f"{w[0]:.5f},{w[1]:.5f}" for w in waypoints)

    params = {
        "api": "1",
        "origin": orig_str,
        "destination": dest_str,
        "travelmode": "driving",
    }
    if wp_str:
        params["waypoints"] = wp_str

    directions_url = "https://www.google.com/maps/dir/?" + urllib.parse.urlencode(params)

    if is_circular and len(pts) > 3:
        mid = pts[len(pts) // 2]
        embed_dest = f"{mid[0]:.5f},{mid[1]:.5f}"
    else:
        embed_dest = dest_str

    embed_url = (
        f"https://maps.google.com/maps?saddr={urllib.parse.quote(orig_str)}"
        f"&daddr={urllib.parse.quote(embed_dest)}&dirflg=r&hl=pt-BR&output=embed"
    )

    return {
        "directions_url": directions_url,
        "embed_url": embed_url,
        "is_circular": is_circular,
        "origin": {"lat": origin[0], "lon": origin[1]},
        "destination": {"lat": destination[0], "lon": destination[1]},
    }


def run_sync_background():
    import time as _time
    with _sync_lock:
        if _sync_state["running"]:
            return False, "Sincronização já está em andamento."
        if (_time.time() - _sync_state["last_started"]) < SYNC_COOLDOWN_SECONDS:
            return False, "Aguarde 1 minuto antes de sincronizar novamente."
        _sync_state["running"] = True
        _sync_state["last_error"] = None
        _sync_state["last_started"] = _time.time()

    def worker():
        try:
            proc = subprocess.run(
                [sys.executable, SYNC_SCRIPT, "--force"],
                capture_output=True,
                text=True,
                timeout=180,
            )
            if proc.returncode != 0:
                _sync_state["last_error"] = (proc.stderr or proc.stdout or "Erro desconhecido").strip()[-400:]
        except Exception as exc:
            _sync_state["last_error"] = str(exc)
        finally:
            _sync_state["running"] = False

    threading.Thread(target=worker, daemon=True).start()
    return True, "Sincronização com a SUMOB/BHTrans iniciada."


class MeuBusaoHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        sys.stderr.write(f"[MeuBusao] {self.address_string()} - {format % args}\n")

    def send_security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "geolocation=(), camera=(), microphone=()")

    def send_json(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_security_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_static_file(self, rel_path: str):
        abs_public = os.path.abspath(PUBLIC_DIR)
        clean_rel = urllib.parse.unquote(rel_path).lstrip("/").replace("\\", "/")
        safe_path = os.path.abspath(os.path.normpath(os.path.join(abs_public, clean_rel)))
        if os.path.commonpath([abs_public, safe_path]) != abs_public or not os.path.isfile(safe_path):
            self.send_error(HTTPStatus.NOT_FOUND, "Arquivo não encontrado")
            return
        ctype, _ = mimetypes.guess_type(safe_path)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype += "; charset=utf-8"
        with open(safe_path, "rb") as f:
            data = f.read()
        self.send_response(HTTPStatus.OK)
        self.send_security_headers()
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/sync":
            started, msg = run_sync_background()
            self.send_json(
                {
                    "ok": True,
                    "started": started,
                    "running": _sync_state["running"],
                    "message": msg,
                }
            )
            return
        self.send_json({"error": "Endpoint não encontrado"}, HTTPStatus.NOT_FOUND)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/status":
            self.handle_status()
            return

        if path == "/api/lines":
            self.handle_lines_list(qs)
            return

        if path == "/api/explore":
            self.handle_explore()
            return

        if path == "/api/stops-index":
            self.handle_stops_index()
            return

        if path == "/api/realtime":
            self.handle_realtime(qs)
            return

        m_itin = re.match(r"^/api/lines/([^/]+)/itinerary$", path)
        if m_itin:
            short_name = urllib.parse.unquote(m_itin.group(1)).strip()
            self.handle_line_itinerary(short_name, qs)
            return

        m_line = re.match(r"^/api/lines/([^/]+)$", path)
        if m_line:
            short_name = urllib.parse.unquote(m_line.group(1)).strip()
            self.handle_line_detail(short_name)
            return

        if path == "/" or path == "":
            self.send_static_file("index.html")
            return

        # Serve static assets
        self.send_static_file(path)

    def handle_status(self):
        if not os.path.exists(DB_PATH):
            self.send_json(
                {
                    "ready": False,
                    "syncing": _sync_state["running"],
                    "last_error": _sync_state["last_error"],
                }
            )
            return
        conn = get_db()
        try:
            meta = {row["key"]: row["value"] for row in conn.execute("SELECT key, value FROM meta")}
        finally:
            conn.close()
        self.send_json(
            {
                "ready": True,
                "syncing": _sync_state["running"],
                "last_error": _sync_state["last_error"],
                "has_google_maps_key": bool(GOOGLE_MAPS_API_KEY),
                "google_maps_api_key": GOOGLE_MAPS_API_KEY if GOOGLE_MAPS_API_KEY else "",
                "meta": meta,
            }
        )

    def handle_lines_list(self, qs):
        q = (qs.get("q", [""])[0] or "").strip().lower()
        category = (qs.get("category", ["all"])[0] or "all").strip().lower()

        conn = get_db()
        try:
            sql = """
                SELECT route_id, short_name, long_name, agency_name, is_suplementar, fare, color
                FROM routes
            """
            where = []
            params = []
            if category == "convencional":
                where.append("is_suplementar = 0")
            elif category == "suplementar":
                where.append("is_suplementar = 1")

            if q:
                tokens = [t for t in re.split(r"\s+", q) if t]
                for tok in tokens:
                    where.append("search_text LIKE ?")
                    params.append(f"%{tok}%")

            if where:
                sql += " WHERE " + " AND ".join(where)

            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
        finally:
            conn.close()

        # Ordenar: se houver busca, priorizar correspondência exata / prefixo no número da linha
        if q:
            def search_rank(r):
                sn = r["short_name"].lower()
                if sn == q:
                    tier = 0
                elif sn.startswith(q):
                    tier = 1
                elif q in sn:
                    tier = 2
                else:
                    tier = 3
                return (tier, natural_route_sort_key(r["short_name"]))
            rows.sort(key=search_rank)
        else:
            rows.sort(key=lambda r: natural_route_sort_key(r["short_name"]))

        self.send_json({"count": len(rows), "lines": rows})

    def handle_line_detail(self, short_name: str):
        conn = get_db()
        try:
            route = conn.execute(
                "SELECT * FROM routes WHERE UPPER(short_name) = UPPER(?) LIMIT 1",
                (short_name,),
            ).fetchone()
            if not route:
                self.send_json({"error": f"Linha '{short_name}' não encontrada."}, HTTPStatus.NOT_FOUND)
                return

            route_dict = dict(route)
            rid = route_dict["route_id"]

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
            for d in dir_rows:
                dd = dict(d)
                dd["streets"] = json.loads(dd.pop("streets_json") or "[]")
                directions.append(dd)

            dep_rows = conn.execute(
                """
                SELECT direction_key, day_type, departure_time, minutes_from_midnight, duration_min, subline, headsign
                FROM departures
                WHERE route_id = ?
                ORDER BY minutes_from_midnight ASC, subline ASC
                """,
                (rid,),
            ).fetchall()

            schedules = {}
            for d in directions:
                schedules[d["direction_key"]] = {"util": [], "sabado": [], "domingo": []}

            for dep in dep_rows:
                dkey = dep["direction_key"]
                dtype = dep["day_type"]
                if dkey in schedules and dtype in schedules[dkey]:
                    schedules[dkey][dtype].append(
                        {
                            "time": dep["departure_time"],
                            "minutes": dep["minutes_from_midnight"],
                            "duration": dep["duration_min"],
                            "subline": dep["subline"],
                            "headsign": dep["headsign"],
                        }
                    )

            meta = {row["key"]: row["value"] for row in conn.execute("SELECT key, value FROM meta")}
        finally:
            conn.close()

        route_dict["sumob_url"] = (
            f"https://portalsumob.pbh.gov.br/quadrodehorario?linha={urllib.parse.quote(route_dict['short_name'])}"
        )
        route_dict["sumob_itinerary_url"] = "https://portalsumob.pbh.gov.br/itinerario"

        self.send_json(
            {
                "route": route_dict,
                "directions": directions,
                "schedules": schedules,
                "meta": meta,
            }
        )

    def handle_line_itinerary(self, short_name: str, qs):
        dkey_param = (qs.get("direction_key", [""])[0] or "").strip()

        conn = get_db()
        try:
            route = conn.execute(
                "SELECT * FROM routes WHERE UPPER(short_name) = UPPER(?) LIMIT 1",
                (short_name,),
            ).fetchone()
            if not route:
                self.send_json({"error": f"Linha '{short_name}' não encontrada."}, HTTPStatus.NOT_FOUND)
                return

            rid = route["route_id"]
            if dkey_param:
                drow = conn.execute(
                    "SELECT * FROM directions WHERE route_id = ? AND direction_key = ?",
                    (rid, dkey_param),
                ).fetchone()
            else:
                drow = conn.execute(
                    "SELECT * FROM directions WHERE route_id = ? ORDER BY direction_id ASC, trip_count DESC LIMIT 1",
                    (rid,),
                ).fetchone()

            if not drow:
                self.send_json({"error": "Itinerário não disponível para este sentido."}, HTTPStatus.NOT_FOUND)
                return

            dkey = drow["direction_key"]
            stops = [
                dict(s)
                for s in conn.execute(
                    """
                    SELECT seq, stop_id, stop_name, street_name, lat, lon, time_offset_min
                    FROM itinerary_stops
                    WHERE direction_key = ?
                    ORDER BY seq ASC
                    """,
                    (dkey,),
                ).fetchall()
            ]

            shape = []
            bounds = None
            if drow["shape_id"]:
                srow = conn.execute(
                    "SELECT coords_json, bounds_json FROM shapes WHERE shape_id = ?",
                    (drow["shape_id"],),
                ).fetchone()
                if srow:
                    shape = json.loads(srow["coords_json"])
                    bounds = json.loads(srow["bounds_json"])

            if not bounds and stops:
                lats = [s["lat"] for s in stops]
                lons = [s["lon"] for s in stops]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]

            streets = json.loads(drow["streets_json"] or "[]")
        finally:
            conn.close()

        gmaps = build_google_maps_urls(stops, shape)

        self.send_json(
            {
                "route_short_name": route["short_name"],
                "route_long_name": route["long_name"],
                "direction": {
                    "direction_key": drow["direction_key"],
                    "direction_name": drow["direction_name"],
                    "headsign": drow["headsign"],
                    "service_mode": drow["service_mode"],
                    "mode_label": drow["mode_label"],
                    "is_round_trip": drow["is_round_trip"],
                    "return_seq": drow["return_seq"],
                    "return_stop_name": drow["return_stop_name"],
                    "return_offset_min": drow["return_offset_min"],
                    "avg_duration_min": drow["avg_duration_min"],
                    "stops_count": len(stops),
                },
                "streets": streets,
                "stops": stops,
                "shape": shape,
                "bounds": bounds,
                "google_maps": gmaps,
            }
        )

    def handle_explore(self):
        global _explore_cache
        if _explore_cache is None:
            from explore_bh_data import enrich_explore_places
            conn = get_db()
            try:
                places = enrich_explore_places(conn)
            finally:
                conn.close()
            _explore_cache = {
                "count": len(places),
                "tourism_count": sum(1 for p in places if p["type"] == "turismo"),
                "food_count": sum(1 for p in places if p["type"] in ("bar", "restaurante")),
                "places": places,
            }
        self.send_json(_explore_cache)

    def handle_stops_index(self):
        global _stops_index_cache
        if _stops_index_cache is None:
            from explore_bh_data import build_stops_index
            conn = get_db()
            try:
                _stops_index_cache = build_stops_index(conn)
            finally:
                conn.close()
        self.send_json(_stops_index_cache)

    def handle_realtime(self, qs):
        import urllib.request
        short_name = (qs.get("linha", [""])[0] or "").strip().upper()
        suplementar = (qs.get("suplementar", ["0"])[0] or "0").strip() == "1"
        if not short_name:
            self.send_json({"available": False, "vehicles": [], "reason": "Linha não informada."})
            return

        param = "SD" if suplementar else "D"
        url = f"https://temporeal.pbh.gov.br/?param={param}"
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": "MeuBusaoBH/1.5", "Accept": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
            data = json.loads(raw)
            if not isinstance(data, list):
                self.send_json({"available": False, "vehicles": [], "reason": "Resposta inesperada da PBH."})
                return
            vehicles = []
            for item in data:
                nl = str(item.get("NL", "")).strip().upper()
                if nl == short_name or nl == re.sub(r"[^0-9A-Z]", "", short_name):
                    lat = item.get("LT")
                    lon = item.get("LG")
                    if lat is not None and lon is not None:
                        vehicles.append({
                            "id": str(item.get("NV", "")),
                            "lat": float(lat),
                            "lon": float(lon),
                            "speed": float(item.get("VL") or 0),
                            "direction": str(item.get("SV") or ""),
                            "hr": str(item.get("HR") or ""),
                        })
            self.send_json({
                "available": True,
                "source": "PBH / SUMOB Tempo Real",
                "vehicles": vehicles,
            })
        except Exception:
            self.send_json({
                "available": False,
                "source": "PBH / SUMOB Tempo Real",
                "vehicles": [],
                "reason": "Feed de tempo real PBH inacessível desta rede no momento (no Android no Brasil o app consulta direto).",
            })


_explore_cache = None
_stops_index_cache = None


def main():
    if not os.path.exists(DB_PATH):
        print("[MeuBusao] Banco de dados não encontrado. Execute sync_gtfs.py primeiro.")
        sys.exit(1)

    server = ThreadingHTTPServer((HOST, PORT), MeuBusaoHandler)
    print(f"[MeuBusao] Servidor rodando em http://{HOST}:{PORT} (DB: {DB_PATH})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[MeuBusao] Encerrando servidor.")
        server.server_close()


if __name__ == "__main__":
    main()
