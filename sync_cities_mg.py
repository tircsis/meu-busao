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
import struct
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
import zipfile
import zlib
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
    "uberlandia": {
        "nested_zip_url": "https://georedus-prod-public-sa-east-1.s3.sa-east-1.amazonaws.com/data_download/cem/gtfs/GTFS.zip",
        "nested_member_match": "uberl",
        "agency_name": "SETTRAN / SIT Uberlândia",
        "portal_url": "https://www.uberlandia.mg.gov.br/prefeitura/secretarias/transito-e-transportes/transporte-publico/",
        "fare": 5.70,
        "default_color": "0F5C91",
        "city_label": "Uberlândia",
        "clean_cittati": True,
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

CITTATI_NATIONAL_SUFFIX_RE = re.compile(
    r"(?:\s*[-,]\s*(?:Campinas|Salvador|Lauro\s+de\s+Freitas|Cama[cç]ari|"
    r"Mata\s+de\s+S[aã]o\s+Jo[aã]o|Sim[oõ]es\s+Filho|Fortaleza|Caucaia|Maracana[uú]|"
    r"Macei[oó]|S[aã]o\s+Lu[ií]s|S[aã]o\s+Jos[eé]\s+de\s+Ribamar|Pa[cç]o\s+do\s+Lumiar|"
    r"Niter[oó]i|S[aã]o\s+Gon[cç]alo|Maric[aá]))?"
    r"(?:\s*[-,]\s*(?:S[aã]o\s+Paulo|SP|Bahia|BA|Cear[aá]|CE|Alagoas|AL|Maranh[aã]o|MA|Rio\s+de\s+Janeiro|RJ))"
    r"(?:\s*[,]?\s*\d{5}-?\d{0,3})?"
    r"(?:\s*[,]?\s*(?:Rep[uú]blica\s+Federativa\s+do\s+)?(?:Brasil|Brazil))?\s*$",
    flags=re.IGNORECASE,
)


def safe_filename(short_name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "_", str(short_name).strip().upper())


def clean_cittati_stop_name(raw_name: str, city_label: str = "") -> str:
    """Remove sufixos redundantes de cidade/estado/CEP/país nos nomes de parada do Cittati/Cittamobi."""
    name = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not name:
        return ""
    name = re.sub(r",\s*,+", ",", name)
    # Remove padrões MG ("Contagem - Minas Gerais 32052 Brasil", "Juiz de Fora - MG 36030-142 Brasil")
    name = re.sub(
        rf"\s*[-,]?\s*{CITTATI_MUNICIPALITY_RE}"
        r"(?:\s*[-,]\s*(?:Minas\s+Gerais|MG))?(?:\s+\d{5}-?\d{0,3})?(?:\s+(?:Rep[uú]blica\s+Federativa\s+do\s+)?(?:Brasil|Brazil))?\s*$",
        "",
        name,
        flags=re.IGNORECASE,
    )
    # Remove padrões nacionais Cittamobi (SP, BA, CE, AL, MA, RJ)
    name = CITTATI_NATIONAL_SUFFIX_RE.sub("", name)
    if city_label:
        name = re.sub(
            rf"\s*[-,]?\s*{re.escape(city_label)}\s*$",
            "",
            name,
            flags=re.IGNORECASE,
        )
    name = re.sub(r"\s*[,]?\s*(?:Rep[uú]blica\s+Federativa\s+do\s+)?(?:Brasil|Brazil)\s*$", "", name, flags=re.IGNORECASE)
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


def _http_range_get(url: str, start: int, end: int, timeout: int = 60) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Range": f"bytes={start}-{end}",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def download_nested_zip_via_range(
    city_id: str,
    outer_url: str,
    member_match: str,
    force: bool = False,
    max_age_sec: int = 43200,
) -> str:
    """Extrai um ZIP interno de um arquivo ZIP remoto no S3 via HTTP Range (sem baixar o arquivo inteiro)."""
    os.makedirs(CACHE_DIR, exist_ok=True)
    zip_path = os.path.join(CACHE_DIR, f"{city_id}_gtfs.zip")
    if not force and os.path.exists(zip_path):
        age = time.time() - os.path.getmtime(zip_path)
        if age < max_age_sec and os.path.getsize(zip_path) > 10000 and zipfile.is_zipfile(zip_path):
            return zip_path

    tmp_zip = zip_path + ".part"
    try:
        head_req = urllib.request.Request(outer_url, method="HEAD", headers={"User-Agent": UA})
        with urllib.request.urlopen(head_req, timeout=20) as resp:
            total_len = int(resp.headers.get("Content-Length") or "0")
        if total_len <= 22:
            raise RuntimeError(f"Content-Length inválido para {outer_url}: {total_len}")

        tail_len = min(65536, total_len)
        tail_start = total_len - tail_len
        tail = _http_range_get(outer_url, tail_start, total_len - 1, timeout=30)
        eocd_pos = tail.rfind(b"PK\x05\x06")
        if eocd_pos == -1 or eocd_pos + 22 > len(tail):
            raise RuntimeError("Assinatura EOCD não encontrada no ZIP remoto.")

        cd_size, cd_offset = struct.unpack_from("<II", tail, eocd_pos + 12)
        if cd_offset >= tail_start and (cd_offset - tail_start + cd_size) <= len(tail):
            cd_buf = tail[cd_offset - tail_start : cd_offset - tail_start + cd_size]
        else:
            cd_buf = _http_range_get(outer_url, cd_offset, cd_offset + cd_size - 1, timeout=30)

        norm_target = "".join(
            ch for ch in unicodedata.normalize("NFD", member_match.lower())
            if unicodedata.category(ch) != "Mn"
        )
        matches = []
        pos = 0
        while pos + 46 <= len(cd_buf) and cd_buf[pos : pos + 4] == b"PK\x01\x02":
            comp_method = struct.unpack_from("<H", cd_buf, pos + 10)[0]
            comp_size = struct.unpack_from("<I", cd_buf, pos + 20)[0]
            uncomp_size = struct.unpack_from("<I", cd_buf, pos + 24)[0]
            fname_len, extra_len, comment_len = struct.unpack_from("<HHH", cd_buf, pos + 28)
            local_hdr_off = struct.unpack_from("<I", cd_buf, pos + 42)[0]
            fname_raw = cd_buf[pos + 46 : pos + 46 + fname_len]
            try:
                fname = fname_raw.decode("utf-8")
            except UnicodeDecodeError:
                fname = fname_raw.decode("cp437", errors="replace")
            pos += 46 + fname_len + extra_len + comment_len

            fname_norm = "".join(
                ch for ch in unicodedata.normalize("NFD", fname.lower())
                if unicodedata.category(ch) != "Mn"
            )
            if norm_target in fname_norm and fname_norm.endswith(".zip"):
                matches.append((fname, comp_method, comp_size, uncomp_size, local_hdr_off))

        if not matches:
            raise RuntimeError(f"Nenhum ZIP interno correspondente a '{member_match}' em {outer_url}.")

        matches.sort(key=lambda x: x[0])
        chosen_name, comp_method, comp_size, uncomp_size, local_hdr_off = matches[-1]
        print(f"  [{city_id}] Range S3 -> '{chosen_name}' ({comp_size / (1024*1024):.1f} MB comprimido)...")

        range_end = min(total_len - 1, local_hdr_off + 30 + 256 + comp_size + 512)
        blob = _http_range_get(outer_url, local_hdr_off, range_end, timeout=150)
        if blob[:4] != b"PK\x03\x04":
            raise RuntimeError("Cabeçalho local PK\\x03\\x04 inválido na extração Range.")
        lh_fname_len, lh_extra_len = struct.unpack_from("<HH", blob, 26)
        payload_start = 30 + lh_fname_len + lh_extra_len
        payload = blob[payload_start : payload_start + comp_size]
        if len(payload) != comp_size:
            raise RuntimeError(f"Payload truncado: {len(payload)}/{comp_size} bytes.")

        if comp_method == 0:
            raw_zip = payload
        elif comp_method == 8:
            raw_zip = zlib.decompress(payload, -15)
        else:
            raise RuntimeError(f"Método de compressão não suportado: {comp_method}")

        with zipfile.ZipFile(io.BytesIO(raw_zip), "r") as check_z:
            znames = set(check_z.namelist())
            if "routes.txt" not in znames or "stop_times.txt" not in znames:
                raise RuntimeError(f"GTFS extraído inválido (faltam routes.txt/stop_times.txt): {sorted(znames)}")

        with open(tmp_zip, "wb") as out:
            out.write(raw_zip)
        os.replace(tmp_zip, zip_path)
        return zip_path
    except Exception as exc:
        if os.path.exists(tmp_zip):
            os.remove(tmp_zip)
        if os.path.exists(zip_path) and zipfile.is_zipfile(zip_path):
            print(f"  [aviso] Range S3 falhou para {city_id} ({exc}); usando cache local.")
            return zip_path
        raise


def _prettify_headsign(raw_hs: str) -> str:
    s = re.sub(r"\s+", " ", (raw_hs or "").strip())
    mapping = {
        "bairrocentro": "Bairro → Centro",
        "centrobairro": "Centro → Bairro",
        "bairrobairro": "Circular / Bairro",
        "centrocentro": "Circular / Centro",
        "nortesul": "Norte → Sul",
        "sulnorte": "Sul → Norte",
        "lestooeste": "Leste → Oeste",
        "lesteoeste": "Leste → Oeste",
        "oesteleste": "Oeste → Leste",
    }
    key = re.sub(r"[^a-z]", "", s.lower())
    return mapping.get(key, s)


def build_gtfs_city(city_id: str, cfg: dict, force: bool = False):
    t0 = time.time()
    print(f"[{city_id}] Baixando/lendo GTFS oficial...")
    if cfg.get("nested_zip_url"):
        zip_path = download_nested_zip_via_range(
            city_id,
            cfg["nested_zip_url"],
            cfg["nested_member_match"],
            force=force,
        )
    else:
        zip_path = download_with_cache(city_id, cfg["url"], force=force)
    tmp_dir = prepare_city_dir(city_id)
    city_label = cfg.get("city_label", "")
    agency_name = cfg["agency_name"]
    default_color = cfg.get("default_color", "0F4C81")
    default_fare = float(cfg.get("fare", 0.0) or 0.0)
    is_metro = bool(cfg.get("is_metropolitano"))
    use_clean_cittati = bool(cfg.get("clean_cittati", True))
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
        bus_only = bool(cfg.get("bus_only", False))
        routes = {}
        with z.open("routes.txt") as f:
            rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            for row in rdr:
                rid = (row.get("route_id") or "").strip()
                short = (row.get("route_short_name") or "").strip()
                if not rid or not short:
                    continue
                if bus_only:
                    rtype = (row.get("route_type") or "").strip()
                    if rtype and rtype != "3":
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
                raw_sn = row.get("stop_name") or ""
                clean_nm = clean_cittati_stop_name(raw_sn, city_label) if use_clean_cittati else re.sub(r"\s+", " ", raw_sn.strip())
                stops_map[sid] = (clean_nm, lat, lon)

        # trips.txt -> map trip_id to (route_id, dir_key, dir_id, headsign, shape_id, day_types)
        trips = {}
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
                    # Inferência defensiva para feeds Cittati/SMTR (sufixo _U_, _S_, _D_, U_, S_, D_)
                    sid_up = sid.upper()
                    if "_S_" in sid_up or sid_up.startswith("S_"):
                        dtypes = {"sabado"}
                    elif "_D_" in sid_up or sid_up.startswith("D_"):
                        dtypes = {"domingo"}
                    else:
                        dtypes = {"util"}

                dir_id_raw = (row.get("direction_id") or "0").strip()
                try:
                    dir_id = int(dir_id_raw)
                except ValueError:
                    dir_id = 0
                shape_id = (row.get("shape_id") or "").strip()
                headsign = _prettify_headsign(row.get("trip_headsign") or routes[rid]["long_name"])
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

        # frequencies.txt (obrigatório p/ feeds como SMTR / Rio de Janeiro)
        freq_by_trip = defaultdict(list)
        if "frequencies.txt" in names:
            with z.open("frequencies.txt") as f:
                rdr = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                for row in rdr:
                    tid = (row.get("trip_id") or "").strip()
                    if tid not in trips:
                        continue
                    s_m = parse_hms_to_minutes((row.get("start_time") or "").strip())
                    e_m = parse_hms_to_minutes((row.get("end_time") or "").strip())
                    try:
                        hw_sec = int(float((row.get("headway_secs") or "0").strip()))
                    except ValueError:
                        continue
                    if s_m is None or e_m is None or hw_sec <= 0 or e_m <= s_m:
                        continue
                    hw_min = max(2, int(round(hw_sec / 60.0)))
                    freq_by_trip[tid].append((s_m, e_m, hw_min))

        # Pass 1 sobre stop_times.txt: primeiro/último horário e contagem de paradas por trip_id (csv.reader rápido)
        trip_stats = {}  # tid -> [min_seq, first_min, max_seq, last_min, count]
        with z.open("stop_times.txt") as f:
            rdr = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            header = [h.strip() for h in next(rdr, [])]
            idx_map = {name: i for i, name in enumerate(header)}
            i_tid = idx_map.get("trip_id", -1)
            i_seq = idx_map.get("stop_sequence", -1)
            i_dep = idx_map.get("departure_time", -1)
            i_arr = idx_map.get("arrival_time", -1)
            min_len = max(i_tid, i_seq) + 1
            for row in rdr:
                if len(row) < min_len:
                    continue
                tid = row[i_tid].strip()
                if tid not in trips:
                    continue
                try:
                    seq = int(row[i_seq])
                except ValueError:
                    continue
                dep_s = row[i_dep].strip() if (0 <= i_dep < len(row) and row[i_dep]) else ""
                if not dep_s and 0 <= i_arr < len(row):
                    dep_s = row[i_arr].strip()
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

            freqs = freq_by_trip.get(tid)
            if freqs:
                expanded = 0
                for s_m, e_m, hw_min in freqs:
                    t_cur = s_m
                    guard = 0
                    while t_cur < e_m and guard < 400:
                        guard += 1
                        hhmm = format_minutes_hhmm(t_cur)
                        m_norm = t_cur % 1440
                        for dt in dtypes:
                            bucket = departures_by_dir[dkey][dt]
                            if hhmm not in bucket:
                                bucket[hhmm] = {
                                    "time": hhmm,
                                    "minutes": m_norm,
                                    "duration": dur,
                                    "subline": "",
                                }
                        t_cur += hw_min
                        expanded += 1
                if expanded > 0:
                    dir_meta[dkey]["trip_count"] += max(0, expanded - 1)
            else:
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

        # Pass 2 sobre stop_times.txt: somente paradas das viagens representativas (csv.reader rápido)
        with z.open("stop_times.txt") as f:
            rdr = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
            header = [h.strip() for h in next(rdr, [])]
            idx_map = {name: i for i, name in enumerate(header)}
            i_tid = idx_map.get("trip_id", -1)
            i_sid = idx_map.get("stop_id", -1)
            i_seq = idx_map.get("stop_sequence", -1)
            i_arr = idx_map.get("arrival_time", -1)
            i_dep = idx_map.get("departure_time", -1)
            min_len = max(i_tid, i_sid, i_seq) + 1
            for row in rdr:
                if len(row) < min_len:
                    continue
                dkey = rep_trip_ids.get(row[i_tid].strip())
                if not dkey:
                    continue
                sid = row[i_sid].strip()
                if sid not in stops_map:
                    continue
                try:
                    seq = int(row[i_seq])
                except ValueError:
                    continue
                t_s = row[i_arr].strip() if (0 <= i_arr < len(row) and row[i_arr]) else ""
                if not t_s and 0 <= i_dep < len(row):
                    t_s = row[i_dep].strip()
                t_m = parse_hms_to_minutes(t_s)
                rep_rows_by_dir[dkey].append((seq, sid, t_m))

        # Carregar somente shapes usados pelas direções válidas (csv.reader rápido)
        needed_shapes = {dir_meta[dk]["shape_id"] for dk in rep_trip_by_dir if dir_meta[dk]["shape_id"]}
        raw_shapes = defaultdict(list)
        if "shapes.txt" in names and needed_shapes:
            with z.open("shapes.txt") as f:
                rdr = csv.reader(io.TextIOWrapper(f, encoding="utf-8-sig", errors="replace"))
                header = [h.strip() for h in next(rdr, [])]
                idx_map = {name: i for i, name in enumerate(header)}
                i_shid = idx_map.get("shape_id", -1)
                i_sseq = idx_map.get("shape_pt_sequence", -1)
                i_slat = idx_map.get("shape_pt_lat", -1)
                i_slon = idx_map.get("shape_pt_lon", -1)
                min_len = max(i_shid, i_sseq, i_slat, i_slon) + 1
                for row in rdr:
                    if len(row) < min_len:
                        continue
                    shid = row[i_shid].strip()
                    if shid not in needed_shapes:
                        continue
                    try:
                        seq = int(row[i_sseq])
                        lat = float(row[i_slat])
                        lon = float(row[i_slon])
                    except ValueError:
                        continue
                    raw_shapes[shid].append((seq, lat, lon))

        shapes_simplified = {}
        for shid, pts in raw_shapes.items():
            pts.sort(key=lambda x: x[0])
            coords = [[p[1], p[2]] for p in pts]
            shapes_simplified[shid] = cap_shape(coords, tolerance=shape_tolerance, max_pts=shape_max_pts)

    # Agrupa rotas por safe_filename(short_name) para evitar sobrescrever ou duplicar cartões (ex.: RJ)
    grouped_routes = {}  # safe_code -> [route_dict, ...]
    for r in routes.values():
        sc = safe_filename(r["short_name"])
        if not sc:
            continue
        grouped_routes.setdefault(sc, []).append(r)

    merged_entries = []
    for sc, rlist in grouped_routes.items():
        all_dkeys = []
        seen_dk = set()
        best_r = rlist[0]
        best_cnt = -1
        for r in rlist:
            r_dks = [dk for dk in route_dir_keys[r["route_id"]] if dk in rep_trip_by_dir]
            r_cnt = sum(dir_meta[dk]["trip_count"] for dk in r_dks)
            if r_cnt > best_cnt:
                best_cnt = r_cnt
                best_r = r
            for dk in r_dks:
                if dk not in seen_dk:
                    seen_dk.add(dk)
                    all_dkeys.append(dk)
        if all_dkeys:
            merged_entries.append((best_r, all_dkeys))

    merged_entries.sort(key=lambda item: natural_route_sort_key(item[0]["short_name"]))
    lines_list = []
    total_bytes = 0
    total_departures = 0
    dirs_index_list = []
    stops_by_id = {}

    for r, dkeys in merged_entries:
        short_name = r["short_name"]

        # Mantém até 6 direções/sublinhas mais relevantes por linha para evitar redundância de variantes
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


BUS2YOU_CITIES = {
    "betim": {
        "project_id": "58mjg",
        "agency_name": "ECOS / Prefeitura de Betim",
        "portal_url": "https://www.betim.mg.gov.br/horarios-do-transporte-publico",
        "fare": 5.95,
        "color": "0E7490",
    },
    "uberaba": {
        "project_id": "2sqqw",
        "agency_name": "SETR / Transube",
        "portal_url": "https://www.uberaba.mg.gov.br/portal/conteudo,25484",
        "fare": 0.0,
        "color": "0284C7",
    },
    "governadorvaladares": {
        "project_id": "1ugko",
        "agency_name": "SMOSU / Mobi GV",
        "portal_url": "https://mobigv.com.br/linhas-e-horarios/",
        "fare": 0.0,
        "color": "0F766E",
    },
    "setelagoas": {
        "project_id": "5cwz4",
        "agency_name": "SELTRANS / Turi",
        "portal_url": "https://www.setelagoas.mg.gov.br/",
        "fare": 0.0,
        "color": "1D4ED8",
    },
    "ipatinga": {
        "project_id": "56hcb",
        "agency_name": "SESUMA / Saritur (Autotrans)",
        "portal_url": "https://www.saritur.com.br/urbano/",
        "fare": 5.50,
        "color": "0369A1",
    },
}

SEASONAL_SERVICE_RE = re.compile(
    r"f[eé]rias|natal|recesso|carnaval|ano\s*novo|antes\s+natal|ref\s+de\s+natal|rodovi[aá]rio",
    re.IGNORECASE,
)


def _bus2you_day_type(sv_name: str) -> str:
    low = (sv_name or "").lower()
    if "sab" in low or "sáb" in low:
        return "sabado"
    if "dom" in low or "fer" in low:
        return "domingo"
    return "util"


def _merge_dep_buckets(dst_bucket: dict, src_bucket: dict):
    for dt in ("util", "sabado", "domingo"):
        for tstr, item in src_bucket.get(dt, {}).items():
            if tstr not in dst_bucket[dt]:
                dst_bucket[dt][tstr] = item


def build_bus2you_city(city_id: str, cfg: dict, force: bool = False):
    t0 = time.time()
    project_id = cfg["project_id"]
    agency_name = cfg["agency_name"]
    portal_url = cfg["portal_url"]
    fare_val = float(cfg.get("fare") or 0.0)
    color = cfg.get("color") or "0E7490"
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
        raise RuntimeError(f"Nenhuma linha encontrada na página oficial de {city_id} (Bus2You {project_id}).")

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
                print(f"  [{city_id}] falha em linha: {exc}")

    if not results:
        raise RuntimeError(f"Falha ao buscar detalhes de todas as linhas de {city_id}.")

    results.sort(key=lambda x: natural_route_sort_key(x[1]))
    tmp_dir = prepare_city_dir(city_id)
    lines_list = []
    seen_safe_codes = set()
    total_bytes = 0
    total_departures = 0
    dirs_index_list = []
    stops_by_id = {}

    for rid, short_name, long_name, trips_arr, tt_obj in results:
        if not isinstance(trips_arr, list) or not trips_arr:
            continue
        safe_code = safe_filename(short_name)
        if not safe_code or safe_code in seen_safe_codes:
            # Evita sobrescrever arquivo se houver códigos duplicados
            alt_short = f"{short_name}-{rid[:4].upper()}"
            if safe_filename(alt_short) in seen_safe_codes:
                continue
            short_name = alt_short
            safe_code = safe_filename(short_name)
        seen_safe_codes.add(safe_code)

        trip_templates = (tt_obj or {}).get("tripTemplate") or {}
        services = (tt_obj or {}).get("services") or []

        # Filtra serviços sazonais (férias/natal/etc.) quando houver serviço regular no mesmo tipo de dia
        svcs_by_day = defaultdict(list)
        for sv in services:
            sv_name = str(sv.get("serviceName") or "")
            svcs_by_day[_bus2you_day_type(sv_name)].append((sv, bool(SEASONAL_SERVICE_RE.search(sv_name))))

        active_services = []
        for dt in ("util", "sabado", "domingo"):
            day_list = svcs_by_day.get(dt) or []
            regular = [sv for sv, is_seas in day_list if not is_seas]
            chosen = regular if regular else [sv for sv, _ in day_list]
            for sv in chosen:
                active_services.append((dt, sv))

        # Mapa auxiliar tripId -> dir
        trip_dir_map = {}
        for idx_t, tr in enumerate(trips_arr):
            tid_m = str(tr.get("tripId") or idx_t)
            trip_dir_map[tid_m] = int(tr.get("dir") if tr.get("dir") is not None else (0 if idx_t == 0 else 1))

        # Mapear departures por tripId, por tripName e por dir (0 / 1)
        deps_by_trip = defaultdict(lambda: {"util": {}, "sabado": {}, "domingo": {}})
        deps_by_name = defaultdict(lambda: {"util": {}, "sabado": {}, "domingo": {}})
        deps_by_dir = defaultdict(lambda: {"util": {}, "sabado": {}, "domingo": {}})
        for day_type, sv in active_services:
            for d_idx, d_obj in enumerate(sv.get("directions") or []):
                tname_key = re.sub(r"\s+", " ", (d_obj.get("tripName") or "").strip()).lower()
                d_fallback = d_idx % 2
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
                    dir_val = trip_dir_map.get(tid, d_fallback)
                    if tstr not in deps_by_dir[dir_val][day_type]:
                        deps_by_dir[dir_val][day_type][tstr] = item

        # Consolidar viagens quando há excesso de sub-variantes (ex.: Sete Lagoas com até 37 trips/linha)
        if len(trips_arr) > 6:
            grouped = defaultdict(list)
            for idx_t, tr in enumerate(trips_arr):
                d_val = int(tr.get("dir") if tr.get("dir") is not None else (0 if idx_t == 0 else 1))
                grouped[d_val].append((idx_t, tr))
            selected_entries = []
            for d_val in sorted(grouped.keys()):
                candidates = grouped[d_val]
                def _trip_score(pair):
                    idx_t, tr = pair
                    tid_c = str(tr.get("tripId") or idx_t)
                    tn_c = re.sub(r"\s+", " ", (tr.get("tripName") or "").strip()).lower()
                    dep_n = sum(len(deps_by_trip[tid_c][dt]) for dt in ("util", "sabado", "domingo"))
                    if dep_n == 0:
                        dep_n = sum(len(deps_by_name[tn_c][dt]) for dt in ("util", "sabado", "domingo"))
                    return (dep_n, len(tr.get("stops") or []))
                best_idx, best_tr = max(candidates, key=_trip_score)
                merged_bucket = {"util": {}, "sabado": {}, "domingo": {}}
                for c_idx, c_tr in candidates:
                    c_tid = str(c_tr.get("tripId") or c_idx)
                    c_tn = re.sub(r"\s+", " ", (c_tr.get("tripName") or "").strip()).lower()
                    if c_tid in deps_by_trip:
                        _merge_dep_buckets(merged_bucket, deps_by_trip[c_tid])
                    elif c_tn in deps_by_name:
                        _merge_dep_buckets(merged_bucket, deps_by_name[c_tn])
                if d_val in deps_by_dir:
                    _merge_dep_buckets(merged_bucket, deps_by_dir[d_val])
                selected_entries.append((best_idx, best_tr, merged_bucket))
        else:
            selected_entries = []
            for idx_t, tr in enumerate(trips_arr):
                tid_c = str(tr.get("tripId") or idx_t)
                tn_c = re.sub(r"\s+", " ", (tr.get("tripName") or long_name).strip()).lower()
                bucket = deps_by_trip.get(tid_c) or deps_by_name.get(tn_c)
                if not bucket or sum(len(bucket[dt]) for dt in ("util", "sabado", "domingo")) == 0:
                    d_val = int(tr.get("dir") if tr.get("dir") is not None else (0 if idx_t == 0 else 1))
                    if d_val in deps_by_dir:
                        bucket = deps_by_dir[d_val]
                selected_entries.append((idx_t, tr, bucket or {"util": {}, "sabado": {}, "domingo": {}}))

        # Mapear ruas de tripTemplate por tripId
        streets_by_trip = {}
        for tmpl in trip_templates.values():
            tid = str(tmpl.get("tripId") or "")
            if tid and tmpl.get("streets"):
                streets_by_trip[tid] = [str(s).strip() for s in tmpl["streets"] if str(s).strip()]

        directions = []
        schedules = {}
        itineraries = {}

        for out_idx, (idx_t, tr, bucket_src) in enumerate(selected_entries):
            tid = str(tr.get("tripId") or idx_t)
            tname = re.sub(r"\s+", " ", (tr.get("tripName") or long_name).strip())
            dkey = f"{city_id}_{rid}_{tid}"
            dir_id = int(tr.get("dir") if tr.get("dir") is not None else (0 if out_idx == 0 else 1))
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
            mode_label = "Principal" if len(selected_entries) == 1 else f"Sentido {out_idx + 1}"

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
                "fare": fare_val,
                "color": color,
                "sumob_url": portal_url,
            },
            "directions": directions,
            "schedules": schedules,
            "itineraries": itineraries,
        }
        total_bytes += write_json(os.path.join(tmp_dir, "lines", f"{safe_code}.json"), line_payload)
        lines_list.append({
            "short_name": short_name,
            "long_name": long_name,
            "is_suplementar": 0,
            "fare": fare_val,
            "color": color,
        })

    if not lines_list:
        raise RuntimeError(f"Nenhuma linha válida exportada para {city_id}.")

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


def build_betim(force: bool = False):
    build_bus2you_city("betim", BUS2YOU_CITIES["betim"], force=force)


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


def _fetch_text_auto_charset(url: str, data: bytes = None, headers: dict = None, timeout: int = 15) -> str:
    hdrs = {"User-Agent": UA}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read()
    text_utf8 = raw.decode("utf-8", errors="replace")
    if text_utf8.count("\ufffd") > 2:
        return raw.decode("latin-1", errors="replace")
    return text_utf8


def _norm_div_code(raw: str) -> str:
    s = re.sub(r"[^A-Za-z0-9]", "", str(raw or "").upper())
    m = re.match(r"^0*(\d+)([A-Z]*)$", s)
    if m:
        return f"{int(m.group(1)):02d}{m.group(2)}"
    return s


def _expand_tr_cells(tr_html: str):
    cells = []
    for m in re.finditer(r"<t[dh]([^>]*)>([\s\S]*?)</t[dh]>", tr_html, re.IGNORECASE):
        attrs, body = m.group(1), m.group(2)
        cs = re.search(r'colspan=["\']?(\d+)', attrs, re.IGNORECASE)
        colspan = int(cs.group(1)) if cs else 1
        txt = _clean_html_text(body)
        cells.append((colspan, txt))
    return cells


def _parse_transoeste_schedule_html(table_html: str):
    """Extrai direções e horários (util, sabado, domingo) de um arquivo linhaXX.html da TransOeste."""
    rows = re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", table_html, re.IGNORECASE)
    blocks = []  # list of dicts: {day_type, is_reforco, start_col, col_width, origins: [(sub_off, label)], deps: {0: {}, 1: {}}}
    active_by_col = {}

    def _detect_day_type(txt: str):
        u = txt.upper()
        if "SEGUNDA" in u or "ÚTEIS" in u or "UTEIS" in u or "DIAS UTEIS" in u:
            return "util"
        if "SÁBADO" in u or "SABADO" in u:
            return "sabado"
        if "DOMINGO" in u or "FERIADO" in u:
            return "domingo"
        return None

    def _expand_row_cols(cells):
        cols = []
        pos = 0
        for cs, txt in cells:
            cols.append((pos, cs, txt))
            pos += cs
        return cols

    pending_reforco_cols = set()
    for tr_html in rows:
        cells = _expand_tr_cells(tr_html)
        if not cells:
            continue
        expanded = _expand_row_cols(cells)

        # Marca colunas de título "REFORÇO"
        for pos, cs, txt in expanded:
            if "REFORÇO" in txt.upper() or "REFORCO" in txt.upper():
                for c in range(pos, pos + cs):
                    pending_reforco_cols.add(c)
            elif re.match(r"^LINHA\b", txt.upper()) and "REFOR" not in txt.upper():
                for c in range(pos, pos + cs):
                    pending_reforco_cols.discard(c)

        # Detecta cabeçalhos de dia (SEGUNDA A SEXTA / SÁBADO / DOMINGO E FERIADO)
        found_days = []
        for pos, cs, txt in expanded:
            dt = _detect_day_type(txt)
            if dt and cs >= 2:
                found_days.append((pos, cs, dt, txt))
        if found_days:
            # Inicia novo conjunto de blocos para essas posições
            for pos, cs, dt, _ in found_days:
                for c in list(active_by_col.keys()):
                    if pos <= c < pos + cs:
                        active_by_col.pop(c, None)
                blk = {
                    "day_type": dt,
                    "is_reforco": any(c in pending_reforco_cols for c in range(pos, pos + cs)),
                    "start_col": pos,
                    "col_width": cs,
                    "origins": [],
                    "time_cols": [],
                    "deps": {},
                }
                blocks.append(blk)
                for c in range(pos, pos + cs):
                    active_by_col[c] = blk
            continue

        # Detecta linha de origens (2+ colunas de largura 2 com nome de bairro)
        has_origin_row = False
        for pos, cs, txt in expanded:
            if cs == 2 and pos in active_by_col and txt:
                blk = active_by_col[pos]
                if not blk["time_cols"] and "SAÍDA" not in txt.upper() and "SAIDA" not in txt.upper() and not re.search(r"\b\d{2}:\d{2}\b", txt):
                    if len(blk["origins"]) < 2:
                        blk["origins"].append((pos, txt))
                        has_origin_row = True
        if has_origin_row:
            continue

        # Detecta linha de cabeçalho "SAÍDA" | "VIA"
        is_saida_hdr = any(txt.upper() in ("SAÍDA", "SAIDA", "HORÁRIO", "HORARIO") for _, _, txt in expanded)
        if is_saida_hdr:
            for pos, cs, txt in expanded:
                if pos in active_by_col and txt.upper() in ("SAÍDA", "SAIDA", "HORÁRIO", "HORARIO"):
                    blk = active_by_col[pos]
                    if pos not in blk["time_cols"]:
                        blk["time_cols"].append(pos)
            continue

        # Extrai horários HH:MM das colunas ativas
        for pos, cs, txt in expanded:
            if pos not in active_by_col:
                continue
            m = re.match(r"^(\d{1,2}:\d{2})$", txt.strip())
            if not m:
                continue
            blk = active_by_col[pos]
            tstr_raw = m.group(1)
            hh, mm = [int(x) for x in tstr_raw.split(":")]
            if hh > 23 or mm > 59:
                continue
            tstr = f"{hh:02d}:{mm:02d}"
            mins = hh * 60 + mm
            # Determina qual coluna de sentido (0 ou 1)
            if blk["time_cols"]:
                if pos in blk["time_cols"]:
                    dir_slot = blk["time_cols"].index(pos)
                else:
                    continue
            else:
                rel = pos - blk["start_col"]
                dir_slot = 0 if rel < max(2, blk["col_width"] // 2) else 1
            dir_slot = min(dir_slot, 1)
            # Checa nota "VIA" na próxima célula se houver
            via_note = ""
            if blk["is_reforco"]:
                via_note = "Reforço"
            blk["deps"].setdefault(dir_slot, {})
            if tstr not in blk["deps"][dir_slot]:
                blk["deps"][dir_slot][tstr] = {"time": tstr, "minutes": mins, "duration": 45, "subline": via_note}

    # Consolida por (dir_slot) -> {util, sabado, domingo} e nomes de origem
    origin_names = {0: "", 1: ""}
    sched_by_slot = {0: {"util": {}, "sabado": {}, "domingo": {}}, 1: {"util": {}, "sabado": {}, "domingo": {}}}
    for blk in blocks:
        if not blk["is_reforco"]:
            for idx_o, (_, o_name) in enumerate(blk["origins"][:2]):
                if not origin_names[idx_o] and o_name:
                    origin_names[idx_o] = o_name
        dt = blk["day_type"]
        for slot_idx, dmap in blk["deps"].items():
            target = sched_by_slot[slot_idx][dt]
            for tstr, item in dmap.items():
                if tstr not in target:
                    target[tstr] = item
    return origin_names, sched_by_slot


def _parse_kml_route(kml_text: str):
    """Extrai LineStrings (shapes) e Points (paradas) de um KML do Google My Maps."""
    import xml.etree.ElementTree as ET
    root = ET.fromstring(kml_text)
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    shapes = []
    stops = []
    for pm in root.findall(".//k:Placemark", ns):
        pname = (pm.findtext("k:name", "", ns) or "").strip()
        ls = pm.find(".//k:LineString/k:coordinates", ns)
        if ls is not None and ls.text:
            pts = []
            for tok in ls.text.strip().split():
                parts = tok.split(",")
                if len(parts) >= 2:
                    try:
                        lon = float(parts[0])
                        lat = float(parts[1])
                        if -25 < lat < -14 and -52 < lon < -39:
                            pts.append([lat, lon])
                    except ValueError:
                        continue
            if len(pts) >= 2:
                shapes.append((pname, pts))
        pt = pm.find(".//k:Point/k:coordinates", ns)
        if pt is not None and pt.text:
            parts = pt.text.strip().split(",")
            if len(parts) >= 2:
                try:
                    lon = float(parts[0])
                    lat = float(parts[1])
                    if -25 < lat < -14 and -52 < lon < -39:
                        stops.append((pname or f"Parada {len(stops)+1}", lat, lon))
                except ValueError:
                    continue
    return shapes, stops


def _order_stops_along_shape(stops_raw, shape_pts, avg_dur: int = 45):
    """Ordena paradas projetando cada ponto ao vértice mais próximo do shape."""
    if not stops_raw:
        return []
    if shape_pts and len(shape_pts) >= 2:
        indexed = []
        n_sh = len(shape_pts)
        for sname, lat, lon in stops_raw:
            best_i = 0
            best_d2 = float("inf")
            for i, (slat, slon) in enumerate(shape_pts):
                d2 = (lat - slat) ** 2 + (lon - slon) ** 2
                if d2 < best_d2:
                    best_d2 = d2
                    best_i = i
            indexed.append((best_i, sname, lat, lon))
        indexed.sort(key=lambda x: x[0])
        out = []
        for seq_i, (sh_i, sname, lat, lon) in enumerate(indexed, start=1):
            off = int(round((sh_i / max(1, n_sh - 1)) * avg_dur))
            out.append({
                "seq": seq_i,
                "stop_name": sname,
                "street_name": clean_street_name(sname),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "time_offset_min": max(0, off),
            })
        return out
    out = []
    n = len(stops_raw)
    for seq_i, (sname, lat, lon) in enumerate(stops_raw, start=1):
        off = int(round((seq_i - 1) * avg_dur / max(1, n - 1)))
        out.append({
            "seq": seq_i,
            "stop_name": sname,
            "street_name": clean_street_name(sname),
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "time_offset_min": max(0, off),
        })
    return out


def build_divinopolis(force: bool = False):
    t0 = time.time()
    city_id = "divinopolis"
    agency_name = "SETTRANS / Consórcio TransOeste"
    portal_url = "http://www.consorciotransoeste.com.br/linhasehorarios.php"
    color = "4338CA"
    kml_cache_dir = os.path.join(CACHE_DIR, "divinopolis_kml")
    os.makedirs(kml_cache_dir, exist_ok=True)
    print(f"[{city_id}] Buscando lista oficial de linhas (Consórcio TransOeste)...")

    sched_index_html = _fetch_text_auto_charset(portal_url, timeout=20)
    sched_opts = []
    seen_vals = set()
    for val, lbl in re.findall(r'<option[^>]*value=["\']([^"\']+)["\'][^>]*>([^<]+)</option>', sched_index_html, re.IGNORECASE):
        val = val.strip()
        lbl = html.unescape(lbl).strip()
        if not val or val in seen_vals or "escolha" in lbl.lower():
            continue
        seen_vals.add(val)
        if " - " in lbl:
            code, name = lbl.split(" - ", 1)
        else:
            code, name = val, lbl
        sched_opts.append((val, code.strip(), name.strip()))

    if not sched_opts:
        raise RuntimeError("Nenhuma linha encontrada em consorciotransoeste.com.br/linhasehorarios.php.")

    # Mapa de itinerários -> ID no dropdown de itinerario.php
    itin_map = {}
    try:
        itin_index_html = _fetch_text_auto_charset("http://www.consorciotransoeste.com.br/itinerario.php", timeout=20)
        for iv, ilbl in re.findall(r'<option[^>]*value=["\']([^"\']+)["\'][^>]*>([^<]+)</option>', itin_index_html, re.IGNORECASE):
            ilbl_clean = html.unescape(ilbl).strip()
            m_code = re.search(r"LINHA\s+([0-9]+[A-Z]?)", ilbl_clean, re.IGNORECASE)
            if m_code:
                itin_map[_norm_div_code(m_code.group(1))] = iv.strip()
    except Exception as exc:
        print(f"  [{city_id}] aviso ao ler lista de itinerários: {exc}")

    def fetch_one(entry):
        val, code, name = entry
        table_html = ""
        # 1. Tenta caminho direto linha{val}.html
        try:
            table_html = _fetch_text_auto_charset(f"http://www.consorciotransoeste.com.br/linha{urllib.parse.quote(val)}.html", timeout=12)
        except Exception:
            pass
        # 2. Fallback: POST no formulário para descobrir <iframe src="...">
        if not table_html or "<tr" not in table_html.lower():
            try:
                post_html = _fetch_text_auto_charset(
                    portal_url,
                    data=urllib.parse.urlencode({"linhasel": val, "submit": "ok"}).encode("utf-8"),
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                    timeout=12,
                )
                m_ifr = re.search(r'<iframe[^>]+src=["\']([^"\']*\.html?)["\']', post_html, re.IGNORECASE)
                if m_ifr:
                    src = urllib.parse.urljoin(portal_url, m_ifr.group(1))
                    table_html = _fetch_text_auto_charset(src, timeout=12)
            except Exception:
                pass

        origin_names, sched_by_slot = ({0: "", 1: ""}, {0: {"util": {}, "sabado": {}, "domingo": {}}, 1: {"util": {}, "sabado": {}, "domingo": {}}})
        if table_html and "<tr" in table_html.lower():
            origin_names, sched_by_slot = _parse_transoeste_schedule_html(table_html)

        # Busca KML de itinerário/paradas se existir
        shapes, stops_raw = [], []
        itin_id = itin_map.get(_norm_div_code(code))
        if itin_id:
            kml_file = os.path.join(kml_cache_dir, f"{_norm_div_code(code)}.kml")
            kml_text = ""
            if not force and os.path.exists(kml_file) and os.path.getsize(kml_file) > 200:
                try:
                    with open(kml_file, "r", encoding="utf-8", errors="ignore") as f:
                        kml_text = f.read()
                except Exception:
                    kml_text = ""
            if not kml_text:
                try:
                    ipg = _fetch_text_auto_charset(f"http://www.consorciotransoeste.com.br/itinerario.php?linha={urllib.parse.quote(itin_id)}", timeout=12)
                    m_mid = re.search(r"maps/d/embed\?mid=([A-Za-z0-9_-]+)", ipg)
                    if m_mid:
                        mid = m_mid.group(1)
                        kml_text = _fetch_text_auto_charset(f"https://www.google.com/maps/d/kml?mid={mid}&forcekml=1", timeout=15)
                        if "<kml" in kml_text.lower():
                            with open(kml_file, "w", encoding="utf-8") as f:
                                f.write(kml_text)
                except Exception:
                    kml_text = ""
            if kml_text and "<kml" in kml_text.lower():
                try:
                    shapes, stops_raw = _parse_kml_route(kml_text)
                except Exception:
                    shapes, stops_raw = [], []
        return code, name, origin_names, sched_by_slot, shapes, stops_raw

    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(fetch_one, e) for e in sched_opts]
        for fut in concurrent.futures.as_completed(futs):
            try:
                results.append(fut.result())
            except Exception as exc:
                print(f"  [{city_id}] falha em linha: {exc}")

    results.sort(key=lambda x: natural_route_sort_key(x[0]))
    tmp_dir = prepare_city_dir(city_id)
    lines_list = []
    seen_codes = set()
    total_bytes = 0
    total_departures = 0
    dirs_index_list = []
    stops_by_coord = {}

    for short_name, long_name, origin_names, sched_by_slot, shapes, stops_raw in results:
        safe_code = safe_filename(short_name)
        if not safe_code or safe_code in seen_codes:
            continue
        dep_total = sum(
            len(sched_by_slot[s][dt])
            for s in (0, 1)
            for dt in ("util", "sabado", "domingo")
        )
        if dep_total == 0:
            continue
        seen_codes.add(safe_code)

        # Determina os 2 sentidos (Ida e Volta) a partir dos nomes das origens ou do nome da linha
        parts = [p.strip() for p in re.split(r"\s*/\s*", long_name) if p.strip()]
        o0 = origin_names.get(0) or (parts[0] if len(parts) >= 1 else long_name)
        o1 = origin_names.get(1) or (parts[1] if len(parts) >= 2 else "")

        active_slots = [s for s in (0, 1) if sum(len(sched_by_slot[s][dt]) for dt in ("util", "sabado", "domingo")) > 0]
        directions = []
        schedules = {}
        itineraries = {}

        for out_idx, s in enumerate(active_slots):
            dkey = f"{city_id}_{safe_code}_{s}"
            if s == 0:
                dir_name = f"Saída {o0}" + (f" → {o1}" if o1 else "")
            else:
                dir_name = f"Saída {o1 or o0}" + (f" → {o0}" if o1 else "")

            shape_raw = []
            if shapes:
                if s < len(shapes):
                    shape_raw = shapes[s][1]
                else:
                    shape_raw = shapes[0][1]
            shape = cap_shape(shape_raw)
            avg_dur = 45
            stops_out = _order_stops_along_shape(stops_raw, shape, avg_dur=avg_dur)
            streets = []
            for st in stops_out:
                sn = st["street_name"]
                if sn and (not streets or streets[-1].lower() != sn.lower()):
                    streets.append(sn)

            bounds = None
            if shape:
                lats = [p[0] for p in shape]
                lons = [p[1] for p in shape]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]
            elif stops_out:
                lats = [st["lat"] for st in stops_out]
                lons = [st["lon"] for st in stops_out]
                bounds = [[min(lats), min(lons)], [max(lats), max(lons)]]

            is_rt, ret_seq, ret_name, ret_off = detect_round_trip(stops_out) if stops_out else (0, 0, "", 0)
            gmaps = build_google_maps_urls(stops_out, shape)
            mode_label = "Principal" if len(active_slots) == 1 else f"Sentido {out_idx + 1}"

            dir_obj = {
                "direction_key": dkey,
                "direction_id": s,
                "direction_name": dir_name,
                "headsign": dir_name,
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

            sched_dir = {}
            for dt in ("util", "sabado", "domingo"):
                items = list(sched_by_slot[s][dt].values())
                items.sort(key=lambda x: x["minutes"])
                sched_dir[dt] = items
                total_departures += len(items)
            schedules[dkey] = sched_dir

            itineraries[dkey] = {
                "route_short_name": short_name,
                "route_long_name": long_name,
                "direction": {
                    "direction_key": dkey,
                    "direction_name": dir_name,
                    "headsign": dir_name,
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

            if stops_out:
                didx = len(dirs_index_list)
                dirs_index_list.append([
                    short_name,
                    long_name,
                    dkey,
                    dir_name,
                    mode_label,
                    "paradora",
                    int(is_rt or 0),
                    int(ret_seq or 0),
                    int(ret_off or 0),
                    color,
                    0,
                ])
                for st_out in stops_out:
                    sid = f"{st_out['lat']:.5f},{st_out['lon']:.5f}"
                    entry = stops_by_coord.get(sid)
                    if entry is None:
                        entry = [st_out["lat"], st_out["lon"], st_out["stop_name"], []]
                        stops_by_coord[sid] = entry
                    entry[3].append([didx, st_out["seq"], st_out["time_offset_min"]])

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
        total_bytes += write_json(os.path.join(tmp_dir, "lines", f"{safe_code}.json"), line_payload)
        lines_list.append({
            "short_name": short_name,
            "long_name": long_name,
            "is_suplementar": 0,
            "fare": 0.0,
            "color": color,
        })

    if not lines_list:
        raise RuntimeError("Nenhuma linha válida extraída para Divinópolis.")

    feed_version = datetime.date.today().strftime("%Y%m%d")
    write_json(os.path.join(tmp_dir, "lines.json"), {"count": len(lines_list), "lines": lines_list})
    stops_bytes = write_json(
        os.path.join(tmp_dir, "stops_index.json"),
        {"d": dirs_index_list, "s": list(stops_by_coord.values())},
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
                "stops_count": len(stops_by_coord),
                "agency_name": agency_name,
            },
        },
    )
    export_city_explore(city_id, tmp_dir)
    export_city_news(city_id, tmp_dir)
    commit_city_dir(city_id, tmp_dir)
    print(
        f"[{city_id}] OK em {time.time() - t0:.1f}s: {len(lines_list)} linhas "
        f"({total_bytes / (1024*1024):.2f} MB) | {len(stops_by_coord)} paradas "
        f"(stops_index {stops_bytes / 1024:.0f} KB) | {total_departures} horários | v{feed_version}"
    )


def main():
    parser = argparse.ArgumentParser(description="Sincroniza e exporta cidades mineiras (Meu Busão v2.3).")
    parser.add_argument(
        "--city",
        help="Executar apenas uma cidade/região (contagem, juizdefora, betim, montesclaros, uberaba, governadorvaladares, divinopolis, setelagoas, ipatinga, rmbh).",
    )
    parser.add_argument("--force", action="store_true", help="Ignorar cache local de ZIPs GTFS/KML.")
    args = parser.parse_args()

    all_cities = [
        "contagem",
        "juizdefora",
        "uberlandia",
        "betim",
        "montesclaros",
        "uberaba",
        "governadorvaladares",
        "divinopolis",
        "setelagoas",
        "ipatinga",
        "rmbh",
    ]
    targets = [args.city.strip().lower()] if args.city else all_cities
    os.makedirs(DIST_CITIES_DIR, exist_ok=True)

    failed = []
    for cid in targets:
        try:
            if cid in GTFS_CITIES:
                build_gtfs_city(cid, GTFS_CITIES[cid], force=args.force)
            elif cid in BUS2YOU_CITIES:
                build_bus2you_city(cid, BUS2YOU_CITIES[cid], force=args.force)
            elif cid == "divinopolis":
                build_divinopolis(force=args.force)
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
