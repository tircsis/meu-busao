/* ==========================================================================
   Meu Busão — Apresentação Interativa (Onboarding Tour em 5 Etapas)
   Exibida automaticamente uma única vez após o novo usuário escolher a cidade.
   100% offline, HTML/CSS/SVG leves, com opção de Pular e replay nas Configurações.
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_ONBOARDING = "meubusao_onboarding_done_v1";
  const TOTAL_STEPS = 5;

  const STOPS_DEMO = [
    { name: "Ponto Inicial", street: "Estação / Terminal", offset: 0 },
    { name: "Parada Central", street: "Av. Afonso Pena, 1200", offset: 11 },
    { name: "Av. Principal", street: "Praça do Bairro, 45", offset: 18 },
  ];

  const DEPARTURES_DEMO = [
    { hh: 7, mm: 10, countdown: "Sai em 4 min", progress: 72 },
    { hh: 7, mm: 25, countdown: "Sai em 19 min", progress: 35 },
  ];

  let initialized = false;
  let onFinishCb = null;
  let onOpenHelpCb = null;
  let touchStartX = 0;

  let tourState = {
    step: 0,
    cityName: "Belo Horizonte",
    sampleCode: "5102",
    sampleName: "UFMG / Santo Antônio",
    searchPicked: false,
    favDone: false,
    pinnedDone: false,
    stopIdx: 1,
    stopTapped: false,
    depIdx: 0,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtHHMM(h, m) {
    const total = (h * 60 + m) % 1440;
    const hh = String(Math.floor(total / 60)).padStart(2, "0");
    const mm = String(total % 60).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function hasCompleted() {
    try {
      const raw = localStorage.getItem(STORAGE_ONBOARDING);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.done === true);
    } catch {
      return false;
    }
  }

  function markCompleted(reason = "completed") {
    try {
      localStorage.setItem(
        STORAGE_ONBOARDING,
        JSON.stringify({ done: true, reason, ts: Date.now() })
      );
    } catch {
      // ignore storage errors
    }
  }

  function renderProgress() {
    const bar = $("onboarding-progress");
    const counter = $("onboarding-counter");
    if (counter) {
      counter.textContent = `${tourState.step + 1} de ${TOTAL_STEPS}`;
    }
    if (bar) {
      bar.innerHTML = Array.from({ length: TOTAL_STEPS })
        .map((_, idx) => {
          const cls =
            idx < tourState.step
              ? "ob-seg is-done"
              : idx === tourState.step
                ? "ob-seg is-active"
                : "ob-seg";
          return `<button type="button" class="${cls}" data-ob-jump="${idx}" aria-label="Ir para etapa ${idx + 1}"></button>`;
        })
        .join("");
    }
  }

  function renderStepStage() {
    const code = escapeHtml(tourState.sampleCode);
    const name = escapeHtml(tourState.sampleName);
    const city = escapeHtml(tourState.cityName);

    if (tourState.step === 0) {
      return `
        <div class="ob-phone-mock ob-anim-in">
          <div class="ob-mock-topbar">
            <span>📍 ${city}</span>
            <span class="ob-mock-badge">Busca rápida</span>
          </div>
          <div class="ob-search-bar">
            <span class="ob-search-ico" aria-hidden="true">🔎</span>
            <span class="ob-type-text">${code}</span>
            <span class="ob-caret" aria-hidden="true"></span>
          </div>
          <button type="button" class="ob-result-card ${tourState.searchPicked ? "is-picked" : "ob-pulse-card"}" data-ob-action="pick-line">
            <span class="ob-line-pill">${code}</span>
            <span class="ob-result-text">
              <strong>${name}</strong>
              <small>${tourState.searchPicked ? "✓ Linha selecionada! Agora avance →" : "Toque aqui para abrir a linha"}</small>
            </span>
            <span class="ob-result-arrow" aria-hidden="true">${tourState.searchPicked ? "✓" : "→"}</span>
          </button>
          ${
            tourState.searchPicked
              ? `<div class="ob-inline-feedback ob-pop-in">🎉 Ótimo! Você abriu a linha <strong>${code}</strong> em 1 toque.</div>`
              : `<div class="ob-tap-hint">👆 Experimente tocar no cartão da linha acima</div>`
          }
        </div>
      `;
    }

    if (tourState.step === 1) {
      return `
        <div class="ob-phone-mock ob-anim-in">
          <div class="ob-startup-bar ${tourState.pinnedDone ? "is-visible ob-pop-in" : ""}">
            ${
              tourState.pinnedDone
                ? `<span>📌 Início:</span><span class="ob-pin-chip">${code}</span>`
                : `<span>📌 Início: nenhuma linha fixada</span>`
            }
          </div>
          <div class="ob-line-head-mock">
            <div class="ob-line-id">
              <span class="ob-line-pill">${code}</span>
              <div class="ob-line-id-text">
                <strong>${name}</strong>
                <small>${city}</small>
              </div>
            </div>
            <button type="button" class="ob-star-btn ${tourState.favDone ? "is-active" : "ob-pulse-card"}" data-ob-action="toggle-fav" aria-label="Favoritar linha de exemplo">
              ${tourState.favDone ? "★" : "☆"}
            </button>
          </div>
          ${
            tourState.favDone
              ? `
                <div class="ob-pin-prompt ob-pop-in">
                  <div class="ob-pin-prompt-msg">
                    ${
                      tourState.pinnedDone
                        ? `✅ Fixada! A linha <strong>${code}</strong> vai abrir direto ao iniciar o app.`
                        : `★ Linha salva nos favoritos! Deseja abrir direto na tela principal?`
                    }
                  </div>
                  ${
                    tourState.pinnedDone
                      ? `<div class="ob-inline-feedback" style="margin-top:6px;">🎉 Pronto para abrir mais rápido todos os dias!</div>`
                      : `<button type="button" class="ob-pin-cta ob-pulse-card" data-ob-action="pin-startup">📌 Sim, abrir ao iniciar</button>`
                  }
                </div>
              `
              : `<div class="ob-tap-hint">👆 Toque na estrela ☆ acima para favoritar a linha</div>`
          }
        </div>
      `;
    }

    if (tourState.step === 2) {
      const selectedStop = STOPS_DEMO[tourState.stopIdx] || STOPS_DEMO[1];
      const pct = tourState.stopIdx === 0 ? 8 : tourState.stopIdx === 1 ? 52 : 96;
      return `
        <div class="ob-phone-mock ob-anim-in">
          <div class="ob-tabs-mock">
            <span>Horários</span>
            <span class="is-active">Itinerário</span>
          </div>
          <div class="ob-route-track" aria-hidden="true">
            <div class="ob-route-track-fill" style="width:${pct}%"></div>
          </div>
          <div class="ob-stops-list">
            ${STOPS_DEMO.map((st, idx) => {
              const isSelected = idx === tourState.stopIdx;
              return `
                <button type="button" class="ob-stop-item ${isSelected ? "is-selected" : ""}" data-ob-stop="${idx}">
                  <span class="ob-stop-dot" aria-hidden="true">${isSelected ? "📍" : ""}</span>
                  <span class="ob-stop-info">
                    <strong>${escapeHtml(st.name)}</strong>
                    <small>${escapeHtml(st.street)}</small>
                  </span>
                  <span class="ob-stop-offset">${isSelected ? "Meu Ponto • " : ""}+${st.offset} min</span>
                </button>
              `;
            }).join("")}
          </div>
          <div class="ob-inline-feedback ob-pop-in">
            ${
              tourState.stopTapped
                ? `✓ Marcado: <strong>${escapeHtml(selectedStop.name)}</strong> (+${selectedStop.offset} min do ponto inicial).`
                : `👆 Toque em qualquer parada para testar o <strong>Meu Ponto</strong>`
            }
          </div>
        </div>
      `;
    }

    if (tourState.step === 3) {
      const selectedStop = STOPS_DEMO[tourState.stopIdx] || STOPS_DEMO[1];
      const dep = DEPARTURES_DEMO[tourState.depIdx] || DEPARTURES_DEMO[0];
      const depStr = fmtHHMM(dep.hh, dep.mm);
      const stopStr = fmtHHMM(dep.hh, dep.mm + selectedStop.offset);
      return `
        <div class="ob-phone-mock ob-anim-in">
          <div class="ob-next-card">
            <div class="ob-next-top">
              <span>PRÓXIMA SAÍDA AGORA</span>
              <span class="ob-next-pill">${escapeHtml(dep.countdown)}</span>
            </div>
            <div class="ob-next-main">
              <strong class="ob-next-time">${depStr}</strong>
              <button type="button" class="ob-next-switch" data-ob-action="toggle-dep">
                ${tourState.depIdx === 0 ? "Ver próximo →" : "← Voltar horário"}
              </button>
            </div>
            <div class="ob-next-bar">
              <div class="ob-next-bar-fill" style="width:${dep.progress}%"></div>
            </div>
          </div>

          <div class="ob-bus-journey" aria-hidden="true">
            <span class="ob-journey-label">Saída ${depStr}</span>
            <div class="ob-journey-line">
              <div class="ob-journey-bus">🚌</div>
            </div>
            <span class="ob-journey-label is-green">📍 ${stopStr}</span>
          </div>

          <div class="ob-mystop-card ob-pop-in">
            <div class="ob-mystop-head">
              <span>📍 NO SEU PONTO • ${escapeHtml(selectedStop.name)}</span>
              <span class="ob-mystop-off">+${selectedStop.offset} min</span>
            </div>
            <div class="ob-mystop-body">
              <strong class="ob-mystop-time">${stopStr}</strong>
              <span class="ob-mystop-note">Horário estimado de passagem na sua parada</span>
            </div>
          </div>
        </div>
      `;
    }

    // Etapa 5 — Configurações → Central de Ajuda
    return `
      <div class="ob-phone-mock ob-anim-in">
        <div class="ob-app-header-mock">
          <div class="ob-app-brand">
            <span class="ob-app-logo">🚌</span>
            <div>
              <strong>Meu Busão</strong>
              <small>${city}</small>
            </div>
          </div>
          <span class="ob-gear-btn ob-pulse-card" aria-hidden="true">⚙️</span>
        </div>
        <div class="ob-arrow-down" aria-hidden="true">↓ Abra o menu Configurações</div>
        <div class="ob-settings-preview ob-pop-in">
          <div class="ob-settings-card-mock">
            <strong>❓ Central de Ajuda & Guia Animado</strong>
            <p>9 guias visuais interativos: busca, RMBH, Meu Ponto, GPS ao vivo, Como Ir, Perto de Mim, alarmes, relatos e <strong>"Estou a caminho."</strong></p>
            <button type="button" class="ob-open-help-link" data-ob-action="open-help">
              ❓ Abrir Central de Ajuda agora
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function renderStepCopy() {
    const city = escapeHtml(tourState.cityName);
    const copies = [
      {
        title: "1. Pesquise sua linha",
        summary: `Em <strong>${city}</strong>, digite o número ou bairro na barra de busca para encontrar horários, itinerário e mapa em segundos.`,
      },
      {
        title: "2. Favorite e fixe na abertura",
        summary:
          "Toque na estrela ★ para salvar sua linha e escolha abrir direto na tela principal sempre que iniciar o aplicativo.",
      },
      {
        title: "3. Verifique o itinerário e marque seu ponto",
        summary:
          "Na aba <strong>Itinerário</strong>, toque na parada onde você embarca para salvar o <strong>Meu Ponto</strong> (com o tempo médio de viagem).",
      },
      {
        title: "4. Veja o horário exato no seu ponto",
        summary:
          "De volta aos <strong>Horários</strong>, o aplicativo soma o tempo do trajeto automaticamente e mostra quando o ônibus passa na sua rua.",
      },
      {
        title: "5. Tudo pronto! Ficou com dúvida?",
        summary:
          "Sempre que precisar aprender outro recurso (alarmes, GPS ao vivo, Como Ir ou <strong>Estou a caminho.</strong>), basta tocar em <strong>⚙️ Configurações</strong> e acessar a <strong>Central de Ajuda</strong>.",
      },
    ];
    const c = copies[tourState.step] || copies[0];
    return `
      <h3 class="ob-title">${c.title}</h3>
      <p class="ob-summary">${c.summary}</p>
    `;
  }

  function render() {
    renderProgress();
    const stage = $("onboarding-stage");
    const copy = $("onboarding-copy");
    const btnPrev = $("btn-onboarding-prev");
    const btnNext = $("btn-onboarding-next");

    if (stage) stage.innerHTML = renderStepStage();
    if (copy) copy.innerHTML = renderStepCopy();
    if (btnPrev) btnPrev.disabled = tourState.step === 0;
    if (btnNext) {
      btnNext.textContent =
        tourState.step === TOTAL_STEPS - 1 ? "🚀 Começar a usar" : "Próximo →";
    }
  }

  function open(context = {}) {
    const modal = $("onboarding-modal");
    if (!modal) return;
    tourState = {
      step: 0,
      cityName: context.cityName || "Belo Horizonte",
      sampleCode: context.sampleCode || "5102",
      sampleName: context.sampleName || "UFMG / Santo Antônio",
      searchPicked: false,
      favDone: false,
      pinnedDone: false,
      stopIdx: 1,
      stopTapped: false,
      depIdx: 0,
    };
    render();
    modal.classList.remove("hidden");
  }

  function close(markDone = true, reason = "skipped") {
    const modal = $("onboarding-modal");
    if (modal) modal.classList.add("hidden");
    if (markDone) markCompleted(reason);
  }

  function goStep(delta) {
    const next = tourState.step + delta;
    if (next < 0) return;
    if (next >= TOTAL_STEPS) {
      close(true, "completed");
      if (typeof onFinishCb === "function") onFinishCb();
      return;
    }
    tourState.step = next;
    render();
  }

  function init(options = {}) {
    if (typeof options.onFinish === "function") onFinishCb = options.onFinish;
    if (typeof options.onOpenHelp === "function") onOpenHelpCb = options.onOpenHelp;
    if (initialized) return;
    initialized = true;

    const modal = $("onboarding-modal");
    const btnSkip = $("btn-onboarding-skip");
    const btnPrev = $("btn-onboarding-prev");
    const btnNext = $("btn-onboarding-next");
    const progress = $("onboarding-progress");
    const stage = $("onboarding-stage");

    if (btnSkip) {
      btnSkip.addEventListener("click", () => {
        close(true, "skipped");
      });
    }
    if (btnPrev) btnPrev.addEventListener("click", () => goStep(-1));
    if (btnNext) btnNext.addEventListener("click", () => goStep(1));
    if (progress) {
      progress.addEventListener("click", (e) => {
        const seg = e.target.closest("[data-ob-jump]");
        if (!seg) return;
        const idx = Number(seg.dataset.obJump);
        if (Number.isFinite(idx) && idx >= 0 && idx < TOTAL_STEPS) {
          tourState.step = idx;
          render();
        }
      });
    }
    if (stage) {
      stage.addEventListener("click", (e) => {
        const stopBtn = e.target.closest("[data-ob-stop]");
        if (stopBtn) {
          tourState.stopIdx = Number(stopBtn.dataset.obStop || 0);
          tourState.stopTapped = true;
          render();
          return;
        }
        const actBtn = e.target.closest("[data-ob-action]");
        if (!actBtn) return;
        const act = actBtn.dataset.obAction;
        if (act === "pick-line") {
          tourState.searchPicked = true;
          render();
        } else if (act === "toggle-fav") {
          tourState.favDone = !tourState.favDone;
          if (!tourState.favDone) tourState.pinnedDone = false;
          render();
        } else if (act === "pin-startup") {
          tourState.pinnedDone = true;
          render();
        } else if (act === "toggle-dep") {
          tourState.depIdx = tourState.depIdx === 0 ? 1 : 0;
          render();
        } else if (act === "open-help") {
          close(true, "opened_help");
          if (typeof onOpenHelpCb === "function") onOpenHelpCb();
        }
      });

      stage.addEventListener(
        "touchstart",
        (e) => {
          if (e.touches && e.touches[0]) touchStartX = e.touches[0].clientX;
        },
        { passive: true }
      );
      stage.addEventListener(
        "touchend",
        (e) => {
          if (!e.changedTouches || !e.changedTouches[0]) return;
          const dx = e.changedTouches[0].clientX - touchStartX;
          if (Math.abs(dx) > 48) goStep(dx < 0 ? 1 : -1);
        },
        { passive: true }
      );
    }

    document.addEventListener("keydown", (e) => {
      if (!modal || modal.classList.contains("hidden")) return;
      if (e.key === "Escape") close(true, "skipped");
      else if (e.key === "ArrowRight") goStep(1);
      else if (e.key === "ArrowLeft") goStep(-1);
    });
  }

  window.MEUBUSAO_ONBOARDING = {
    init,
    open,
    close,
    hasCompleted,
    markCompleted,
    STORAGE_ONBOARDING,
  };
})();
