/* ==========================================================================
   Meu Busão — Ilustrações Vetoriais da Frota Real de Belo Horizonte
   - MOVE (#BED000): Verde-amarelo MOVE + prata metálico (Foto 1)
   - Alimentadora / Convencional (#012841): Cinza e azul escuro PBH (Foto 2)
   - Suplementar (#EFB12D): Amarelo-ouro Suplementar BH
   ========================================================================== */

(function () {
  "use strict";

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function detectFleetType(route) {
    if (!route) return "conv";
    const color = String(route.color || "").replace("#", "").toUpperCase();
    if (route.is_metropolitano || route.source_city === "rmbh" || color === "B91C1C") return "metro";
    if (route.is_suplementar || color === "EFB12D") return "sup";
    if (color === "BED000") return "move";
    return "conv";
  }

  function pickRouteAccent(route) {
    const raw = String((route && route.color) || "").replace("#", "").trim().toUpperCase();
    if (/^[0-9A-F]{6}$/.test(raw)) {
      const r = parseInt(raw.slice(0, 2), 16);
      const g = parseInt(raw.slice(2, 4), 16);
      const b = parseInt(raw.slice(4, 6), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (lum <= 0.72) return `#${raw}`;
    }
    return "#0F3C66";
  }

  function cityBadgeLabel(route, city) {
    const rawAgency = String((route && route.agency_name) || (city && city.agency) || "").trim();
    const shortAgency = rawAgency.split("/")[0].replace(/prefeitura\s+de\s+/i, "PREF. ").trim();
    const fallback = (city && city.name) ? city.name : "ÔNIBUS URBANO";
    return (shortAgency || fallback).toUpperCase().slice(0, 16);
  }

  function getFleetMeta(route, city) {
    const type = detectFleetType(route);
    if (type === "metro") {
      return {
        type: "metro",
        cssClass: "fleet-metro",
        title: "Ônibus Metropolitano (RMBH)",
        desc: route && route.operator_name
          ? `SEINFRA / DER-MG • ${route.operator_name}`
          : "Integração Região Metropolitana de BH (SEINFRA / DER-MG)",
      };
    }
    const isNonBh = Boolean(city && city.id && city.id !== "bh");
    if (isNonBh) {
      const agencyTxt = (route && route.agency_name) || city.agency || "Transporte Público";
      const cityState = city.state ? `${city.name} (${city.state})` : city.name;
      return {
        type: "conv",
        cssClass: "fleet-conv",
        title: "Ônibus Urbano",
        desc: `${agencyTxt} • ${cityState}`,
      };
    }
    if (type === "move") {
      return {
        type: "move",
        cssClass: "fleet-move",
        title: "Ônibus MOVE (Amarelo / Verde-limão)",
        desc: "Sistema BRT / Corredor MOVE de Belo Horizonte",
      };
    }
    if (type === "sup") {
      return {
        type: "sup",
        cssClass: "fleet-sup",
        title: "Ônibus Suplementar BH",
        desc: "Micro-ônibus amarelo do Transporte Suplementar",
      };
    }
    return {
      type: "conv",
      cssClass: "fleet-conv",
      title: "Ônibus Alimentador / Convencional",
      desc: "Padrão cinza e azul escuro da Prefeitura de BH",
    };
  }

  function renderBusSvg(route, city) {
    const type = detectFleetType(route);
    const isNonBh = Boolean(city && city.id && city.id !== "bh");
    const code = esc((route && route.short_name ? route.short_name : (isNonBh ? "BUS" : "BH")).slice(0, 6));

    if (type === "metro") {
      // Ônibus Metropolitano RMBH: prata/branco com faixa e teto vermelho-vinho (#B91C1C)
      return `
        <svg class="bus-art-svg" viewBox="0 0 180 70" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Ônibus Metropolitano RMBH linha ${code}">
          <ellipse cx="90" cy="64" rx="76" ry="3.5" fill="#7F1D1D" fill-opacity="0.14"/>
          <rect x="10" y="9" width="154" height="46" rx="8" fill="#E5E7EB" stroke="#991B1B" stroke-width="1.4"/>
          <path d="M18 9H156C160.4 9 164 12.6 164 17H10C10 12.6 13.6 9 18 9Z" fill="#B91C1C"/>
          <path d="M15 17H159C161.5 17 163 18.8 163 21.5V35H15V17Z" fill="#1F2937"/>
          <rect x="44" y="18" width="2" height="17" fill="#374151"/>
          <rect x="74" y="18" width="2" height="17" fill="#374151"/>
          <rect x="104" y="18" width="2" height="17" fill="#374151"/>
          <rect x="132" y="18" width="2.5" height="17" fill="#4B5563"/>
          <rect x="136.5" y="18.5" width="24.5" height="7" rx="1.5" fill="#090D14"/>
          <text x="148.8" y="24" text-anchor="middle" fill="#FCA5A5" font-family="monospace" font-size="6.4" font-weight="700">${code}</text>
          <path d="M10 35H164V46H10V35Z" fill="#B91C1C"/>
          <path d="M10 46H164V48C164 51.8 160.8 55 157 55H17C13.2 55 10 51.8 10 48V46Z" fill="#D1D5DB"/>
          <circle cx="29" cy="40.5" r="3" fill="#FEF2F2"/>
          <path d="M27.2 40.5H30.8M29 38.7V42.3" stroke="#B91C1C" stroke-width="1.2" stroke-linecap="round"/>
          <text x="35" y="42.7" fill="#FFFFFF" font-family="sans-serif" font-size="5.6" font-weight="800" letter-spacing="0.3">METROPOLITANO RMBH</text>
          <rect x="152" y="45.5" width="10" height="3.5" rx="1" fill="#FFFFFF" stroke="#475569" stroke-width="0.7"/>
          <circle cx="46" cy="55" r="8.5" fill="#1E293B"/>
          <circle cx="46" cy="55" r="4.2" fill="#CBD5E1"/>
          <circle cx="46" cy="55" r="1.6" fill="#475569"/>
          <circle cx="136" cy="55" r="8.5" fill="#1E293B"/>
          <circle cx="136" cy="55" r="4.2" fill="#CBD5E1"/>
          <circle cx="136" cy="55" r="1.6" fill="#475569"/>
        </svg>
      `;
    }

    if (isNonBh) {
      const accent = pickRouteAccent(route);
      const badgeText = esc(cityBadgeLabel(route, city));
      return `
        <svg class="bus-art-svg" viewBox="0 0 180 70" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Ônibus urbano ${badgeText} linha ${code}">
          <ellipse cx="90" cy="64" rx="76" ry="3.5" fill="#0B3D60" fill-opacity="0.12"/>
          <rect x="10" y="9" width="154" height="46" rx="8" fill="#E2E8F0" stroke="#64748B" stroke-width="1.4"/>
          <path d="M18 9H156C160.4 9 164 12.6 164 17H10C10 12.6 13.6 9 18 9Z" fill="${accent}"/>
          <path d="M15 17H159C161.5 17 163 18.8 163 21.5V35H15V17Z" fill="#1B2838"/>
          <rect x="44" y="18" width="2" height="17" fill="#334155"/>
          <rect x="74" y="18" width="2" height="17" fill="#334155"/>
          <rect x="104" y="18" width="2" height="17" fill="#334155"/>
          <rect x="132" y="18" width="2.5" height="17" fill="#475569"/>
          <rect x="136.5" y="18.5" width="24.5" height="7" rx="1.5" fill="#090D14"/>
          <text x="148.8" y="24" text-anchor="middle" fill="#F8FAFC" font-family="monospace" font-size="6.4" font-weight="700">${code}</text>
          <path d="M10 35H116L104 49H10V35Z" fill="${accent}"/>
          <path d="M124 35H164V44H132L124 35Z" fill="${accent}"/>
          <rect x="28" y="38.5" width="5.5" height="6.5" rx="1.2" fill="#FFFFFF" fill-opacity="0.9" stroke="#0F172A" stroke-opacity="0.25" stroke-width="0.6"/>
          <text x="37" y="43.5" fill="#FFFFFF" font-family="sans-serif" font-size="5.5" font-weight="800" letter-spacing="0.25">${badgeText}</text>
          <rect x="152" y="45.5" width="10" height="3.5" rx="1" fill="#FFFFFF" stroke="#475569" stroke-width="0.7"/>
          <circle cx="46" cy="55" r="8.5" fill="#1E293B"/>
          <circle cx="46" cy="55" r="4.2" fill="#CBD5E1"/>
          <circle cx="46" cy="55" r="1.6" fill="#475569"/>
          <circle cx="136" cy="55" r="8.5" fill="#1E293B"/>
          <circle cx="136" cy="55" r="4.2" fill="#CBD5E1"/>
          <circle cx="136" cy="55" r="1.6" fill="#475569"/>
        </svg>
      `;
    }

    if (type === "move") {
      // Ônibus MOVE: teto prata, frente e faixa lateral amarelo-limão (#BED000), janelas panorâmicas e logo MOVE
      return `
        <svg class="bus-art-svg" viewBox="0 0 180 70" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Ônibus MOVE amarelo-limão linha ${code}">
          <ellipse cx="90" cy="64" rx="76" ry="3.5" fill="#0B3D60" fill-opacity="0.12"/>
          <!-- Carroceria principal prata/cinza -->
          <rect x="10" y="9" width="154" height="46" rx="8" fill="#D4DCE3" stroke="#7B8C9D" stroke-width="1.4"/>
          <!-- Teto aerodinâmico prata MOVE -->
          <path d="M22 9H156C160 9 164 12 164 16H14C14 12 17.5 9 22 9Z" fill="#EDF2F7"/>
          <!-- Faixa superior janelas escurecidas -->
          <path d="M16 17H158C161 17 163 19 163 22V35H16V17Z" fill="#1E293B"/>
          <!-- Divisórias das janelas -->
          <rect x="44" y="18" width="2" height="17" fill="#334155"/>
          <rect x="74" y="18" width="2" height="17" fill="#334155"/>
          <rect x="104" y="18" width="2" height="17" fill="#334155"/>
          <rect x="132" y="18" width="2.5" height="17" fill="#475569"/>
          <!-- Letreiro digital LED com número da linha -->
          <rect x="137" y="18.5" width="24" height="7" rx="1.5" fill="#090D14"/>
          <text x="149" y="24" text-anchor="middle" fill="#FDE047" font-family="monospace" font-size="6.4" font-weight="700">${code}</text>
          <!-- Faixa lateral e para-choque amarelo-limão MOVE (#BED000) -->
          <path d="M10 35H164V48C164 51.8 160.8 55 157 55H17C13.2 55 10 51.8 10 48V35Z" fill="#BED000"/>
          <!-- Saia inferior prata MOVE -->
          <path d="M12 46H126L134 55H17C13.8 55 12 52.8 12 49.5V46Z" fill="#B8C4CE"/>
          <!-- Texto MOVE lateral -->
          <circle cx="31" cy="40.5" r="3" fill="#1E5128"/>
          <text x="37" y="42.5" fill="#1B4332" font-family="sans-serif" font-size="6.5" font-weight="800" letter-spacing="0.4">MOVE</text>
          <!-- Farol dianteiro -->
          <path d="M153 41H163V45.5H155C153.8 45.5 153 44.6 153 43.4V41Z" fill="#FFFFFF" stroke="#475569" stroke-width="0.8"/>
          <!-- Rodas -->
          <circle cx="46" cy="55" r="8.5" fill="#1E293B"/>
          <circle cx="46" cy="55" r="4.2" fill="#CBD5E1"/>
          <circle cx="46" cy="55" r="1.6" fill="#475569"/>
          <circle cx="136" cy="55" r="8.5" fill="#1E293B"/>
          <circle cx="136" cy="55" r="4.2" fill="#CBD5E1"/>
          <circle cx="136" cy="55" r="1.6" fill="#475569"/>
        </svg>
      `;
    }

    if (type === "sup") {
      // Micro-ônibus Suplementar BH: amarelo-ouro (#EFB12D) + cinza
      return `
        <svg class="bus-art-svg" viewBox="0 0 180 70" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Micro-ônibus Suplementar linha ${code}">
          <ellipse cx="90" cy="64" rx="68" ry="3.5" fill="#0B3D60" fill-opacity="0.12"/>
          <rect x="20" y="11" width="136" height="44" rx="9" fill="#EFB12D" stroke="#B7791F" stroke-width="1.4"/>
          <path d="M26 19H150C153 19 155 21 155 24V35H26V19Z" fill="#1E293B"/>
          <rect x="58" y="20" width="2" height="15" fill="#334155"/>
          <rect x="92" y="20" width="2" height="15" fill="#334155"/>
          <rect x="124" y="20" width="2.5" height="15" fill="#475569"/>
          <rect x="129" y="20.5" width="24" height="7" rx="1.5" fill="#090D14"/>
          <text x="141" y="26" text-anchor="middle" fill="#FDE047" font-family="monospace" font-size="6.4" font-weight="700">${code}</text>
          <!-- Faixa cinza inferior -->
          <path d="M20 45H156V48C156 51.8 152.8 55 149 55H27C23.2 55 20 51.8 20 48V45Z" fill="#CBD5E1"/>
          <text x="32" y="42.5" fill="#4A2F05" font-family="sans-serif" font-size="5.8" font-weight="800" letter-spacing="0.3">SUPLEMENTAR BH</text>
          <rect x="146" y="40" width="9" height="4" rx="1.5" fill="#FFFFFF"/>
          <circle cx="52" cy="55" r="8" fill="#1E293B"/>
          <circle cx="52" cy="55" r="4" fill="#CBD5E1"/>
          <circle cx="128" cy="55" r="8" fill="#1E293B"/>
          <circle cx="128" cy="55" r="4" fill="#CBD5E1"/>
        </svg>
      `;
    }

    // Alimentadora / Convencional PBH: Cinza claro + Azul escuro PBH com faixa angular (conforme Foto 2 - 3151)
    return `
      <svg class="bus-art-svg" viewBox="0 0 180 70" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Ônibus Alimentador cinza e azul escuro linha ${code}">
        <ellipse cx="90" cy="64" rx="76" ry="3.5" fill="#0B3D60" fill-opacity="0.12"/>
        <!-- Carroceria base cinza claro -->
        <rect x="10" y="9" width="154" height="46" rx="8" fill="#D5DCE2" stroke="#64748B" stroke-width="1.4"/>
        <!-- Teto azul escuro PBH -->
        <path d="M18 9H156C160.4 9 164 12.6 164 17H10C10 12.6 13.6 9 18 9Z" fill="#0B3D60"/>
        <!-- Janelas escuras -->
        <path d="M15 17H159C161.5 17 163 18.8 163 21.5V35H15V17Z" fill="#1B2838"/>
        <rect x="44" y="18" width="2" height="17" fill="#334155"/>
        <rect x="74" y="18" width="2" height="17" fill="#334155"/>
        <rect x="104" y="18" width="2" height="17" fill="#334155"/>
        <rect x="132" y="18" width="2.5" height="17" fill="#475569"/>
        <!-- Letreiro LED com número da linha -->
        <rect x="136.5" y="18.5" width="24.5" height="7" rx="1.5" fill="#090D14"/>
        <text x="148.8" y="24" text-anchor="middle" fill="#F8FAFC" font-family="monospace" font-size="6.4" font-weight="700">${code}</text>
        <!-- Faixa diagonal azul escuro PBH (idêntica à foto do 3151) -->
        <path d="M10 35H116L104 49H10V35Z" fill="#0F3C66"/>
        <path d="M124 35H164V44H132L124 35Z" fill="#0F3C66"/>
        <!-- Detalhe escudo PBH + texto -->
        <rect x="30" y="38.5" width="5.5" height="6.5" rx="1.2" fill="#FACC15" stroke="#FFFFFF" stroke-width="0.6"/>
        <text x="39" y="43.5" fill="#FFFFFF" font-family="sans-serif" font-size="5.5" font-weight="800" letter-spacing="0.25">PREFEITURA DE BH</text>
        <!-- Grade cinza frontal + farol -->
        <rect x="152" y="45.5" width="10" height="3.5" rx="1" fill="#FFFFFF" stroke="#475569" stroke-width="0.7"/>
        <!-- Rodas -->
        <circle cx="46" cy="55" r="8.5" fill="#1E293B"/>
        <circle cx="46" cy="55" r="4.2" fill="#CBD5E1"/>
        <circle cx="46" cy="55" r="1.6" fill="#475569"/>
        <circle cx="136" cy="55" r="8.5" fill="#1E293B"/>
        <circle cx="136" cy="55" r="4.2" fill="#CBD5E1"/>
        <circle cx="136" cy="55" r="1.6" fill="#475569"/>
      </svg>
    `;
  }

  window.MEUBUSAO_BUS_ART = {
    detectFleetType,
    getFleetMeta,
    renderBusSvg,
  };
})();
