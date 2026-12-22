/* ==========================================================================
   Meu Busão — Central de Ajuda Interativa e Animada (100% Offline, SVG + CSS)
   Exibe 9 guias visuais animados sem dependências externas nem vídeos pesados.
   ========================================================================== */

(function () {
  "use strict";

  const HELP_TOPICS = [
    {
      id: "search",
      pill: "🔎 Busca & RMBH",
      title: "Busca Inteligente & Integração Metropolitana (RMBH)",
      summary:
        "Digite o número da linha, bairro ou cidade na barra superior para encontrar linhas municipais de BH (azul) e metropolitanas da RMBH (vermelho) ao mesmo tempo — sem colisão de numeração.",
      tips: [
        "Use o filtro Metropolitano para navegar nas 1.195 linhas da Grande BH (terminais Vilarinho, São Gabriel, Barreiro, Eldorado e mais).",
        "Linhas com o mesmo número (como 202 BH e 202 RMBH) ficam separadas e com favoritos independentes.",
        "Toque em qualquer resultado para abrir os horários, itinerário e mapa imediatamente.",
      ],
      tryLabel: "Testar busca agora",
      action: "focus_search",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação da busca inteligente com linhas BH e RMBH">
          <rect x="24" y="14" width="312" height="38" rx="19" fill="#FFFFFF" stroke="#0F5C91" stroke-width="2"/>
          <circle cx="48" cy="33" r="7" stroke="#0B3D60" stroke-width="2.2"/>
          <line x1="53" y1="38" x2="58" y2="43" stroke="#0B3D60" stroke-width="2.2" stroke-linecap="round"/>
          <text x="68" y="37" fill="#102030" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700" class="ha-type-text">5882 • Vilarinho</text>
          <rect x="176" y="24" width="2" height="18" fill="#0F5C91" class="ha-cursor"/>

          <g class="ha-slide-1">
            <rect x="24" y="66" width="312" height="44" rx="12" fill="#FFFFFF" stroke="#CBD5E1"/>
            <rect x="36" y="76" width="54" height="24" rx="7" fill="#0B3D60"/>
            <text x="63" y="92" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700">5102</text>
            <text x="102" y="87" fill="#102030" font-family="Plus Jakarta Sans, sans-serif" font-size="11.5" font-weight="800">UFMG / Santo Antônio</text>
            <text x="102" y="101" fill="#64748B" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="600">BH • SUMOB / BHTrans</text>
          </g>

          <g class="ha-slide-2">
            <rect x="24" y="118" width="312" height="44" rx="12" fill="#FEF2F2" stroke="#FCA5A5"/>
            <rect x="36" y="128" width="54" height="24" rx="7" fill="#B91C1C"/>
            <text x="63" y="144" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700">5882</text>
            <text x="102" y="139" fill="#7F1D1D" font-family="Plus Jakarta Sans, sans-serif" font-size="11.5" font-weight="800">Lagoa Santa / Term. Vilarinho</text>
            <rect x="102" y="145" width="36" height="12" rx="6" fill="#B91C1C"/>
            <text x="120" y="154" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="7.2" font-weight="800">RMBH</text>
            <text x="144" y="154" fill="#991B1B" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="600">Metropolitano • Integração</text>
          </g>
        </svg>`,
    },
    {
      id: "nextbus",
      pill: "⏱️ Próximo",
      title: "Próximo Ônibus Agora & Feriados Automáticos",
      summary:
        "Ao abrir uma linha, o painel verde destaca imediatamente o próximo horário que vai sair, quanto tempo falta e identifica automaticamente se hoje é Dia Útil, Sábado, Domingo ou Feriado.",
      tips: [
        "Use os botões Dia Útil / Sábado / Dom / Feriado para consultar outros dias.",
        "No computador, os horários ficam lado a lado com o mapa da linha.",
        "Toque em qualquer horário da grade para ver a previsão de chegada ou criar um alarme.",
      ],
      tryLabel: "Abrir uma linha agora",
      action: "open_sample_line",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação do card próximo ônibus">
          <g class="ha-days">
            <rect x="34" y="14" width="88" height="24" rx="12" fill="#E2E8F0"/>
            <text x="78" y="30" text-anchor="middle" fill="#475569" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="700">Dia Útil</text>
            <rect x="136" y="14" width="88" height="24" rx="12" fill="#E2E8F0"/>
            <text x="180" y="30" text-anchor="middle" fill="#475569" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="700">Sábado</text>
            <rect x="238" y="14" width="88" height="24" rx="12" fill="#0B3D60" class="ha-pulse-soft"/>
            <text x="282" y="30" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="800">Dom / Fer. • HOJE</text>
          </g>

          <rect x="34" y="50" width="292" height="106" rx="16" fill="url(#helpGreenGrad)"/>
          <defs>
            <linearGradient id="helpGreenGrad" x1="34" y1="50" x2="326" y2="156" gradientUnits="userSpaceOnUse">
              <stop stop-color="#0E9F6E"/>
              <stop offset="1" stop-color="#065F46"/>
            </linearGradient>
          </defs>
          <circle cx="56" cy="70" r="5" fill="#A7F3D0" class="ha-pulse-ring"/>
          <text x="68" y="74" fill="#ECFDF5" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="800" letter-spacing="0.5">PRÓXIMA SAÍDA AGORA</text>
          <rect x="228" y="60" width="84" height="21" rx="10.5" fill="rgba(255,255,255,0.2)"/>
          <text x="270" y="74" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="800">Sai em 8 min</text>

          <text x="52" y="118" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="36" font-weight="800">08:45</text>
          <text x="178" y="114" fill="#D1FAE5" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700">Próximo: 09:05</text>
          <text x="178" y="128" fill="#A7F3D0" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5">Intervalo médio: 20 min</text>

          <rect x="52" y="138" width="256" height="6" rx="3" fill="rgba(255,255,255,0.25)"/>
          <rect x="52" y="138" width="256" height="6" rx="3" fill="#A7F3D0" class="ha-progress-bar"/>
        </svg>`,
    },
    {
      id: "mystop",
      pill: "📍 Meu Ponto",
      title: "Meu Ponto — Previsão no Seu Ponto",
      summary:
        "Marque a rua ou parada onde você costuma embarcar na aba Itinerário. O Meu Busão calcula automaticamente quanto tempo o ônibus leva do ponto inicial até você.",
      tips: [
        "Cada sentido e modalidade guarda o seu próprio Meu Ponto.",
        "Na tela de Horários passa a aparecer o horário estimado de passagem na sua parada.",
        "Em BH, o card também cruza com o GPS ao vivo para estimar a aproximação real.",
      ],
      tryLabel: "Ver no Itinerário",
      action: "open_itinerary",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação de marcação do Meu Ponto no itinerário">
          <line x1="48" y1="88" x2="312" y2="88" stroke="#CBD5E1" stroke-width="6" stroke-linecap="round"/>
          <line x1="48" y1="88" x2="220" y2="88" stroke="#0F5C91" stroke-width="6" stroke-linecap="round" class="ha-route-draw"/>
          <circle cx="48" cy="88" r="9" fill="#0B3D60"/>
          <text x="48" y="114" text-anchor="middle" fill="#475569" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="700">Saída</text>
          <circle cx="132" cy="88" r="7" fill="#FFFFFF" stroke="#0F5C91" stroke-width="3"/>
          <text x="132" y="114" text-anchor="middle" fill="#64748B" font-family="Plus Jakarta Sans, sans-serif" font-size="9">+9 min</text>
          <circle cx="220" cy="88" r="10" fill="#0E9F6E" stroke="#FFFFFF" stroke-width="3"/>
          <text x="220" y="114" text-anchor="middle" fill="#065F46" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="800">Meu Ponto</text>
          <circle cx="312" cy="88" r="8" fill="#FFFFFF" stroke="#94A3B8" stroke-width="3"/>
          <text x="312" y="114" text-anchor="middle" fill="#64748B" font-family="Plus Jakarta Sans, sans-serif" font-size="9">Ponto Final</text>

          <g class="ha-pin-drop">
            <path d="M220 26C210 26 202 34 202 44C202 57 220 74 220 74C220 74 238 57 238 44C238 34 230 26 220 26Z" fill="#E87722" stroke="#FFFFFF" stroke-width="2.5"/>
            <circle cx="220" cy="43" r="6" fill="#FFFFFF"/>
          </g>

          <rect x="92" y="128" width="176" height="32" rx="16" fill="#ECFDF5" stroke="#6EE7B7"/>
          <text x="180" y="148" text-anchor="middle" fill="#065F46" font-family="Plus Jakarta Sans, sans-serif" font-size="11" font-weight="800">⏱️ Passa no seu ponto em ~14 min</text>
        </svg>`,
    },
    {
      id: "gps",
      pill: "🛰️ GPS ao Vivo",
      title: "Ônibus Circulando no Mapa (GPS ao Vivo PBH)",
      summary:
        "No mapa das linhas municipais de Belo Horizonte, toque em “🚌 Ao vivo” para acompanhar os ônibus circulando naquele momento — sem poluição visual de veículos parados no ponto final.",
      tips: [
        "Os marcadores verdes atualizam automaticamente enquanto você está com o mapa aberto.",
        "Toque em um marcador verde para ver número do veículo, velocidade e última atualização.",
        "Linhas metropolitanas (RMBH) exibem o trajeto completo no mapa, pois o DER-MG ainda não publica GPS aberto.",
      ],
      tryLabel: "Ver mapa ao vivo",
      action: "open_map",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação do GPS de ônibus circulando no mapa">
          <rect x="20" y="12" width="320" height="150" rx="14" fill="#E8EEF5" stroke="#CBD5E1"/>
          <path d="M20 55H340M20 115H340M90 12V162M190 12V162M275 12V162" stroke="#FFFFFF" stroke-width="4" opacity="0.8"/>
          <path id="help-gps-path" d="M46 132 C 110 132, 118 48, 195 48 C 258 48, 250 112, 314 112" stroke="#0F5C91" stroke-width="5.5" stroke-linecap="round" fill="none"/>
          <circle cx="46" cy="132" r="7" fill="#0B3D60" stroke="#FFFFFF" stroke-width="2"/>
          <circle cx="314" cy="112" r="7" fill="#DC2626" stroke="#FFFFFF" stroke-width="2"/>

          <g class="ha-bus-move">
            <circle cx="0" cy="0" r="17" fill="#0E9F6E" fill-opacity="0.22" class="ha-pulse-ring"/>
            <circle cx="0" cy="0" r="11" fill="#0E9F6E" stroke="#FFFFFF" stroke-width="2.5"/>
            <rect x="-5" y="-4" width="10" height="7" rx="1.8" fill="#FFFFFF"/>
            <circle cx="-2.5" cy="4.2" r="1.2" fill="#FFFFFF"/>
            <circle cx="2.5" cy="4.2" r="1.2" fill="#FFFFFF"/>
          </g>

          <rect x="220" y="20" width="108" height="24" rx="12" fill="#0E9F6E"/>
          <circle cx="234" cy="32" r="4" fill="#A7F3D0" class="ha-pulse-ring"/>
          <text x="278" y="36" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="800">Em circulação</text>
        </svg>`,
    },
    {
      id: "route",
      pill: "🧭 Como Ir",
      title: "Como Ir — Rotas Diretas e com 1 Baldeação",
      summary:
        "Informe sua origem e destino (ou use seu GPS) para descobrir exatamente quais linhas pegar. Em BH, o planejador já combina linhas municipais e metropolitanas da RMBH.",
      tips: [
        "Você pode ligar ou desligar a integração metropolitana (RMBH) a qualquer momento.",
        "Terminais como Vilarinho, São Gabriel, Eldorado e Barreiro são priorizados nas baldeações.",
        "Toque em “Horários” em qualquer trecho sugerido para ver o próximo ônibus daquele sentido.",
      ],
      tryLabel: "Abrir Como Ir",
      action: "mode_route",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação do planejador Como Ir com 1 baldeação">
          <rect x="24" y="24" width="312" height="126" rx="16" fill="#FFFFFF" stroke="#E2E8F0"/>
          <circle cx="58" cy="88" r="11" fill="#0F5C91"/>
          <text x="58" y="114" text-anchor="middle" fill="#334155" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="700">Origem</text>

          <line x1="72" y1="88" x2="164" y2="88" stroke="#0B3D60" stroke-width="5" stroke-dasharray="6 5" class="ha-dash-flow"/>
          <rect x="92" y="54" width="54" height="22" rx="7" fill="#0B3D60" class="ha-slide-1"/>
          <text x="119" y="69" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700">51</text>

          <circle cx="180" cy="88" r="14" fill="#FFF7ED" stroke="#E87722" stroke-width="3" class="ha-pulse-soft"/>
          <text x="180" y="92" text-anchor="middle" fill="#C2410C" font-family="Plus Jakarta Sans, sans-serif" font-size="11" font-weight="800">⇄</text>
          <text x="180" y="116" text-anchor="middle" fill="#C2410C" font-family="Plus Jakarta Sans, sans-serif" font-size="9.2" font-weight="800">Terminal</text>

          <line x1="196" y1="88" x2="288" y2="88" stroke="#B91C1C" stroke-width="5" stroke-dasharray="6 5" class="ha-dash-flow"/>
          <rect x="214" y="54" width="56" height="22" rx="7" fill="#B91C1C" class="ha-slide-2"/>
          <text x="242" y="69" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700">5882</text>

          <circle cx="302" cy="88" r="11" fill="#0E9F6E"/>
          <text x="302" y="114" text-anchor="middle" fill="#065F46" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="700">Destino</text>

          <text x="180" y="138" text-anchor="middle" fill="#64748B" font-family="Plus Jakarta Sans, sans-serif" font-size="9.8" font-weight="600">Integração BH ↔ Metropolitano em 1 baldeação</text>
        </svg>`,
    },
    {
      id: "nearby",
      pill: "📍 Perto de Mim",
      title: "Linhas Perto de Mim (Raio de 300 m até 1 km)",
      summary:
        "Descubra todas as paradas e linhas que passam perto da sua localização atual — ou teste pontos famosos de BH como Praça Sete, Savassi, Pampulha e Estação Barreiro.",
      tips: [
        "Ajuste o raio entre 300 m, 500 m, 750 m e 1 km conforme preferir caminhar.",
        "Chips azuis indicam linhas municipais e chips vermelhos indicam linhas metropolitanas (RMBH).",
        "Toque em qualquer linha para pular direto ao próximo horário dela.",
      ],
      tryLabel: "Abrir Perto de Mim",
      action: "mode_nearby",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação do radar Perto de Mim">
          <circle cx="180" cy="88" r="24" stroke="#0E9F6E" stroke-width="2" class="ha-radar-1"/>
          <circle cx="180" cy="88" r="46" stroke="#0E9F6E" stroke-width="1.8" class="ha-radar-2"/>
          <circle cx="180" cy="88" r="68" stroke="#0E9F6E" stroke-width="1.4" opacity="0.45"/>
          <circle cx="180" cy="88" r="10" fill="#0E9F6E" stroke="#FFFFFF" stroke-width="3"/>

          <g class="ha-slide-1">
            <rect x="66" y="42" width="58" height="22" rx="11" fill="#0B3D60"/>
            <text x="95" y="57" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="10" font-weight="700">5102</text>
          </g>
          <g class="ha-slide-2">
            <rect x="236" y="48" width="66" height="22" rx="11" fill="#B91C1C"/>
            <text x="269" y="63" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="10" font-weight="700">1771</text>
          </g>
          <g class="ha-slide-1">
            <rect x="74" y="114" width="54" height="22" rx="11" fill="#0F5C91"/>
            <text x="101" y="129" text-anchor="middle" fill="#FFFFFF" font-family="JetBrains Mono, monospace" font-size="10" font-weight="700">8106</text>
          </g>
          <g class="ha-slide-2">
            <rect x="230" y="112" width="60" height="22" rx="11" fill="#BED000"/>
            <text x="260" y="127" text-anchor="middle" fill="#1B4332" font-family="JetBrains Mono, monospace" font-size="10" font-weight="800">MOVE</text>
          </g>
        </svg>`,
    },
    {
      id: "alarms",
      pill: "★ & Alarmes",
      title: "Favoritas, Tela Inicial e Alarmes",
      summary:
        "Favorite suas linhas do dia a dia (★), fixe suas principais na barra rápida ou para abrir direto ao iniciar o app, e crie alarmes para ser avisado minutos antes de sair.",
      tips: [
        "O app lembra automaticamente o último sentido/modalidade salvo na linha favorita.",
        "Configure avisos de 0 a 30 minutos antes da saída (uma vez, dias úteis ou todo dia).",
        "No app Android os alarmes disparam com notificação nativa mesmo com a tela apagada.",
      ],
      tryLabel: "Abrir meus Alarmes",
      action: "open_alarms",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação de favoritas e alarmes">
          <rect x="34" y="26" width="292" height="52" rx="14" fill="#FFFFFF" stroke="#CBD5E1"/>
          <path d="M68 40L72 48L81 49L74.5 55L76 64L68 59.5L60 64L61.5 55L55 49L64 48L68 40Z" fill="#F59E0B" class="ha-pulse-soft"/>
          <text x="94" y="50" fill="#102030" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="800">Linha favoritada e fixada!</text>
          <text x="94" y="65" fill="#64748B" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5">Abre direto na tela inicial ao entrar</text>

          <rect x="34" y="96" width="292" height="54" rx="14" fill="#FFFBEB" stroke="#FCD34D"/>
          <g class="ha-bell" transform="translate(68, 123)">
            <path d="M0 -13C-6.5 -13 -11 -8 -11 -1V6L-15 10H15L11 6V-1C11 -8 6.5 -13 0 -13Z" fill="#D97706"/>
            <circle cx="0" cy="13" r="3.5" fill="#92400E"/>
          </g>
          <text x="96" y="120" fill="#92400E" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="800">Alarme: 10 min antes</text>
          <text x="96" y="136" fill="#B45309" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5">“Hora de sair para pegar o ônibus das 07:30!”</text>
        </svg>`,
    },
    {
      id: "cities",
      pill: "🌎 Cidades & Relatos",
      title: "Multi-Cidades & Relatos dos Passageiros",
      summary:
        "Troque de cidade tocando no nome da cidade no topo do app ou em Configurações. Dentro de cada linha, compartilhe a situação real do ônibus (lotação, atraso, ar) com 1 toque.",
      tips: [
        "Cidades ativas: Belo Horizonte, Grande BH (RMBH), Contagem, Juiz de Fora, Betim e Montes Claros.",
        "Cada cidade mantém seus próprios favoritos, alarmes, notícias e canal de ouvidoria.",
        "Relatos usam apenas tags pré-definidas (sem texto livre) e expiram automaticamente após o trajeto.",
      ],
      tryLabel: "Ver cidades disponíveis",
      action: "open_cities",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação de cidades e relatos rápidos">
          <g class="ha-slide-1">
            <rect x="28" y="20" width="96" height="30" rx="15" fill="#0B3D60"/>
            <text x="76" y="39" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700">BH + RMBH</text>
            <rect x="132" y="20" width="96" height="30" rx="15" fill="#0F5C91"/>
            <text x="180" y="39" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700">Contagem</text>
            <rect x="236" y="20" width="96" height="30" rx="15" fill="#155E75"/>
            <text x="284" y="39" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700">Juiz de Fora</text>
          </g>
          <g class="ha-slide-2">
            <rect x="78" y="58" width="96" height="28" rx="14" fill="#0E7490"/>
            <text x="126" y="76" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700">Betim</text>
            <rect x="186" y="58" width="106" height="28" rx="14" fill="#334155"/>
            <text x="239" y="76" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700">Montes Claros</text>
          </g>

          <rect x="34" y="102" width="292" height="54" rx="14" fill="#FFFFFF" stroke="#CBD5E1"/>
          <rect x="48" y="116" width="84" height="26" rx="13" fill="#FEE2E2" stroke="#FCA5A5" class="ha-pulse-soft"/>
          <text x="90" y="133" text-anchor="middle" fill="#991B1B" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="800">🥵 Cheio</text>
          <rect x="140" y="116" width="86" height="26" rx="13" fill="#FEF3C7" stroke="#FCD34D"/>
          <text x="183" y="133" text-anchor="middle" fill="#92400E" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="800">⏰ Atraso</text>
          <rect x="234" y="116" width="78" height="26" rx="13" fill="#DCFCE7" stroke="#86EFAC"/>
          <text x="273" y="133" text-anchor="middle" fill="#166534" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="800">❄️ Ar OK</text>
        </svg>`,
    },
    {
      id: "tripshare",
      pill: "🏠 A caminho",
      title: "Estou a Caminho — Compartilhe sua Viagem",
      summary:
        "Volta tarde ou quer tranquilizar alguém? Na tela de qualquer linha, toque em \"Estou a caminho de casa\" para enviar no WhatsApp a linha, horário, previsão, destino e localização GPS — sem sair do app.",
      tips: [
        "Salve um contato de confiança (ex.: Mãe, Esposa) no próprio aparelho para abrir direto a conversa.",
        "A barra verde no topo permite atualizar a posição com 1 toque ou enviar \"Cheguei bem!\" ao descer.",
        "A localização é usada só no seu aparelho e enviada apenas para quem você escolher.",
      ],
      tryLabel: "Testar na linha",
      action: "open_trip_share",
      svg: `
        <svg class="help-anim-svg" viewBox="0 0 360 175" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Animação do envio Estou a caminho de casa pelo WhatsApp">
          <rect x="24" y="18" width="312" height="44" rx="14" fill="#ECFDF5" stroke="#10B981" stroke-width="2"/>
          <circle cx="52" cy="40" r="10" fill="#10B981" class="ha-pulse-soft"/>
          <text x="52" y="44" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="11" font-weight="800">🏠</text>
          <text x="72" y="37" fill="#064E3B" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="800">Estou a caminho de casa</text>
          <text x="72" y="51" fill="#047857" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="600">Linha • Horário • Previsão • GPS</text>

          <g class="ha-slide-1">
            <rect x="24" y="74" width="212" height="58" rx="14" fill="#DCFCE7" stroke="#86EFAC"/>
            <text x="38" y="92" fill="#14532D" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="800">🏠 Estou a caminho!</text>
            <text x="38" y="106" fill="#166534" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="600">🚌 Linha 5102 • 🕒 21:40 (~12 min)</text>
            <text x="38" y="120" fill="#15803D" font-family="Plus Jakarta Sans, sans-serif" font-size="9" font-weight="600">🗺️ maps.google.com/?q=...</text>
          </g>

          <g class="ha-slide-2">
            <rect x="248" y="74" width="88" height="58" rx="14" fill="#065F46"/>
            <text x="292" y="99" text-anchor="middle" fill="#6EE7B7" font-family="Plus Jakarta Sans, sans-serif" font-size="15" font-weight="800">✓✓</text>
            <text x="292" y="117" text-anchor="middle" fill="#FFFFFF" font-family="Plus Jakarta Sans, sans-serif" font-size="9.5" font-weight="700">WhatsApp</text>
          </g>

          <rect x="24" y="142" width="312" height="22" rx="11" fill="#047857"/>
          <circle cx="40" cy="153" r="4" fill="#6EE7B7" class="ha-pulse-ring"/>
          <text x="52" y="157" fill="#ECFDF5" font-family="Plus Jakarta Sans, sans-serif" font-size="9.2" font-weight="700">Barra ativa: 📍 Atualizar   |   ✅ Cheguei bem</text>
        </svg>`,
    },
  ];

  let activeIdx = 0;
  let initialized = false;
  let onActionCb = null;
  let touchStartX = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function renderStep() {
    const topic = HELP_TOPICS[activeIdx] || HELP_TOPICS[0];
    const pillsWrap = $("help-topic-pills");
    const stage = $("help-stage");
    const content = $("help-step-content");
    const counter = $("help-step-counter");
    const btnPrev = $("btn-help-prev");
    const btnNext = $("btn-help-next");
    const btnTry = $("btn-help-try-now");

    if (counter) {
      counter.textContent = `${activeIdx + 1} de ${HELP_TOPICS.length}`;
    }
    if (pillsWrap) {
      pillsWrap.innerHTML = HELP_TOPICS.map(
        (t, idx) =>
          `<button class="help-pill ${idx === activeIdx ? "active" : ""}" type="button" role="tab" aria-selected="${idx === activeIdx}" data-help-idx="${idx}">${t.pill}</button>`
      ).join("");
      const actBtn = pillsWrap.querySelector(".help-pill.active");
      if (actBtn && typeof actBtn.scrollIntoView === "function") {
        actBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    }
    if (stage) {
      stage.innerHTML = topic.svg;
    }
    if (content) {
      const tipsHtml = topic.tips.map((tip) => `<li>${tip}</li>`).join("");
      content.innerHTML = `
        <h3 class="help-step-title">${topic.title}</h3>
        <p class="help-step-summary">${topic.summary}</p>
        <ul class="help-step-tips">${tipsHtml}</ul>
      `;
    }
    if (btnPrev) btnPrev.disabled = activeIdx === 0;
    if (btnNext) {
      btnNext.textContent = activeIdx === HELP_TOPICS.length - 1 ? "Concluir ✓" : "Próximo →";
    }
    if (btnTry) {
      btnTry.textContent = `🎯 ${topic.tryLabel || "Testar agora"}`;
    }
  }

  function open(topicIdOrIndex) {
    const modal = $("help-modal");
    if (!modal) return;
    if (typeof topicIdOrIndex === "number" && topicIdOrIndex >= 0 && topicIdOrIndex < HELP_TOPICS.length) {
      activeIdx = topicIdOrIndex;
    } else if (typeof topicIdOrIndex === "string" && topicIdOrIndex.trim()) {
      const found = HELP_TOPICS.findIndex((t) => t.id === topicIdOrIndex.trim());
      if (found >= 0) activeIdx = found;
    }
    renderStep();
    modal.classList.remove("hidden");
  }

  function close() {
    const modal = $("help-modal");
    if (modal) modal.classList.add("hidden");
  }

  function goStep(delta) {
    const next = activeIdx + delta;
    if (next < 0) return;
    if (next >= HELP_TOPICS.length) {
      close();
      return;
    }
    activeIdx = next;
    renderStep();
  }

  function init(options = {}) {
    if (typeof options.onAction === "function") {
      onActionCb = options.onAction;
    }
    if (initialized) return;
    initialized = true;

    const modal = $("help-modal");
    const btnClose = $("btn-close-help-modal");
    const btnPrev = $("btn-help-prev");
    const btnNext = $("btn-help-next");
    const btnTry = $("btn-help-try-now");
    const pillsWrap = $("help-topic-pills");
    const stage = $("help-stage");

    if (btnClose) btnClose.addEventListener("click", close);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) close();
      });
    }
    if (btnPrev) btnPrev.addEventListener("click", () => goStep(-1));
    if (btnNext) btnNext.addEventListener("click", () => goStep(1));
    if (btnTry) {
      btnTry.addEventListener("click", () => {
        const topic = HELP_TOPICS[activeIdx];
        close();
        if (topic && onActionCb) {
          onActionCb(topic.action, topic.id);
        }
      });
    }
    if (pillsWrap) {
      pillsWrap.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-help-idx]");
        if (!btn) return;
        activeIdx = Number(btn.dataset.helpIdx || 0);
        renderStep();
      });
    }
    if (stage) {
      stage.addEventListener("touchstart", (e) => {
        if (e.touches && e.touches[0]) touchStartX = e.touches[0].clientX;
      }, { passive: true });
      stage.addEventListener("touchend", (e) => {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(dx) > 45) {
          goStep(dx < 0 ? 1 : -1);
        }
      }, { passive: true });
    }
    document.addEventListener("keydown", (e) => {
      if (!modal || modal.classList.contains("hidden")) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") goStep(1);
      else if (e.key === "ArrowLeft") goStep(-1);
    });
  }

  window.MEUBUSAO_HELP = {
    topics: HELP_TOPICS,
    init,
    open,
    close,
  };
})();
