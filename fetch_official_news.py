#!/usr/bin/env python3
"""
Coletor de Notícias Oficiais de Transporte Público — Meu Busão v2.0
Busca comunicados oficiais de mobilidade (PBH / SUMOB / BHTrans) com detecção
automática de avisos urgentes (paralisações, greves, desvios, interdições e
alterações de horários). Usa apenas biblioteca padrão Python (zero dependências).
"""

import datetime
import html
import json
import os
import re
import urllib.request

PBH_NEWS_URL = "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito"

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


MG_CITY_NEWS_META = {
    "contagem": {
        "source_name": "TransCon / Prefeitura de Contagem",
        "source_url": "https://www.transcon.contagem.mg.gov.br/portal/servicos/1025/transporte-coletivo/",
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
                "id": "contagem-transcon-ouvidoria",
                "title": "Canal oficial SigaBus e Ouvidoria para sugestões e reclamações em Contagem",
                "summary": "Registre ocorrências sobre cumprimento de horários, atendimento ou condições da frota diretamente junto à TransCon.",
                "published_at": "2026-12-19T08:00:00-03:00",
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
                "id": "jf-smu-atendimento",
                "title": "Canais oficiais de atendimento e fiscalização da Secretaria de Mobilidade Urbana (SMU)",
                "summary": "Em caso de atraso, falha de atendimento ou dúvida operacional, acione a Supervisão de Monitoramento do Transporte da PJF.",
                "published_at": "2026-12-19T08:00:00-03:00",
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
        "source_url": "https://www.betim.mg.gov.br/horarios-do-transporte-publico",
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
                "id": "betim-ouvidoria",
                "title": "Ouvidoria Municipal de Betim — Registre sugestões ou reclamações sobre as linhas",
                "summary": "Manifestações oficiais sobre o sistema coletivo municipal podem ser registradas diretamente no portal da Prefeitura de Betim.",
                "published_at": "2026-12-19T08:00:00-03:00",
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
        "source_url": "https://www.mctransonline.com.br/",
        "fallback": [
            {
                "id": "moc-mctrans-avisos",
                "title": "MCTrans — Avisos oficiais e alterações do transporte coletivo de Montes Claros",
                "summary": "Consulte informações de fiscalização, horários em feriados e comunicados operacionais no portal oficial da MCTrans.",
                "published_at": "2026-12-20T08:00:00-03:00",
                "published_label": "Portal MCTrans",
                "source": "MCTrans",
                "url": "https://www.mctransonline.com.br/",
                "urgent": False,
                "category": "Linhas & Horários",
            },
            {
                "id": "moc-mocbus-consulta",
                "title": "Consórcio MocBus — Quadros de horários e integração por linhas",
                "summary": "Horários oficiais de dias úteis, sábados e domingos/feriados e regras de integração do transporte urbano de Montes Claros.",
                "published_at": "2026-12-19T08:00:00-03:00",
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
        "source_url": "https://www.der.mg.gov.br/",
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
                "id": "rmbh-ouvidoria-mg",
                "title": "Ouvidoria Geral de Minas Gerais (162) — Fiscalização do transporte metropolitano",
                "summary": "Registre reclamações sobre atrasos, descumprimento de horário ou condições dos ônibus metropolitanos da RMBH diretamente no canal oficial de MG.",
                "published_at": "2026-12-19T08:00:00-03:00",
                "published_label": "Ouvidoria MG",
                "source": "SEINFRA / DER-MG",
                "url": "https://www.ouvidoriageral.mg.gov.br/",
                "urgent": False,
                "category": "Comunicado Oficial",
            },
        ],
    },
}


def fetch_official_news(city_id: str = "bh"):
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    city_key = (city_id or "bh").strip().lower()
    if city_key != "bh":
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
        items = list(meta["fallback"])
        return {
            "city_id": city_key,
            "source_name": meta["source_name"],
            "source_url": meta["source_url"],
            "fetched_at": now_iso,
            "live": False,
            "urgent_count": sum(1 for i in items if i.get("urgent")),
            "items": items,
        }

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

    # Ordena urgentes primeiro mantendo recência
    items.sort(key=lambda it: (0 if it.get("urgent") else 1, it.get("published_at") or ""), reverse=False)
    # Urgent items sorted newest first, then normal newest first
    urgent_list = sorted([i for i in items if i.get("urgent")], key=lambda x: x.get("published_at") or "", reverse=True)
    normal_list = sorted([i for i in items if not i.get("urgent")], key=lambda x: x.get("published_at") or "", reverse=True)
    ordered = urgent_list + normal_list

    return {
        "city_id": "bh",
        "source_name": "PBH / SUMOB / BHTrans",
        "source_url": PBH_NEWS_URL,
        "fetched_at": now_iso,
        "live": live,
        "urgent_count": len(urgent_list),
        "items": ordered,
    }


if __name__ == "__main__":
    out = fetch_official_news("bh")
    print(f"[news] live={out['live']} items={len(out['items'])} urgent={out['urgent_count']}")
    if out["items"]:
        print("  top:", out["items"][0]["title"])
