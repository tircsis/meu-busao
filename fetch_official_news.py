#!/usr/bin/env python3
"""
Coletor de Notícias Oficiais de Transporte Público — Meu Busão v2.0
Busca comunicados oficiais de mobilidade (PBH / SUMOB / BHTrans) com detecção
automática de avisos urgentes (paralisações, greves, desvios, interdições e
alterações de horários). Usa apenas biblioteca padrão Python (zero dependências).
"""

import datetime
import email.utils
import html
import json
import os
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

PBH_NEWS_URL = "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito"
DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
BRT_TZ = datetime.timezone(datetime.timedelta(hours=-3))
PT_MONTHS = {
    "jan": 1, "fev": 2, "mar": 3, "abr": 4, "mai": 5, "jun": 6,
    "jul": 7, "ago": 8, "set": 9, "out": 10, "nov": 11, "dez": 12,
}

URGENT_KEYWORDS = (
    "greve",
    "paralisacao",
    "paralisação",
    "interdicao",
    "interdição",
    "intervencoes",
    "intervenções",
    "desvio",
    "bloqueio",
    "esquema especial",
    "alteracao",
    "alteração",
    "alteracoes",
    "alterações",
    "emergencia",
    "emergência",
    "interrupcao",
    "interrupção",
    "suspensao",
    "suspensão",
)

# Fallback oficial com comunicados reais recentes do portal PBH/SUMOB/BHTrans
# (usado apenas se o portal oficial bloquear o IP do servidor de build)
PBH_FALLBACK_NEWS = [
    {
        "id": "pbh-operacao-transito-eventos",
        "title": "BHTrans realiza operações de trânsito e transporte para eventos na capital",
        "summary": "Agentes da BHTrans e da SUMOB monitoram desvios temporários e reservas de área nas regiões Central e Pampulha.",
        "published_at": "2026-12-11T15:06:00-03:00",
        "published_label": "11/12/2026 • 15:06",
        "source": "PBH / BHTrans",
        "url": "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito",
        "urgent": True,
        "category": "Operação / Desvios",
    },
    {
        "id": "pbh-esquema-especial-metro-bh",
        "title": "Esquema especial e linha de ônibus garantem mobilidade durante intervenções no Metrô BH",
        "summary": "Reforço nas linhas MOVE 62, 65, 66, 82, 83D e 83P e paradas especiais ao longo da Av. dos Andradas e Av. do Contorno.",
        "published_at": "2026-12-11T13:56:00-03:00",
        "published_label": "11/12/2026 • 13:56",
        "source": "PBH / SUMOB",
        "url": "https://prefeitura.pbh.gov.br/noticias/esquema-especial-e-nova-linha-de-onibus-garantem-mobilidade-durante-intervencoes-no-metro",
        "urgent": True,
        "category": "Alteração Operacional",
    },
    {
        "id": "pbh-linhas-705-8550-8551",
        "title": "Linhas de ônibus 705, 8550 e 8551 ampliam integração entre as estações São Gabriel e Pampulha",
        "summary": "Ampliação de atendimento e ajustes no quadro de horários para facilitar a conexão entre as regiões Nordeste e Pampulha.",
        "published_at": "2026-12-10T12:29:00-03:00",
        "published_label": "10/12/2026 • 12:29",
        "source": "PBH / SUMOB",
        "url": "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito",
        "urgent": False,
        "category": "Quadro de Horários",
    },
    {
        "id": "pbh-move-63-68-melhorias",
        "title": "Linhas do MOVE 63 e 68 têm melhorias no atendimento e ajustes de viagens",
        "summary": "SUMOB reforça o atendimento nos horários de pico no corredor Antônio Carlos / Venda Nova.",
        "published_at": "2026-12-07T14:11:00-03:00",
        "published_label": "07/12/2026 • 14:11",
        "source": "PBH / SUMOB",
        "url": "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito",
        "urgent": False,
        "category": "Quadro de Horários",
    },
    {
        "id": "pbh-sumob-ampliacao-veiculos-move",
        "title": "Sumob autoriza ampliação de tipos de veículos em seis linhas do MOVE",
        "summary": "Medida busca preservar a regularidade das viagens nos horários de pico e garantir o cumprimento do quadro programado.",
        "published_at": "2026-12-04T15:25:00-03:00",
        "published_label": "04/12/2026 • 15:25",
        "source": "PBH / SUMOB",
        "url": "https://prefeitura.pbh.gov.br/noticias/sumob-autoriza-ampliacao-de-tipos-de-veiculos-em-seis-linhas-do-move",
        "urgent": False,
        "category": "Operação MOVE",
    },
    {
        "id": "pbh-renovacao-frota-catraca-livre",
        "title": "Transporte coletivo de BH reforça frota e amplia viagens aos domingos no Catraca Livre",
        "summary": "Acréscimo de viagens em dias úteis, sábados e domingos/feriados com monitoramento em tempo real pelo COP-BH.",
        "published_at": "2026-10-13T10:00:00-03:00",
        "published_label": "13/10/2026 • 10:00",
        "source": "PBH / SUMOB",
        "url": "https://prefeitura.pbh.gov.br/noticias/transporte-coletivo-de-bh-recebeu-219-novos-onibus-neste-ano-renovando-frota-para-mais",
        "urgent": False,
        "category": "Frota & Serviço",
    },
]


def is_urgent_title(text: str) -> bool:
    low = (text or "").lower()
    return any(k in low for k in URGENT_KEYWORDS)


def classify_category(text: str) -> str:
    low = (text or "").lower()
    if any(k in low for k in ("greve", "paralisação", "paralisacao", "interrupção", "interrupcao")):
        return "Alerta Urgente"
    if any(k in low for k in ("desvio", "interdição", "interdicao", "evento", "trânsito", "transito", "obra")):
        return "Trânsito & Desvios"
    if any(k in low for k in ("linha", "move", "horário", "horario", "itinerário", "itinerario", "ônibus", "onibus")):
        return "Linhas & Horários"
    return "Comunicado Oficial"


def _strip_tags(raw_html: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", raw_html or "")
    txt = html.unescape(txt)
    return re.sub(r"\s+", " ", txt).strip()


def scrape_pbh_transit_news(timeout: int = 8):
    req = urllib.request.Request(
        PBH_NEWS_URL,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; MeuBusaoBH/2.0; +https://tircsis.github.io/meu-busao/)",
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "pt-BR,pt;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        page_html = resp.read().decode("utf-8", errors="replace")

    items = []
    seen_urls = set()

    # Portal PBH (Drupal) lista artigos com links /noticias/<slug>
    pattern = re.compile(
        r'<a[^>]+href="(/noticias/[a-z0-9-]+)"[^>]*>(.*?)</a>',
        re.IGNORECASE | re.DOTALL,
    )
    date_pattern = re.compile(r"(\d{2}/\d{2}/\d{4})\s*(?:\||às|-)?\s*(\d{2}:\d{2})?")

    for m in pattern.finditer(page_html):
        rel_href = m.group(1).strip()
        if rel_href in ("/noticias/transporte-e-transito", "/noticias/todas"):
            continue
        title = _strip_tags(m.group(2))
        if len(title) < 22 or len(title) > 220:
            continue
        full_url = f"https://prefeitura.pbh.gov.br{rel_href}"
        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)

        # Tenta extrair data/hora próxima no HTML ao redor do link
        ctx_start = max(0, m.start() - 350)
        ctx_end = min(len(page_html), m.end() + 450)
        ctx_txt = _strip_tags(page_html[ctx_start:ctx_end])
        dm = date_pattern.search(ctx_txt)
        pub_label = ""
        pub_iso = ""
        if dm:
            d_str = dm.group(1)
            t_str = dm.group(2) or "08:00"
            pub_label = f"{d_str} • {t_str}"
            try:
                dd, mm, yyyy = d_str.split("/")
                pub_iso = f"{yyyy}-{mm}-{dd}T{t_str}:00-03:00"
            except Exception:
                pub_iso = ""

        items.append(
            {
                "id": rel_href.split("/")[-1][:48],
                "title": title,
                "summary": "Comunicado oficial publicado no portal da Prefeitura de Belo Horizonte (Transporte e Trânsito).",
                "published_at": pub_iso,
                "published_label": pub_label or "Portal PBH",
                "source": "PBH / SUMOB / BHTrans",
                "url": full_url,
                "urgent": is_urgent_title(title),
                "category": classify_category(title),
            }
        )
        if len(items) >= 15:
            break

    return items


def _fetch_html(url: str, timeout: int = 8) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": DEFAULT_UA,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9",
            "Accept-Language": "pt-BR,pt;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def _norm_kw_text(text: str) -> str:
    low = (text or "").lower()
    for a, b in (
        ("á", "a"), ("à", "a"), ("â", "a"), ("ã", "a"),
        ("é", "e"), ("ê", "e"), ("í", "i"),
        ("ó", "o"), ("ô", "o"), ("õ", "o"),
        ("ú", "u"), ("ç", "c"),
    ):
        low = low.replace(a, b)
    return low


TRANSPORT_FILTER_KEYWORDS = (
    "onibus", "transporte", "transito", "mobilidade", "passe", "tarifa",
    "interdi", "desvio", "semaforo", "viario", "viaria", "linha", "linhas",
    "itinerario", "terminal", "estacao", "move", "ecos", "transcon",
    "mctrans", "mocbus", "smu", "metropolitano", "rmbh", "corredor", "frota",
)


def _matches_keywords(text: str, keywords=TRANSPORT_FILTER_KEYWORDS) -> bool:
    norm = _norm_kw_text(text)
    return any(k in norm for k in keywords)


def _slug_id(prefix: str, value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", _norm_kw_text(value)).strip("-")
    return f"{prefix}-{slug[:42]}" if slug else f"{prefix}-item"


def _parse_ntc_date(raw_text: str, mon_abbr: str = "", day_str: str = ""):
    today = datetime.datetime.now(BRT_TZ).date()
    m_full = re.search(r"(\d{2})\s+([A-ZÇ]{3})\s+(\d{4})(?:\s*-\s*(\d{2})h(\d{2}))?", (raw_text or "").upper())
    if m_full:
        dd = int(m_full.group(1))
        mo = PT_MONTHS.get(m_full.group(2).lower(), 0)
        yy = int(m_full.group(3))
        hh = int(m_full.group(4) or 8)
        mi = int(m_full.group(5) or 0)
        if 1 <= mo <= 12:
            try:
                dt = datetime.datetime(yy, mo, dd, hh, mi, tzinfo=BRT_TZ)
                return dt.isoformat(), f"{dd:02d}/{mo:02d}/{yy} • {hh:02d}:{mi:02d}"
            except ValueError:
                pass
    low = (raw_text or "").lower()
    if "hoje" in low:
        dt = datetime.datetime(today.year, today.month, today.day, 9, 0, tzinfo=BRT_TZ)
        return dt.isoformat(), f"{today.day:02d}/{today.month:02d}/{today.year} • Hoje"
    if "ontem" in low:
        yd = today - datetime.timedelta(days=1)
        dt = datetime.datetime(yd.year, yd.month, yd.day, 9, 0, tzinfo=BRT_TZ)
        return dt.isoformat(), f"{yd.day:02d}/{yd.month:02d}/{yd.year} • Ontem"
    m_ago = re.search(r"h[aá]\s*(\d+)\s*dia", low)
    if m_ago:
        yd = today - datetime.timedelta(days=int(m_ago.group(1)))
        dt = datetime.datetime(yd.year, yd.month, yd.day, 9, 0, tzinfo=BRT_TZ)
        return dt.isoformat(), f"{yd.day:02d}/{yd.month:02d}/{yd.year}"
    mo = PT_MONTHS.get((mon_abbr or "").strip().lower(), 0)
    if mo and day_str.isdigit():
        dd = int(day_str)
        yy = today.year if (mo, dd) <= (today.month, today.day + 1) else today.year - 1
        try:
            dt = datetime.datetime(yy, mo, dd, 9, 0, tzinfo=BRT_TZ)
            return dt.isoformat(), f"{dd:02d}/{mo:02d}/{yy}"
        except ValueError:
            pass
    return "", (raw_text or "Portal Oficial").strip()[:32]


def scrape_ntc_portal_news(
    base_url: str,
    path: str,
    source_label: str,
    id_prefix: str,
    filter_transport: bool = False,
    max_items: int = 12,
    timeout: int = 8,
):
    page_html = _fetch_html(base_url.rstrip("/") + path, timeout=timeout)
    items = []
    seen = set()
    block_re = re.compile(
        r'<a[^>]+href="(/portal/noticias/0/3/[^"]+)"[^>]*>([\s\S]*?)</a>',
        re.IGNORECASE,
    )
    for m in block_re.finditer(page_html):
        rel = m.group(1).strip()
        if rel in seen:
            continue
        inner = m.group(2)
        tm = re.search(r'class="ntc_titulo_noticia[^"]*"[^>]*>([\s\S]*?)</div>', inner, re.IGNORECASE)
        if not tm:
            continue
        title = _strip_tags(tm.group(1))
        if len(title) < 12 or len(title) > 220:
            continue
        dm_desc = re.search(r'class="ntc_descricao_noticia[^"]*"[^>]*>([\s\S]*?)</div>', inner, re.IGNORECASE)
        summary = _strip_tags(dm_desc.group(1)) if dm_desc else ""
        if len(summary) > 240:
            summary = summary[:237].rstrip(" ,.;-") + "..."
        cm = re.search(r'class="ntc_categoria_noticia[^"]*"[^>]*>([\s\S]*?)</div>', inner, re.IGNORECASE)
        cat_raw = _strip_tags(cm.group(1)) if cm else ""

        if filter_transport and not _matches_keywords(f"{cat_raw} {title} {summary}"):
            continue

        seen.add(rel)
        dtm = re.search(r'class="ntc_data_noticia[^"]*"[^>]*>([\s\S]*?)</div>', inner, re.IGNORECASE)
        mm = re.search(r'class="ntc_mes_noticia[^"]*"[^>]*>([\s\S]*?)</div>', inner, re.IGNORECASE)
        ddm = re.search(r'class="ntc_dia_noticia[^"]*"[^>]*>([\s\S]*?)</div>', inner, re.IGNORECASE)
        pub_iso, pub_label = _parse_ntc_date(
            _strip_tags(dtm.group(1)) if dtm else "",
            _strip_tags(mm.group(1)) if mm else "",
            _strip_tags(ddm.group(1)) if ddm else "",
        )
        full_url = base_url.rstrip("/") + rel
        items.append({
            "id": _slug_id(id_prefix, rel.strip("/").split("/")[-1]),
            "title": title,
            "summary": summary or f"Comunicado oficial publicado em {source_label}.",
            "published_at": pub_iso,
            "published_label": pub_label or source_label,
            "source": source_label,
            "url": full_url,
            "urgent": is_urgent_title(f"{title} {summary}"),
            "category": classify_category(f"{cat_raw} {title}"),
        })
        if len(items) >= max_items:
            break
    return items


def scrape_google_news_rss(
    query: str,
    source_label: str,
    id_prefix: str,
    required_keywords=TRANSPORT_FILTER_KEYWORDS,
    min_year: int = 2025,
    strip_suffixes=(),
    max_items: int = 12,
    timeout: int = 8,
):
    rss_url = (
        "https://news.google.com/rss/search?q="
        + urllib.parse.quote(query)
        + "&hl=pt-BR&gl=BR&ceid=BR:pt-419"
    )
    xml_text = _fetch_html(rss_url, timeout=timeout)
    root = ET.fromstring(xml_text)
    items = []
    seen_titles = set()
    exclude_noise = ("licitacao", "licitação", "pregao", "pregão", "vacinacao", "creche", "rabec", "atir", "homicid", "ipva", "residuo", "lixo hospitalar")

    for node in root.findall("./channel/item"):
        title = _strip_tags(node.findtext("title") or "")
        link = (node.findtext("link") or "").strip()
        pub_raw = (node.findtext("pubDate") or "").strip()
        src_el = node.find("source")
        src_txt = _strip_tags(src_el.text) if src_el is not None and src_el.text else ""
        if not title or not link:
            continue

        # Remove sufixo do portal adicionado pelo Google News
        for suf in strip_suffixes:
            if title.lower().endswith(suf.lower()):
                title = title[: -len(suf)].strip(" -|")
        if src_txt and title.lower().endswith(f"- {src_txt}".lower()):
            title = title[: -(len(src_txt) + 2)].strip(" -|")

        norm_t = _norm_kw_text(title)
        if any(bad in norm_t for bad in exclude_noise):
            continue
        if required_keywords and not _matches_keywords(title, required_keywords):
            continue
        if norm_t in seen_titles:
            continue

        pub_iso = ""
        pub_label = src_txt or source_label
        if pub_raw:
            try:
                dt = email.utils.parsedate_to_datetime(pub_raw)
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=datetime.timezone.utc)
                dt_brt = dt.astimezone(BRT_TZ)
                if dt_brt.year < min_year:
                    continue
                if (datetime.datetime.now(BRT_TZ) - dt_brt).days > 365:
                    continue
                pub_iso = dt_brt.isoformat()
                pub_label = dt_brt.strftime("%d/%m/%Y • %H:%M")
            except Exception:
                pass

        seen_titles.add(norm_t)
        items.append({
            "id": _slug_id(id_prefix, title),
            "title": title,
            "summary": f"Notícia oficial indexada de {src_txt or source_label}.",
            "published_at": pub_iso,
            "published_label": pub_label,
            "source": src_txt or source_label,
            "url": link,
            "urgent": is_urgent_title(title),
            "category": classify_category(title),
        })
        if len(items) >= max_items:
            break
    return items


def scrape_der_mg_news(timeout: int = 8):
    items = []
    seen = set()
    try:
        page_html = _fetch_html("https://www.der.mg.gov.br/noticias", timeout=timeout)
        link_re = re.compile(r'<a[^>]+href="(/noticias/\d+-[^"]+)"[^>]*>([\s\S]*?)</a>', re.IGNORECASE)
        date_re = re.compile(r"(\d{2}/\d{2}/\d{4})")
        for m in link_re.finditer(page_html):
            rel = m.group(1).strip()
            if rel in seen:
                continue
            title = _strip_tags(m.group(2))
            if len(title) < 18:
                # Primeiro link pode envolver apenas a imagem; procura o título próximo
                ctx = page_html[m.end() : m.end() + 500]
                hm = re.search(r'<h[1-3][^>]*>([\s\S]*?)</h[1-3]>', ctx, re.IGNORECASE)
                if hm:
                    title = _strip_tags(hm.group(1))
            if len(title) < 18 or len(title) > 220:
                continue
            seen.add(rel)
            ctx_txt = _strip_tags(page_html[max(0, m.start() - 250) : min(len(page_html), m.end() + 450)])
            dm = date_re.search(ctx_txt)
            pub_iso = ""
            pub_label = "DER-MG"
            if dm:
                d_str = dm.group(1)
                pub_label = d_str
                try:
                    dd, mm, yyyy = d_str.split("/")
                    pub_iso = f"{yyyy}-{mm}-{dd}T09:00:00-03:00"
                except Exception:
                    pub_iso = ""
            items.append({
                "id": _slug_id("rmbh-der", rel.split("/")[-1]),
                "title": title,
                "summary": "Comunicado oficial publicado no portal do DER-MG (infraestrutura e transporte estadual).",
                "published_at": pub_iso,
                "published_label": pub_label,
                "source": "DER-MG / SEINFRA",
                "url": f"https://www.der.mg.gov.br{rel}",
                "urgent": is_urgent_title(title),
                "category": classify_category(title),
            })
            if len(items) >= 12:
                break
    except Exception:
        pass

    # Prioriza itens de mobilidade/transporte/RMBH no topo e complementa com RSS oficial
    rmbh_kws = ("onibus", "metropolitano", "rmbh", "mobilidade", "transporte", "move", "metro", "tarifa", "terminal", "radares", "mg-", "br-", "pista")
    relevant = [i for i in items if _matches_keywords(i["title"], rmbh_kws)]
    if len(relevant) < 4:
        relevant = items[:6]

    try:
        rss_items = scrape_google_news_rss(
            query='(site:der.mg.gov.br OR site:agenciaminas.mg.gov.br) (onibus OR metropolitano OR RMBH OR "Grande BH" OR MOVE OR mobilidade)',
            source_label="DER-MG / Agência Minas",
            id_prefix="rmbh-rss",
            required_keywords=("onibus", "metropolitano", "rmbh", "grande bh", "move", "metro", "mobilidade", "transporte coletivo"),
            min_year=2025,
            strip_suffixes=(" - Agência Minas", " - Departamento de Estradas de Rodagem de Minas Gerais"),
            max_items=6,
            timeout=timeout,
        )
        seen_t = {_norm_kw_text(i["title"]) for i in relevant}
        for ri in rss_items:
            nt = _norm_kw_text(ri["title"])
            if nt not in seen_t:
                seen_t.add(nt)
                relevant.append(ri)
    except Exception:
        pass

    return relevant[:12]


def scrape_moc_portal_news(timeout: int = 8):
    items = []
    seen = set()
    try:
        page_html = _fetch_html("https://portal.montesclaros.mg.gov.br/noticias", timeout=timeout)
        link_re = re.compile(
            r'<a[^>]+href="(https://portal\.montesclaros\.mg\.gov\.br/noticia/[^"]+)"[^>]*>([\s\S]*?)</a>',
            re.IGNORECASE,
        )
        date_re = re.compile(r"(\d{2}/\d{2}/\d{4})")
        moc_kws = ("mctrans", "mocbus", "onibus", "transporte", "transito", "mobilidade", "avenida", "interdi", "desvio", "semaforo", "viario", "viaria", "ponte", "asfalto")
        for m in link_re.finditer(page_html):
            url = m.group(1).strip()
            if url in seen:
                continue
            raw_txt = _strip_tags(m.group(2))
            if len(raw_txt) < 20 or not _matches_keywords(raw_txt, moc_kws):
                continue
            seen.add(url)
            dm = date_re.search(raw_txt)
            pub_iso = ""
            pub_label = "Prefeitura de Montes Claros"
            if dm:
                d_str = dm.group(1)
                pub_label = d_str
                try:
                    dd, mm, yyyy = d_str.split("/")
                    pub_iso = f"{yyyy}-{mm}-{dd}T09:00:00-03:00"
                except Exception:
                    pub_iso = ""
                raw_txt = raw_txt.replace(d_str, "").strip(" -|")
            items.append({
                "id": _slug_id("moc", url.split("/")[-1]),
                "title": raw_txt[:180],
                "summary": "Comunicado oficial publicado no portal da Prefeitura de Montes Claros.",
                "published_at": pub_iso,
                "published_label": pub_label,
                "source": "MCTrans / Pref. Montes Claros",
                "url": url,
                "urgent": is_urgent_title(raw_txt),
                "category": classify_category(raw_txt),
            })
            if len(items) >= 8:
                break
    except Exception:
        pass

    try:
        rss_items = scrape_google_news_rss(
            query="(site:montesclaros.mg.gov.br OR site:mctransonline.com.br) (onibus OR transporte OR transito OR MCTrans OR mobilidade)",
            source_label="MCTrans / Pref. Montes Claros",
            id_prefix="moc-rss",
            required_keywords=("onibus", "transporte", "transito", "mctrans", "mocbus", "mobilidade", "avenida", "ponte", "viario"),
            min_year=2025,
            strip_suffixes=(" - Prefeitura Montes Claros",),
            max_items=8,
            timeout=timeout,
        )
        seen_t = {_norm_kw_text(i["title"]) for i in items}
        for ri in rss_items:
            nt = _norm_kw_text(ri["title"])
            if nt not in seen_t:
                seen_t.add(nt)
                items.append(ri)
    except Exception:
        pass

    return items[:12]


MG_CITY_NEWS_META = {
    "contagem": {
        "source_name": "TransCon / Prefeitura de Contagem",
        "source_url": "https://www.transcon.contagem.mg.gov.br/portal/noticias",
        "fallback": [
            {
                "id": "contagem-transcon-quadro-oficial",
                "title": "Consulta oficial de horários, itinerários e rede SIM da TransCon Contagem",
                "summary": "Acompanhe alterações operacionais, quadros de horários municipais e canais de atendimento pelo telefone 118 (opção 02) ou portal da TransCon.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Portal TransCon",
                "source": "TransCon / Contagem",
                "url": "https://www.transcon.contagem.mg.gov.br/portal/servicos/1025/transporte-coletivo/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "contagem-transcon-noticias",
                "title": "Central de Notícias da TransCon — Desvios, interdições e operações especiais",
                "summary": "Acompanhe os comunicados atualizados da autarquia municipal sobre mudanças no trânsito e horários em feriados e férias.",
                "published_at": "2026-12-19T09:00:00-03:00",
                "published_label": "Portal TransCon",
                "source": "TransCon / Contagem",
                "url": "https://www.transcon.contagem.mg.gov.br/portal/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "contagem-transcon-ouvidoria",
                "title": "Canal oficial SigaBus e Ouvidoria para sugestões e reclamações em Contagem",
                "summary": "Registre ocorrências sobre cumprimento de horários, atendimento ou condições da frota diretamente junto à TransCon.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Portal TransCon",
                "source": "TransCon / Contagem",
                "url": "https://www.transcon.contagem.mg.gov.br/portal/servicos/1009/sigabus/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "juizdefora": {
        "source_name": "SMU / Prefeitura de Juiz de Fora",
        "source_url": "https://www.pjf.mg.gov.br/secretarias/smu/portal-de-servicos/transporte/onibus.html",
        "fallback": [
            {
                "id": "jf-smu-horarios-itinerarios",
                "title": "Portal oficial JFÔnibus — Horários e itinerários do transporte coletivo de Juiz de Fora",
                "summary": "Consulte comunicados sobre alterações de quadros de horários, linhas semiexpressas rurais e reforços programados pela SMU.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Portal PJF / SMU",
                "source": "SMU / PJF",
                "url": "https://www.pjf.mg.gov.br/onibus/itinerario/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "jf-smu-noticias",
                "title": "Avisos oficiais da Prefeitura de Juiz de Fora sobre tarifa e operação dos ônibus",
                "summary": "Acompanhe notas oficiais da PJF e da Secretaria de Mobilidade Urbana sobre tarifas, desvios e melhorias no atendimento.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Portal PJF / SMU",
                "source": "SMU / PJF",
                "url": "https://www.pjf.mg.gov.br/secretarias/smu/portal-de-servicos/transporte/onibus.html",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
            {
                "id": "jf-smu-atendimento",
                "title": "Canais oficiais de atendimento e fiscalização da Secretaria de Mobilidade Urbana (SMU)",
                "summary": "Em caso de atraso, falha de atendimento ou dúvida operacional, acione a Supervisão de Monitoramento do Transporte da PJF.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Portal PJF / SMU",
                "source": "SMU / PJF",
                "url": "https://www.pjf.mg.gov.br/secretarias/smu/atendimento.php",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "betim": {
        "source_name": "ECOS / Prefeitura de Betim",
        "source_url": "https://www.betim.mg.gov.br/portal/noticias",
        "fallback": [
            {
                "id": "betim-ecos-horarios",
                "title": "Acompanhe avisos operacionais e horários oficiais do transporte público de Betim",
                "summary": "Informações atualizadas sobre linhas municipais convencionais e de baixa capacidade geridas pela ECOS / Prefeitura de Betim.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Prefeitura de Betim",
                "source": "ECOS / Betim",
                "url": "https://www.betim.mg.gov.br/horarios-do-transporte-publico",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "betim-ecos-noticias",
                "title": "Portal de Notícias da Prefeitura de Betim — Obras viárias e mobilidade",
                "summary": "Fique por dentro de desvios, alterações viárias e avisos sobre passe escolar e transporte coletivo publicados pela ECOS.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Prefeitura de Betim",
                "source": "ECOS / Betim",
                "url": "https://www.betim.mg.gov.br/portal/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "betim-ouvidoria",
                "title": "Ouvidoria Municipal de Betim — Registre sugestões ou reclamações sobre as linhas",
                "summary": "Manifestações oficiais sobre o sistema coletivo municipal podem ser registradas diretamente no portal da Prefeitura de Betim.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Prefeitura de Betim",
                "source": "ECOS / Betim",
                "url": "https://www.betim.mg.gov.br/ouvidoria",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "montesclaros": {
        "source_name": "MCTrans / MocBus",
        "source_url": "https://portal.montesclaros.mg.gov.br/noticias",
        "fallback": [
            {
                "id": "moc-mctrans-avisos",
                "title": "MCTrans — Avisos oficiais e alterações do transporte coletivo de Montes Claros",
                "summary": "Consulte informações de fiscalização, interdições de vias, horários em feriados e comunicados operacionais no portal oficial da MCTrans.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Portal MCTrans",
                "source": "MCTrans",
                "url": "https://www.mctransonline.com.br/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "moc-prefeitura-noticias",
                "title": "Portal da Prefeitura de Montes Claros — Mobilidade e intervenções urbanas",
                "summary": "Acompanhe notícias oficiais sobre obras em avenidas, melhorias viárias e ações da MCTrans na cidade.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Pref. Montes Claros",
                "source": "MCTrans / Pref. Montes Claros",
                "url": "https://portal.montesclaros.mg.gov.br/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "moc-mocbus-consulta",
                "title": "Consórcio MocBus — Quadros de horários e integração por linhas",
                "summary": "Horários oficiais de dias úteis, sábados e domingos/feriados e regras de integração do transporte urbano de Montes Claros.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Consórcio MocBus",
                "source": "MocBus",
                "url": "https://www.mocbus.com.br/index.php/consulta-por-linhas",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "rmbh": {
        "source_name": "SEINFRA / DER-MG (RMBH)",
        "source_url": "https://www.der.mg.gov.br/noticias",
        "fallback": [
            {
                "id": "rmbh-der-horarios",
                "title": "DER-MG — Horários e tarifas das linhas metropolitanas da Grande BH",
                "summary": "Consulte quadros oficiais, terminais MOVE Metropolitano e avisos operacionais das linhas de integração da Região Metropolitana de Belo Horizonte.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "DER-MG / SEINFRA",
                "source": "SEINFRA / DER-MG",
                "url": "https://www.der.mg.gov.br/servicos/informacoes-sobre-horarios-e-tarifas-de-onibus-da-regiao-metropolitana-de-belo-horizonte",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "rmbh-der-noticias",
                "title": "Portal de Notícias do DER-MG — Rodovias, mobilidade e transporte estadual",
                "summary": "Acompanhe comunicados oficiais sobre intervenções em rodovias metropolitanas, novos ônibus e investimentos na RMBH.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "DER-MG / SEINFRA",
                "source": "SEINFRA / DER-MG",
                "url": "https://www.der.mg.gov.br/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "rmbh-ouvidoria-mg",
                "title": "Ouvidoria Geral de Minas Gerais (162) — Fiscalização do transporte metropolitano",
                "summary": "Registre reclamações sobre atrasos, descumprimento de horário ou condições dos ônibus metropolitanos da RMBH diretamente no canal oficial de MG.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Ouvidoria MG",
                "source": "SEINFRA / DER-MG",
                "url": "https://www.ouvidoriageral.mg.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "uberlandia": {
        "source_name": "SETTRAN / Prefeitura de Uberlândia",
        "source_url": "https://www.uberlandia.mg.gov.br/tags/transporte-coletivo/",
        "fallback": [
            {
                "id": "udi-sit-horarios",
                "title": "SIT Uberlândia — Linhas, terminais e horários do transporte coletivo",
                "summary": "Consulte quadros horários, itinerários e informações dos 8 terminais integrados gerenciados pela SETTRAN.",
                "published_at": "2026-12-30T08:00:00-03:00",
                "published_label": "SETTRAN / UDI",
                "source": "SETTRAN / Uberlândia",
                "url": "https://www.uberlandia.mg.gov.br/prefeitura/secretarias/transito-e-transportes/transporte-publico/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "udi-integracao-temporal",
                "title": "Integração Temporal de 60 minutos e Cartão SIT em Uberlândia",
                "summary": "Com o Cartão SIT, é possível realizar conexões em pontos autorizados dentro de 60 minutos com uma única tarifa.",
                "published_at": "2026-12-28T08:00:00-03:00",
                "published_label": "SETTRAN / UDI",
                "source": "SETTRAN / Uberlândia",
                "url": "https://www.uberlandia.mg.gov.br/tags/transporte-coletivo/",
                "urgent": False,
                "category": "Tarifa & Cartão",
            },
            {
                "id": "udi-ouvidoria-118",
                "title": "Ouvidoria e canal 118 para sugestões e reclamações sobre ônibus",
                "summary": "Registre ocorrências sobre horários, frota e pontos de parada diretamente na Prefeitura de Uberlândia.",
                "published_at": "2026-12-26T08:00:00-03:00",
                "published_label": "Ouvidoria UDI",
                "source": "SETTRAN / Uberlândia",
                "url": "https://www.uberlandia.mg.gov.br/ouvidoria/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "uberaba": {
        "source_name": "SETR / Prefeitura de Uberaba",
        "source_url": "https://www.uberaba.mg.gov.br/portal/noticias",
        "fallback": [
            {
                "id": "ura-horarios-oficial",
                "title": "Transporte coletivo de Uberaba — Horários e itinerários oficiais",
                "summary": "Consulte informações sobre linhas urbanas, terminais BRT Vetor e avisos operacionais da Prefeitura de Uberaba.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Pref. de Uberaba",
                "source": "SETR / Uberaba",
                "url": "https://www.uberaba.mg.gov.br/portal/conteudo,25484",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "ura-noticias",
                "title": "Central de Notícias da Prefeitura de Uberaba — Mobilidade e trânsito",
                "summary": "Acompanhe comunicados sobre desvios, obras viárias e ampliações de horário na rede de ônibus.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Pref. de Uberaba",
                "source": "SETR / Uberaba",
                "url": "https://www.uberaba.mg.gov.br/portal/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "ura-ouvidoria",
                "title": "Ouvidoria de Uberaba — Canal oficial para sugestões e reclamações",
                "summary": "Registre ocorrências sobre horários, frota e atendimento do transporte coletivo municipal.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Ouvidoria Uberaba",
                "source": "SETR / Uberaba",
                "url": "https://www.uberaba.mg.gov.br/portal/conteudo,51447",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "governadorvaladares": {
        "source_name": "SMOSU / Prefeitura de Gov. Valadares",
        "source_url": "https://www.valadares.mg.gov.br/noticias",
        "fallback": [
            {
                "id": "gv-mobi-linhas",
                "title": "Mobi GV — Consulta oficial de linhas e horários de Governador Valadares",
                "summary": "Acompanhe quadros horários e itinerários atualizados das linhas municipais de Governador Valadares.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Mobi GV",
                "source": "SMOSU / Mobi GV",
                "url": "https://mobigv.com.br/linhas-e-horarios/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "gv-noticias",
                "title": "Portal de Notícias — Prefeitura de Governador Valadares",
                "summary": "Confira avisos oficiais sobre interdições, alterações viárias e mobilidade urbana na cidade.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Pref. de GV",
                "source": "SMOSU / Gov. Valadares",
                "url": "https://www.valadares.mg.gov.br/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "gv-ouvidoria",
                "title": "Ouvidoria Municipal de Governador Valadares",
                "summary": "Envie elogios, reclamações ou sugestões sobre o transporte coletivo diretamente ao órgão municipal.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Ouvidoria GV",
                "source": "SMOSU / Gov. Valadares",
                "url": "https://www.valadares.mg.gov.br/ouvidoria",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "divinopolis": {
        "source_name": "SETTRANS / Prefeitura de Divinópolis",
        "source_url": "https://www.divinopolis.mg.gov.br/portal/noticias",
        "fallback": [
            {
                "id": "div-transoeste-linhas",
                "title": "Consórcio TransOeste — Linhas, horários e itinerários de Divinópolis",
                "summary": "Confira tabelas oficiais de dias úteis, sábados e domingos/feriados e mapas de rotas de Divinópolis.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "TransOeste / SETTRANS",
                "source": "SETTRANS / TransOeste",
                "url": "http://www.consorciotransoeste.com.br/linhasehorarios.php",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "div-noticias",
                "title": "Portal de Notícias — Prefeitura de Divinópolis (Trânsito e Transporte)",
                "summary": "Fique informado sobre mudanças de itinerários, obras e avisos da SETTRANS.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Pref. de Divinópolis",
                "source": "SETTRANS / Divinópolis",
                "url": "https://www.divinopolis.mg.gov.br/portal/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "div-ouvidoria",
                "title": "Ouvidoria de Divinópolis — Atendimento ao passageiro (SETTRANS)",
                "summary": "Registre sugestões ou reclamações pelo portal da Ouvidoria Municipal ou telefone (37) 3229-6600.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Ouvidoria Divinópolis",
                "source": "SETTRANS / Divinópolis",
                "url": "https://www.divinopolis.mg.gov.br/portal/servicos/156/ouvidoria---ogd/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "setelagoas": {
        "source_name": "SELTRANS / Prefeitura de Sete Lagoas",
        "source_url": "https://www.setelagoas.mg.gov.br/noticias",
        "fallback": [
            {
                "id": "sl-horarios-oficial",
                "title": "Transporte coletivo de Sete Lagoas — Linhas e horários urbanos",
                "summary": "Consulte informações sobre a rede urbana operada em Sete Lagoas e comunicados oficiais.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Pref. de Sete Lagoas",
                "source": "SELTRANS / Sete Lagoas",
                "url": "https://www.setelagoas.mg.gov.br/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "sl-noticias",
                "title": "Notícias da Prefeitura de Sete Lagoas — Mobilidade e trânsito",
                "summary": "Acompanhe avisos sobre alterações viárias, eventos e operação de ônibus na cidade.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Pref. de Sete Lagoas",
                "source": "SELTRANS / Sete Lagoas",
                "url": "https://www.setelagoas.mg.gov.br/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "sl-ouvidoria",
                "title": "Ouvidoria Geral de Sete Lagoas — Canal do cidadão",
                "summary": "Registre reclamações ou sugestões sobre o transporte coletivo municipal diretamente na Ouvidoria.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Ouvidoria SL",
                "source": "SELTRANS / Sete Lagoas",
                "url": "https://www.setelagoas.mg.gov.br/ouvidoria",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "ipatinga": {
        "source_name": "SESUMA / Prefeitura de Ipatinga",
        "source_url": "https://www.ipatinga.mg.gov.br/noticias",
        "fallback": [
            {
                "id": "ipa-saritur-urbano",
                "title": "Saritur / Autotrans — Horários e atendimento urbano em Ipatinga",
                "summary": "Consulte informações oficiais das linhas urbanas, integração tarifária e cartão Buse.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Saritur / Ipatinga",
                "source": "SESUMA / Saritur",
                "url": "https://www.saritur.com.br/urbano/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "ipa-noticias",
                "title": "Portal de Notícias — Prefeitura de Ipatinga (Mobilidade e trânsito)",
                "summary": "Acompanhe comunicados oficiais sobre obras, desvios e alterações no transporte coletivo.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Pref. de Ipatinga",
                "source": "SESUMA / Ipatinga",
                "url": "https://www.ipatinga.mg.gov.br/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "ipa-ouvidoria",
                "title": "Ouvidoria Municipal de Ipatinga — Canal do usuário",
                "summary": "Envie reclamações ou sugestões sobre horários e serviços de ônibus diretamente à Prefeitura.",
                "published_at": "2026-12-18T08:00:00-03:00",
                "published_label": "Ouvidoria Ipatinga",
                "source": "SESUMA / Ipatinga",
                "url": "https://www.ipatinga.mg.gov.br/ouvidoria",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "poa": {
        "source_name": "EPTC / Prefeitura de Porto Alegre",
        "source_url": "https://prefeitura.poa.br/eptc/noticias",
        "fallback": [
            {
                "id": "poa-eptc-linhas-oficiais",
                "title": "Acompanhe horários e alterações das linhas municipais pela EPTC",
                "summary": "Quadros de horários, itinerários e paradas de Porto Alegre sincronizados a partir do GTFS oficial da EPTC.",
                "published_at": "2026-12-20T09:00:00-03:00",
                "published_label": "EPTC",
                "source": "EPTC / Porto Alegre",
                "url": "https://prefeitura.poa.br/eptc",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "poa-eptc-noticias",
                "title": "Comunicados de trânsito e desvios em Porto Alegre",
                "summary": "Confira bloqueios temporários, desvios de linhas e operações especiais no portal oficial da EPTC.",
                "published_at": "2026-12-19T09:00:00-03:00",
                "published_label": "Pref. Porto Alegre",
                "source": "EPTC / Pref. Porto Alegre",
                "url": "https://prefeitura.poa.br/eptc/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "poa-eptc-156",
                "title": "Atendimento e sugestões ao transporte pelo 156 Porto Alegre",
                "summary": "Para elogios, solicitações ou reclamações sobre ônibus, utilize o canal oficial 156 da Prefeitura.",
                "published_at": "2026-12-18T09:00:00-03:00",
                "published_label": "156 POA",
                "source": "Pref. Porto Alegre",
                "url": "https://156web.procempa.com.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "cwb": {
        "source_name": "URBS / Prefeitura de Curitiba",
        "source_url": "https://www.curitiba.pr.gov.br/noticias",
        "fallback": [
            {
                "id": "cwb-urbs-linhas-oficiais",
                "title": "Quadros de horários e itinerários oficiais da URBS em Curitiba",
                "summary": "Linhas Expresso, Ligeirinho, Interbairros, Troncal, Alimentador e Convencional atualizadas diariamente via dados abertos URBS.",
                "published_at": "2026-12-20T09:00:00-03:00",
                "published_label": "URBS",
                "source": "URBS / Curitiba",
                "url": "https://www.urbs.curitiba.pr.gov.br/",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "cwb-urbs-noticias",
                "title": "Notícias e desvios do transporte coletivo de Curitiba",
                "summary": "Acompanhe alterações em terminais, estações-tubo e vias no portal oficial da Prefeitura de Curitiba.",
                "published_at": "2026-12-19T09:00:00-03:00",
                "published_label": "Pref. Curitiba",
                "source": "URBS / Pref. Curitiba",
                "url": "https://www.curitiba.pr.gov.br/noticias",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "cwb-urbs-156",
                "title": "Central 156 para dúvidas e sugestões sobre ônibus em Curitiba",
                "summary": "Canal oficial de ouvidoria e atendimento da Prefeitura de Curitiba e da URBS.",
                "published_at": "2026-12-18T09:00:00-03:00",
                "published_label": "Central 156",
                "source": "Pref. Curitiba",
                "url": "https://central156.curitiba.pr.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "rj": {
        "source_name": "SMTR / Prefeitura do Rio",
        "source_url": "https://prefeitura.rio/noticias/",
        "fallback": [
            {
                "id": "rj-smtr-linhas-oficiais",
                "title": "Horários, itinerários e GPS oficial do Rio (SMTR / Data.Rio)",
                "summary": "Linhas municipais e BRT sincronizadas a partir do GTFS oficial da SMTR, com GPS em tempo real para BRT e Sistema RIO.",
                "published_at": "2026-12-20T09:00:00-03:00",
                "published_label": "SMTR / Rio",
                "source": "SMTR / Data.Rio",
                "url": "https://transportes.prefeitura.rio/",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "rj-cor-desvios",
                "title": "Avisos de interdições e desvios no Rio de Janeiro (COR / Prefeitura)",
                "summary": "Acompanhe alterações viárias, eventos e operações especiais divulgados pela Prefeitura do Rio.",
                "published_at": "2026-12-19T09:00:00-03:00",
                "published_label": "Pref. do Rio",
                "source": "SMTR / Pref. do Rio",
                "url": "https://prefeitura.rio/noticias/",
                "urgent": False,
                "category": "Trânsito & Desvios",
            },
            {
                "id": "rj-1746-ouvidoria",
                "title": "Registre ocorrências e sugestões pela Central 1746 do Rio",
                "summary": "Canal oficial da Prefeitura do Rio de Janeiro para atendimento sobre ônibus municipais e BRT.",
                "published_at": "2026-12-18T09:00:00-03:00",
                "published_label": "Central 1746",
                "source": "Pref. do Rio",
                "url": "https://www.1746.rio/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "sp": {
        "source_name": "SPTrans / Prefeitura de SP",
        "source_url": "https://www.sptrans.com.br/noticias/",
        "fallback": [
            {
                "id": "sp-sptrans-quadro",
                "title": "Linhas municipais e horários oficiais de São Paulo (SPTrans)",
                "summary": "Consulte itinerários, paradas e quadros de horários das linhas de ônibus municipais da SPTrans integrados ao Bilhete Único.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "SPTrans",
                "source": "SPTrans / Prefeitura de SP",
                "url": "https://www.sptrans.com.br/",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "sp-156-canal",
                "title": "Atendimento, desvios e sugestões pelo Portal SP156",
                "summary": "Canal oficial da Prefeitura de São Paulo para registrar ocorrências, elogios e solicitações sobre o transporte coletivo.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "SP156",
                "source": "Prefeitura de SP",
                "url": "https://sp156.prefeitura.sp.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "ssa": {
        "source_name": "SEMOB / Prefeitura de Salvador",
        "source_url": "https://mobilidade.salvador.ba.gov.br/",
        "fallback": [
            {
                "id": "ssa-semob-quadro",
                "title": "Horários e itinerários das linhas de ônibus e BRT de Salvador (SEMOB)",
                "summary": "Base oficial de linhas urbanas e corredores BRT operados sob gestão da Secretaria Municipal de Mobilidade de Salvador.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "SEMOB / Salvador",
                "source": "SEMOB / Integra",
                "url": "https://mobilidade.salvador.ba.gov.br/",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "ssa-fala-salvador",
                "title": "Registre ocorrências sobre transporte pelo Fala Salvador 156",
                "summary": "Ouvidoria oficial da Prefeitura de Salvador para reclamações, sugestões e informações de mobilidade urbana.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "Fala Salvador 156",
                "source": "Pref. de Salvador",
                "url": "https://falasalvador.ba.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "for": {
        "source_name": "ETUFOR / Prefeitura de Fortaleza",
        "source_url": "https://www.fortaleza.ce.gov.br/noticias",
        "fallback": [
            {
                "id": "for-etufor-quadro",
                "title": "Linhas, terminais e horários oficiais de Fortaleza (ETUFOR)",
                "summary": "Consulte as linhas municipais integradas aos terminais e ao Bilhete Único de Fortaleza com horários de dias úteis, sábados e domingos.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "ETUFOR",
                "source": "ETUFOR / Fortaleza",
                "url": "https://www.fortaleza.ce.gov.br/institucional/a-secretaria-329",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "for-156-canal",
                "title": "Ouvidoria e Central 156 para transporte coletivo em Fortaleza",
                "summary": "Envie solicitações, denúncias e sugestões diretamente à Prefeitura de Fortaleza pelos canais oficiais.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "Central 156",
                "source": "Pref. de Fortaleza",
                "url": "https://central156.fortaleza.ce.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "mcz": {
        "source_name": "DMTT / Prefeitura de Maceió",
        "source_url": "https://maceio.al.gov.br/noticias/dmtt",
        "fallback": [
            {
                "id": "mcz-dmtt-quadro",
                "title": "Horários e itinerários das linhas de ônibus de Maceió (DMTT)",
                "summary": "Linhas urbanas do Sistema Integrado de Mobilidade de Maceió (SIMM), integradas ao cartão Vamu Cidadão.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "DMTT / Maceió",
                "source": "DMTT / Maceió",
                "url": "https://maceio.al.gov.br/secretarias-e-orgaos/dmtt",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "mcz-ouvidoria",
                "title": "Atendimento e ocorrências de transporte na Ouvidoria de Maceió",
                "summary": "Registre sugestões e reclamações sobre linhas, horários e trânsito diretamente no portal oficial da prefeitura.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "Ouvidoria Maceió",
                "source": "Pref. de Maceió",
                "url": "https://maceio.al.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "slz": {
        "source_name": "SMTT / Prefeitura de São Luís",
        "source_url": "https://www.saoluis.ma.gov.br/smtt",
        "fallback": [
            {
                "id": "slz-smtt-quadro",
                "title": "Horários e terminais de integração de São Luís (SMTT)",
                "summary": "Consulte linhas urbanas e alimentadoras integradas aos terminais Praia Grande, Cohama, Cohab, São Cristóvão e Distrito.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "SMTT / São Luís",
                "source": "SMTT / São Luís",
                "url": "https://www.saoluis.ma.gov.br/smtt",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "slz-ouvidoria",
                "title": "Central de atendimento e ocorrências de São Luís (SMTT / 156)",
                "summary": "Acompanhe comunicados oficiais e registre demandas sobre o transporte coletivo junto à Prefeitura de São Luís.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "Pref. São Luís",
                "source": "Pref. de São Luís",
                "url": "https://www.saoluis.ma.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "campinas": {
        "source_name": "EMDEC / Prefeitura de Campinas",
        "source_url": "https://www.emdec.com.br/",
        "fallback": [
            {
                "id": "cps-emdec-quadro",
                "title": "Horários, linhas e corredores BRT de Campinas (EMDEC)",
                "summary": "Consulte as linhas municipais do sistema InterCamp integradas ao Bilhete Único e aos terminais urbanos.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "EMDEC / Campinas",
                "source": "EMDEC / Campinas",
                "url": "https://www.emdec.com.br/",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "cps-118-canal",
                "title": "Canal oficial EMDEC (118) para dúvidas, desvios e reclamações",
                "summary": "Atendimento da Prefeitura de Campinas sobre horários, itinerários e operação dos ônibus municipais.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "EMDEC 118",
                "source": "EMDEC / Campinas",
                "url": "https://www.emdec.com.br/fale-conosco/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
    "niteroi": {
        "source_name": "SMU / NitTrans / Pref. de Niterói",
        "source_url": "https://nittrans.niteroi.rj.gov.br/",
        "fallback": [
            {
                "id": "nit-nittrans-quadro",
                "title": "Horários e itinerários das linhas municipais de Niterói (NitTrans)",
                "summary": "Consulte rotas e saídas urbanas com integração ao Bilhete Único Niterói e aos principais terminais da cidade.",
                "published_at": "2026-12-28T09:00:00-03:00",
                "published_label": "NitTrans",
                "source": "SMU / NitTrans",
                "url": "https://nittrans.niteroi.rj.gov.br/",
                "urgent": False,
                "category": "Quadro de Horários",
            },
            {
                "id": "nit-colab-ouvidoria",
                "title": "Ouvidoria e ocorrências de trânsito e ônibus em Niterói",
                "summary": "Envie solicitações, reclamações e acompanhe alterações viárias diretamente nos canais oficiais da Prefeitura de Niterói.",
                "published_at": "2026-12-27T09:00:00-03:00",
                "published_label": "Pref. de Niterói",
                "source": "Pref. de Niterói",
                "url": "https://niteroi.rj.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
}


def _order_news_items(items):
    urgent_list = sorted([i for i in items if i.get("urgent")], key=lambda x: x.get("published_at") or "", reverse=True)
    normal_list = sorted([i for i in items if not i.get("urgent")], key=lambda x: x.get("published_at") or "", reverse=True)
    return urgent_list + normal_list, len(urgent_list)


def fetch_official_news(city_id: str = "bh"):
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    city_key = (city_id or "bh").strip().lower()

    if city_key == "bh":
        live = False
        items = []
        try:
            scraped = scrape_pbh_transit_news(timeout=8)
            if scraped:
                items = scraped
                live = True
        except Exception:
            items = []
        if not items:
            items = list(PBH_FALLBACK_NEWS)
        ordered, urgent_n = _order_news_items(items)
        return {
            "city_id": "bh",
            "source_name": "PBH / SUMOB / BHTrans",
            "source_url": PBH_NEWS_URL,
            "fetched_at": now_iso,
            "live": live,
            "urgent_count": urgent_n,
            "items": ordered,
        }

    meta = MG_CITY_NEWS_META.get(city_key)
    if not meta:
        return {
            "city_id": city_key,
            "source_name": "Portal Oficial de Mobilidade",
            "source_url": "",
            "fetched_at": now_iso,
            "live": False,
            "urgent_count": 0,
            "items": [],
        }

    live = False
    items = []
    try:
        if city_key == "contagem":
            items = scrape_ntc_portal_news(
                base_url="https://www.transcon.contagem.mg.gov.br",
                path="/portal/noticias",
                source_label="TransCon / Contagem",
                id_prefix="ctg",
                filter_transport=False,
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "betim":
            items = scrape_ntc_portal_news(
                base_url="https://www.betim.mg.gov.br",
                path="/portal/noticias",
                source_label="ECOS / Pref. de Betim",
                id_prefix="btm",
                filter_transport=True,
                max_items=10,
                timeout=8,
            )
            live = bool(items)
            # Se a primeira página tiver menos de 3 notícias de transporte, complementa com avisos ECOS
            if len(items) < 3:
                seen_urls = {i["url"] for i in items}
                for fb in meta["fallback"]:
                    if fb["url"] not in seen_urls:
                        items.append(dict(fb))
        elif city_key == "rmbh":
            items = scrape_der_mg_news(timeout=8)
            live = bool(items)
        elif city_key == "juizdefora":
            items = scrape_google_news_rss(
                query="site:pjf.mg.gov.br (onibus OR transporte OR transito OR SMU OR tarifa OR mobilidade OR interdicao)",
                source_label="SMU / Pref. Juiz de Fora",
                id_prefix="jf",
                required_keywords=("onibus", "transporte", "transito", "smu", "tarifa", "mobilidade", "interdi", "desvio", "linha", "viario"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Juiz de Fora (PJF)", " - Prefeitura de Juiz de Fora"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "montesclaros":
            items = scrape_moc_portal_news(timeout=8)
            live = bool(items)
        elif city_key == "uberlandia":
            items = scrape_google_news_rss(
                query="site:uberlandia.mg.gov.br (onibus OR transporte OR transito OR SETTRAN OR SIT OR tarifa OR mobilidade OR interdicao)",
                source_label="SETTRAN / Pref. Uberlândia",
                id_prefix="udi",
                required_keywords=("onibus", "transporte", "transito", "settran", "sit", "tarifa", "mobilidade", "interdi", "desvio", "linha", "terminal"),
                min_year=2025,
                strip_suffixes=(" - Portal da Prefeitura de Uberlândia", " – Portal da Prefeitura de Uberlândia", " - Prefeitura de Uberlândia"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "uberaba":
            items = scrape_google_news_rss(
                query="site:uberaba.mg.gov.br (onibus OR transporte OR transito OR BRT OR vetor OR mobilidade OR interdicao)",
                source_label="SETR / Pref. Uberaba",
                id_prefix="ura",
                required_keywords=("onibus", "transporte", "transito", "brt", "vetor", "mobilidade", "interdi", "desvio", "linha", "tarifa"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura Municipal de Uberaba", " - Prefeitura de Uberaba"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "governadorvaladares":
            items = scrape_google_news_rss(
                query="site:valadares.mg.gov.br (onibus OR transporte OR transito OR mobilidade OR interdicao OR tarifa)",
                source_label="SMOSU / Pref. Gov. Valadares",
                id_prefix="gv",
                required_keywords=("onibus", "transporte", "transito", "mobilidade", "interdi", "desvio", "linha", "tarifa", "smosu"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura Municipal de Governador Valadares", " - Prefeitura de Governador Valadares"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "divinopolis":
            items = scrape_google_news_rss(
                query="site:divinopolis.mg.gov.br (onibus OR transporte OR transito OR SETTRANS OR mobilidade OR interdicao)",
                source_label="SETTRANS / Pref. Divinópolis",
                id_prefix="div",
                required_keywords=("onibus", "transporte", "transito", "settrans", "mobilidade", "interdi", "desvio", "linha", "tarifa"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Divinópolis", " - Prefeitura Municipal de Divinópolis"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "setelagoas":
            items = scrape_google_news_rss(
                query="site:setelagoas.mg.gov.br (onibus OR transporte OR transito OR SELTRANS OR mobilidade OR interdicao)",
                source_label="SELTRANS / Pref. Sete Lagoas",
                id_prefix="sl",
                required_keywords=("onibus", "transporte", "transito", "seltrans", "mobilidade", "interdi", "desvio", "linha", "tarifa", "turi"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura Municipal de Sete Lagoas", " - Prefeitura de Sete Lagoas"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "ipatinga":
            items = scrape_google_news_rss(
                query="site:ipatinga.mg.gov.br (onibus OR transporte OR transito OR mobilidade OR interdicao OR saritur)",
                source_label="SESUMA / Pref. Ipatinga",
                id_prefix="ipa",
                required_keywords=("onibus", "transporte", "transito", "mobilidade", "interdi", "desvio", "linha", "tarifa", "saritur", "autotrans"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura Municipal de Ipatinga", " - Prefeitura de Ipatinga"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "poa":
            items = scrape_google_news_rss(
                query="site:prefeitura.poa.br (eptc OR onibus OR transporte OR transito OR mobilidade OR linha)",
                source_label="EPTC / Pref. Porto Alegre",
                id_prefix="poa",
                required_keywords=("eptc", "onibus", "transporte", "transito", "mobilidade", "linha", "tarifa", "desvio", "bloqueio", "terminal"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Porto Alegre", " - EPTC"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "cwb":
            items = scrape_google_news_rss(
                query="(site:curitiba.pr.gov.br OR site:urbs.curitiba.pr.gov.br) (urbs OR onibus OR transporte OR transito OR linha OR biarticulado OR terminal)",
                source_label="URBS / Pref. Curitiba",
                id_prefix="cwb",
                required_keywords=("urbs", "onibus", "transporte", "transito", "linha", "biarticulado", "terminal", "tarifa", "desvio", "interdi", "tubo"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Curitiba", " - URBS"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "rj":
            items = scrape_google_news_rss(
                query="(site:prefeitura.rio OR site:cor.rio OR site:transportes.prefeitura.rio) (onibus OR brt OR smtr OR transporte OR transito OR interdicao OR desvio)",
                source_label="SMTR / Pref. do Rio",
                id_prefix="rj",
                required_keywords=("onibus", "brt", "smtr", "transporte", "transito", "interdi", "desvio", "linha", "tarifa", "vlt", "mobilidade"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura da Cidade do Rio de Janeiro - prefeitura.rio", " - Prefeitura do Rio", " - prefeitura.rio"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "sp":
            items = scrape_google_news_rss(
                query='"SPTrans" (onibus OR linha OR terminal OR corredor OR tarifa OR "Bilhete Único" OR desvio)',
                source_label="SPTrans / Prefeitura de SP",
                id_prefix="sp",
                required_keywords=("sptrans", "onibus", "corredor", "bilhete", "terminal", "desvio", "linha", "tarifa", "transporte", "mobilidade"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de São Paulo", " - SPTrans", " | SPTrans"),
                max_items=12,
                timeout=8,
            )
            items = [it for it in items if len(it.get("title", "")) >= 18]
            live = bool(items)
        elif city_key == "ssa":
            items = scrape_google_news_rss(
                query="(site:salvador.ba.gov.br OR site:mobilidade.salvador.ba.gov.br) (semob OR onibus OR brt OR transporte OR transalvador OR interdicao OR linha)",
                source_label="SEMOB / Pref. Salvador",
                id_prefix="ssa",
                required_keywords=("semob", "onibus", "brt", "transporte", "transalvador", "interdi", "linha", "tarifa", "mobilidade", "desvio"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Salvador", " - SEMOB"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "for":
            items = scrape_google_news_rss(
                query="site:fortaleza.ce.gov.br (etufor OR onibus OR transporte OR terminal OR bilhete unico OR linha OR desvio)",
                source_label="ETUFOR / Pref. Fortaleza",
                id_prefix="for",
                required_keywords=("etufor", "onibus", "transporte", "terminal", "bilhete", "linha", "desvio", "tarifa", "mobilidade", "transito"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Fortaleza", " - ETUFOR"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "mcz":
            items = scrape_google_news_rss(
                query="site:maceio.al.gov.br (dmtt OR onibus OR transporte OR vamu OR terminal OR transito OR linha)",
                source_label="DMTT / Pref. Maceió",
                id_prefix="mcz",
                required_keywords=("dmtt", "smtt", "onibus", "transporte", "vamu", "terminal", "transito", "linha", "tarifa", "mobilidade", "desvio"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de Maceió", " - DMTT"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "slz":
            items = scrape_google_news_rss(
                query='"São Luís" (SMTT OR onibus OR "transporte público" OR "transporte coletivo" OR terminal)',
                source_label="SMTT / Pref. São Luís",
                id_prefix="slz",
                required_keywords=("smtt", "onibus", "transporte", "terminal", "integracao", "transito", "linha", "tarifa", "mobilidade", "desvio"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura de São Luís", " - SMTT"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "campinas":
            items = scrape_google_news_rss(
                query="(site:emdec.com.br OR site:campinas.sp.gov.br) (emdec OR onibus OR brt OR transporte OR linha OR terminal OR desvio)",
                source_label="EMDEC / Pref. Campinas",
                id_prefix="cps",
                required_keywords=("emdec", "onibus", "brt", "transporte", "linha", "terminal", "desvio", "tarifa", "mobilidade", "transito"),
                min_year=2025,
                strip_suffixes=(" - EMDEC", " - Prefeitura de Campinas"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
        elif city_key == "niteroi":
            items = scrape_google_news_rss(
                query='"Niterói" (NitTrans OR onibus OR "transporte público" OR "Bilhete Único")',
                source_label="SMU / NitTrans",
                id_prefix="nit",
                required_keywords=("niteroi", "nittrans", "onibus", "transporte", "bilhete"),
                min_year=2025,
                strip_suffixes=(" - Prefeitura Municipal de Niterói", " - Prefeitura de Niterói", " - NitTrans"),
                max_items=12,
                timeout=8,
            )
            live = bool(items)
    except Exception:
        items = []
        live = False

    if not items:
        items = [dict(fb) for fb in meta["fallback"]]

    ordered, urgent_n = _order_news_items(items)
    return {
        "city_id": city_key,
        "source_name": meta["source_name"],
        "source_url": meta["source_url"],
        "fetched_at": now_iso,
        "live": live,
        "urgent_count": urgent_n,
        "items": ordered,
    }


if __name__ == "__main__":
    for cid in (
        "bh", "rmbh", "contagem", "juizdefora", "uberlandia", "betim", "montesclaros",
        "uberaba", "governadorvaladares", "divinopolis", "setelagoas", "ipatinga",
        "poa", "cwb", "rj", "sp", "ssa", "for", "mcz", "slz", "campinas", "niteroi",
    ):
        out = fetch_official_news(cid)
        top = out["items"][0]["title"][:75] if out["items"] else "(vazio)"
        print(f"[news:{cid:19s}] live={str(out['live']):5s} items={len(out['items']):2d} urgent={out['urgent_count']} | {top}")
