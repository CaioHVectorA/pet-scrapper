const PROFILE_LABELS = {
  fullstack: "Full-Stack & Mobile",
  ai_automation: "IA & Automação",
  iot_hardware: "Hardware & IoT",
  cad_3d: "Impressão 3D & Gabinetes",
  multi_squad: "Multi-Squad",
  none: "Sem perfil",
};

const state = {
  status: "approved",
  profile: "all",
  platform: "all",
  sort: "score",
  q: "",
  jobs: [],
  stats: null,
  operatorName: localStorage.getItem("pet_operator_name") || "Caio",
};

const els = {
  sseBadge: document.getElementById("sseBadge"),
  aiBadge: document.getElementById("aiBadge"),
  discordBadge: document.getElementById("discordBadge"),
  operatorName: document.getElementById("operatorName"),
  btnScrapeNow: document.getElementById("btnScrapeNow"),
  btnReprocessAi: document.getElementById("btnReprocessAi"),
  btnOpenWorkana: document.getElementById("btnOpenWorkana"),
  btnOpenSettings: document.getElementById("btnOpenSettings"),
  kpiApproved: document.getElementById("kpiApproved"),
  kpiLocked: document.getElementById("kpiLocked"),
  kpiSent: document.getElementById("kpiSent"),
  kpiDiscarded: document.getElementById("kpiDiscarded"),
  kpiTotal: document.getElementById("kpiTotal"),
  tablist: document.getElementById("statusTablist"),
  filterProfile: document.getElementById("filterProfile"),
  filterPlatform: document.getElementById("filterPlatform"),
  filterSort: document.getElementById("filterSort"),
  filterSearch: document.getElementById("filterSearch"),
  jobsContainer: document.getElementById("jobsContainer"),
  workanaDialog: document.getElementById("workanaDialog"),
  settingsDialog: document.getElementById("settingsDialog"),
  workanaBookmarkletLink: document.getElementById("workanaBookmarkletLink"),
  upworkBookmarkletLink: document.getElementById("upworkBookmarkletLink"),
  upworkUserscriptLink: document.getElementById("upworkUserscriptLink"),
  freelasPrefillLink: document.getElementById("freelasPrefillLink"),
  dropPlatform: document.getElementById("dropPlatform"),
  workanaDropForm: document.getElementById("workanaDropForm"),
  workanaRawInput: document.getElementById("workanaRawInput"),
  btnTestSampleWorkana: document.getElementById("btnTestSampleWorkana"),
  btnTestSampleUpwork: document.getElementById("btnTestSampleUpwork"),
  settingsForm: document.getElementById("settingsForm"),
  cfgCollectiveName: document.getElementById("cfgCollectiveName"),
  cfgGeminiModel: document.getElementById("cfgGeminiModel"),
  cfgGeminiKey: document.getElementById("cfgGeminiKey"),
  cfgMinConfidence: document.getElementById("cfgMinConfidence"),
  cfgPollInterval: document.getElementById("cfgPollInterval"),
  cfgPollPages: document.getElementById("cfgPollPages"),
  cfgAutoPoll: document.getElementById("cfgAutoPoll"),
  cfgCategories: document.getElementById("cfgCategories"),
  cfgFreelancerEnabled: document.getElementById("cfgFreelancerEnabled"),
  cfgFreelancerQueries: document.getElementById("cfgFreelancerQueries"),
  cfgSystemBio: document.getElementById("cfgSystemBio"),
  toast: document.getElementById("toast"),
};

els.operatorName.value = state.operatorName;
els.operatorName.addEventListener("input", () => {
  state.operatorName = els.operatorName.value.trim() || "Membro";
  localStorage.setItem("pet_operator_name", state.operatorName);
});

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3600);
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatRelativeAge(ms) {
  if (!ms) return "agora";
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (diffMin < 1) return "agora mesmo";
  if (diffMin < 60) return `há ${diffMin} min`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return `há ${hours}h`;
  return `há ${Math.floor(hours / 24)}d`;
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function renderStatusBadges(meta) {
  if (!meta) return;
  if (meta.ai) {
    els.aiBadge.textContent = meta.ai.geminiConfigured
      ? meta.ai.isProcessing
        ? "Gemini Flash: analisando..."
        : "Gemini Flash: ativo"
      : "IA: Fallback Local (sem chave)";
    els.aiBadge.className = `status-pill ${meta.ai.geminiConfigured ? "is-ok" : "is-warn"}`;
  }
  if (meta.discord) {
    els.discordBadge.textContent = meta.discord.connected
      ? "Discord: online"
      : meta.discord.configured
        ? "Discord: reconectando"
        : "Discord: opcional (off)";
    els.discordBadge.className = `status-pill ${meta.discord.connected ? "is-ok" : ""}`;
  }
  if (meta.scheduler) {
    els.btnScrapeNow.disabled = Boolean(meta.scheduler.isScraping);
    els.btnScrapeNow.textContent = meta.scheduler.isScraping
      ? "Raspando 99 + Freelancer..."
      : "Raspar 99 + Freelancer";
  }
}

function renderStats(stats) {
  if (!stats) return;
  state.stats = stats;
  els.kpiApproved.textContent = String(stats.approved ?? 0);
  els.kpiLocked.textContent = String(stats.locked_by_user ?? 0);
  els.kpiSent.textContent = String(stats.sent ?? 0);
  els.kpiDiscarded.textContent = String(stats.discarded ?? 0);
  els.kpiTotal.textContent = String(stats.total ?? 0);
}

function renderPlatformBadge(platform) {
  switch (platform) {
    case "99freelas":
      return `<span class="badge badge-99">99Freelas</span>`;
    case "freelancer":
      return `<span class="badge badge-freelancer">Freelancer.com</span>`;
    case "upwork":
      return `<span class="badge badge-upwork">Upwork</span>`;
    default:
      return `<span class="badge badge-workana">Workana</span>`;
  }
}

function renderScoreBadge(job) {
  const score = Number(job.rank_score || 0);
  if (job.status === "discarded" || score <= 0) {
    return `<span class="badge badge-score badge-score-low">—</span>`;
  }
  const tierClass =
    score >= 80
      ? "badge-score-gold"
      : score >= 65
        ? "badge-score-blue"
        : score >= 50
          ? "badge-score-warn"
          : "badge-score-low";
  return `<span class="badge badge-score ${tierClass}" title="Score Sniper de Conversão (0-100)">Score ${score.toFixed(1)}</span>`;
}

function renderScoreBreakdown(job) {
  if (job.status === "discarded" || !job.rank_score) return "";
  const fit = Math.round((job.fit_score || 0) * 100);
  const comp = Math.round((job.competition_score || 0) * 100);
  const rec = Math.round((job.recency_score || 0) * 100);
  const pay = Math.round((job.pay_score || 0) * 100);
  const roi = Math.round((job.roi_score || 0) * 100);
  const payLabel = job.detected_pay_brl
    ? `~R$ ${job.detected_pay_brl}`
    : "n/d";
  const bonus =
    job.score_breakdown && job.score_breakdown.exclusiveBonus > 0
      ? `<span>• <strong>+${job.score_breakdown.exclusiveBonus}</strong> Exclusivo Pro</span>`
      : "";
  return `
    <div class="score-breakdown-bar">
      <span>Fit <strong>${fit}%</strong> (28%)</span>
      <span>• Disputa <strong>${comp}%</strong> (25%)</span>
      <span>• ROI <strong>${roi}%</strong> (22%)</span>
      <span>• Paga <strong>${payLabel}</strong> (${pay}% • 17%)</span>
      <span>• Recência <strong>${rec}%</strong> (8%)</span>
      ${bonus}
    </div>
  `;
}

function renderPricingBox(job) {
  const p = job.score_breakdown && job.score_breakdown.pricing;
  if (job.status === "discarded" || !p) return "";
  const stratClass =
    p.strategy === "full_margin"
      ? "pricing-badge-full"
      : p.strategy === "competitive_sniper"
        ? "pricing-badge-sniper"
        : p.strategy === "aggressive"
          ? "pricing-badge-aggressive"
          : "pricing-badge-saturated";
  const floorWarn = p.belowFloorWarning
    ? `<span class="pricing-floor-warn" title="Orçamento abaixo do piso mínimo recomendado">Abaixo do piso</span>`
    : "";
  return `
    <div class="pricing-box">
      <div class="pricing-main">
        <span>Lance Competitivo: <strong>R$ ${p.recommendedBidBRL}</strong> <small>(faixa R$ ${p.competitiveMinBRL}–${p.competitiveMaxBRL})</small></span>
        <span class="pricing-badge ${stratClass}">${escapeHtml(p.strategyLabel)}</span>
        ${floorWarn}
      </div>
      <div class="pricing-sub">
        <span>Mercado justo: <strong>~R$ ${p.fairMarketBRL}</strong> (-${p.discountPct}% pela disputa)</span>
        <span>• Prazo: <strong>${p.estimatedDays}d</strong> (~R$ ${p.dailyRateBRL}/dia)</span>
      </div>
    </div>
  `;
}

function renderJobs() {
  if (!state.jobs.length) {
    els.jobsContainer.innerHTML = `<div class="empty-state">Nenhuma vaga encontrada neste filtro. Clique em <strong>Raspar 99 + Freelancer</strong> ou envie vagas via <strong>Drops &amp; Scripts</strong>.</div>`;
    return;
  }

  els.jobsContainer.innerHTML = state.jobs
    .map((job) => {
      const profileName = PROFILE_LABELS[job.matched_profile] || job.matched_profile;
      const confPct = Math.round((job.confidence || 0) * 100);
      const platformBadge = renderPlatformBadge(job.platform);
      const exclusiveBadge = job.is_exclusive
        ? `<span class="badge badge-exclusive">Exclusivo Pro</span>`
        : "";
      const lockedBadge =
        job.status === "locked_by_user"
          ? `<span class="badge badge-locked">Assumida: ${escapeHtml(job.locked_by || "Membro")}</span>`
          : "";
      const discardedBadge =
        job.status === "discarded"
          ? `<span class="badge badge-discarded">Descartada</span>`
          : "";

      const budgetSummary =
        job.estimated_min_brl && job.estimated_max_brl && job.estimated_min_brl !== job.estimated_max_brl
          ? `Sugerido: R$ ${job.estimated_min_brl}–${job.estimated_max_brl}${job.estimated_days ? ` • ${job.estimated_days}d` : ""}`
          : job.detected_pay_brl
            ? `Pagamento est.: ~R$ ${job.detected_pay_brl} (${escapeHtml(job.budget_text || "Aberto")})`
            : `Orçamento: ${escapeHtml(job.budget_text || "Aberto")}`;

      const tagsHtml = (job.tags || [])
        .slice(0, 6)
        .map((t) => `<span class="badge">${escapeHtml(t)}</span>`)
        .join("");

      const cardClasses = [
        "job-card",
        job.status === "locked_by_user" ? "is-locked" : "",
        job.status === "discarded" ? "is-discarded" : "",
      ]
        .filter(Boolean)
        .join(" ");

      const discardBlock = job.discard_reason
        ? `<div class="discard-banner"><strong>Motivo (${escapeHtml(job.discard_source || "filtro")}):</strong> ${escapeHtml(job.discard_reason)}</div>`
        : "";

      const insightsBlock =
        job.technical_hook || (job.suggested_squad && job.suggested_squad.length)
          ? `<div class="ai-insights">
              <div><strong>Hook Técnico:</strong> ${escapeHtml(job.technical_hook || "Match técnico")}</div>
              <div><strong>Squad:</strong> ${escapeHtml((job.suggested_squad || []).join(" + "))} • <em>${job.ai_mode === "gemini" ? "Gemini 3.5 Flash" : "Heurística local"}</em></div>
            </div>`
          : "";

      const hasProposal = Boolean(job.proposal_text && job.proposal_text.trim().length > 0);
      const breakdownBar = renderScoreBreakdown(job);
      const pricingBox = renderPricingBox(job);
      const targetLink = escapeHtml(job.bid_url || job.url);

      return `
        <article class="${cardClasses}" data-job-id="${job.id}">
          <div class="card-top">
            <div class="badge-row">
              ${renderScoreBadge(job)}
              ${platformBadge}
              <span class="badge badge-profile">${escapeHtml(profileName)} (${confPct}%)</span>
              ${exclusiveBadge}
              ${lockedBadge}
              ${discardedBadge}
            </div>
            <span class="badge">#${job.id} • ${formatRelativeAge(job.published_at_ms)}</span>
          </div>

          <h2 class="job-title">${escapeHtml(job.title)}</h2>

          <div class="job-meta">
            <span>Propostas: <strong>${job.proposals_count}</strong></span>
            <span>Interessados: <strong>${job.interested_count}</strong></span>
            <span>${budgetSummary}</span>
            ${job.client_rating ? `<span>Cliente: ★ ${job.client_rating.toFixed(1)} (${job.client_reviews || 0})</span>` : ""}
          </div>

          ${breakdownBar}
          ${pricingBox}
          <div class="badge-row">${tagsHtml}</div>

          <div class="job-desc-box">${escapeHtml(job.description)}</div>

          ${discardBlock}
          ${insightsBlock}

          ${
            job.status !== "discarded"
              ? `<textarea class="proposal-editor" data-proposal-for="${job.id}" placeholder="Proposta em branco — clique em 'Gerar Proposta IA' quando se interessar por esta vaga...">${escapeHtml(job.proposal_text || "")}</textarea>`
              : ""
          }

          <div class="card-actions">
            <div class="action-group">
              ${
                job.status !== "discarded"
                  ? hasProposal
                    ? `<button type="button" class="btn btn-success btn-sm" data-action="claim" data-id="${job.id}">Assumir &amp; Copiar</button>
                       <button type="button" class="btn btn-ghost btn-sm" data-action="generate-proposal" data-id="${job.id}">Regenerar Proposta</button>`
                    : `<button type="button" class="btn btn-primary btn-sm" data-action="generate-proposal" data-id="${job.id}">Gerar Proposta IA</button>
                       <button type="button" class="btn btn-secondary btn-sm" data-action="claim" data-id="${job.id}">Assumir</button>`
                  : `<button type="button" class="btn btn-secondary btn-sm" data-action="restore" data-id="${job.id}">Restaurar</button>`
              }
              <a class="btn btn-secondary btn-sm" href="${targetLink}" target="_blank" rel="noopener">Abrir Vaga ↗</a>
              <button type="button" class="btn btn-ghost btn-sm" data-action="copy-json" data-id="${job.id}">Copiar JSON</button>
            </div>
            <div class="action-group">
              ${
                job.status === "locked_by_user"
                  ? `<button type="button" class="btn btn-primary btn-sm" data-action="sent" data-id="${job.id}">Marcar Enviada</button>`
                  : ""
              }
              ${
                job.status !== "discarded"
                  ? `<button type="button" class="btn btn-danger btn-sm" data-action="discard" data-id="${job.id}">Descartar</button>`
                  : ""
              }
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

let pendingSseRefresh = false;

async function refreshAll(options = {}) {
  const params = new URLSearchParams({
    status: state.status,
    profile: state.profile,
    platform: state.platform,
    sort: state.sort,
    q: state.q,
    limit: "120",
  });

  const [statsData, jobsData] = await Promise.all([
    apiJson("/api/stats"),
    apiJson(`/api/jobs?${params.toString()}`),
  ]);

  renderStats(statsData.stats);
  renderStatusBadges(statsData);
  state.jobs = jobsData.jobs || [];

  const activeEl = document.activeElement;
  const editingProposal =
    Boolean(options.fromSse) &&
    activeEl instanceof HTMLTextAreaElement &&
    activeEl.classList.contains("proposal-editor");

  if (editingProposal) {
    pendingSseRefresh = true;
    return;
  }

  pendingSseRefresh = false;
  renderJobs();
}

els.jobsContainer.addEventListener("focusout", (e) => {
  if (
    pendingSseRefresh &&
    e.target instanceof HTMLTextAreaElement &&
    e.target.classList.contains("proposal-editor")
  ) {
    pendingSseRefresh = false;
    void refreshAll();
  }
});

// Tabs interaction
els.tablist.addEventListener("click", (e) => {
  const btn = e.target.closest("[role='tab']");
  if (!btn) return;
  for (const tab of els.tablist.querySelectorAll("[role='tab']")) {
    tab.setAttribute("aria-selected", tab === btn ? "true" : "false");
  }
  state.status = btn.dataset.status || "approved";
  void refreshAll();
});

els.filterProfile.addEventListener("change", () => {
  state.profile = els.filterProfile.value;
  void refreshAll();
});

els.filterPlatform.addEventListener("change", () => {
  state.platform = els.filterPlatform.value;
  void refreshAll();
});

els.filterSort?.addEventListener("change", () => {
  state.sort = els.filterSort.value === "recent" ? "recent" : "score";
  void refreshAll();
});

let searchTimer = null;
els.filterSearch.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = els.filterSearch.value.trim();
    void refreshAll();
  }, 220);
});

// Card actions
els.jobsContainer.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;

  const id = Number(btn.dataset.id);
  const action = btn.dataset.action;
  const textarea = els.jobsContainer.querySelector(
    `textarea[data-proposal-for="${id}"]`,
  );
  const proposalText = textarea ? textarea.value : undefined;

  btn.disabled = true;
  try {
    if (action === "claim") {
      const res = await apiJson(`/api/jobs/${id}/claim`, {
        method: "POST",
        body: JSON.stringify({
          user: state.operatorName,
          proposalText,
        }),
      });
      if (proposalText && navigator.clipboard) {
        await navigator.clipboard.writeText(proposalText).catch(() => {});
      }
      showToast(
        proposalText && proposalText.trim()
          ? `Vaga #${id} assumida por ${res.job.locked_by} e proposta copiada!`
          : `Vaga #${id} assumida por ${res.job.locked_by}!`,
      );
    } else if (action === "discard") {
      await apiJson(`/api/jobs/${id}/status`, {
        method: "POST",
        body: JSON.stringify({
          status: "discarded",
          discardReason: `Descartada manualmente por ${state.operatorName}`,
        }),
      });
      showToast(`Vaga #${id} descartada.`);
    } else if (action === "sent") {
      await apiJson(`/api/jobs/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status: "sent", proposalText }),
      });
      showToast(`Vaga #${id} marcada como enviada!`);
    } else if (action === "restore") {
      await apiJson(`/api/jobs/${id}/status`, {
        method: "POST",
        body: JSON.stringify({ status: "approved" }),
      });
      showToast(`Vaga #${id} restaurada para Aprovadas.`);
    } else if (action === "generate-proposal") {
      const origLabel = btn.textContent;
      btn.textContent = "Gerando via Gemini...";
      try {
        await apiJson(`/api/jobs/${id}/proposal`, { method: "POST" });
        showToast(`Proposta Sniper gerada para a vaga #${id}!`);
      } finally {
        btn.textContent = origLabel;
      }
    } else if (action === "analyze") {
      await apiJson(`/api/jobs/${id}/analyze`, {
        method: "POST",
        body: JSON.stringify({ forceStage2: true, generateProposal: true }),
      });
      showToast(`Vaga #${id} reprocessada pela IA!`);
    } else if (action === "copy-json") {
      const targetJob = state.jobs.find((j) => j.id === id);
      if (targetJob) {
        const exportObj = {
          id: targetJob.id,
          platform: targetJob.platform,
          title: targetJob.title,
          url: targetJob.bid_url || targetJob.url,
          matched_profile: targetJob.matched_profile,
          rank_score: targetJob.rank_score,
          pay_score: targetJob.pay_score,
          detected_pay_brl: targetJob.detected_pay_brl,
          pricing: targetJob.score_breakdown?.pricing ?? null,
          score_breakdown: targetJob.score_breakdown,
          estimated_min_brl: targetJob.estimated_min_brl,
          estimated_max_brl: targetJob.estimated_max_brl,
          estimated_days: targetJob.estimated_days,
          proposal_text: proposalText ?? targetJob.proposal_text,
          suggested_squad: targetJob.suggested_squad,
          questions: targetJob.questions,
        };
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(JSON.stringify(exportObj, null, 2)).catch(() => {});
        }
        showToast(`JSON estruturado da vaga #${id} copiado!`);
        btn.disabled = false;
        return;
      }
    }
    await refreshAll();
  } catch (err) {
    showToast(`Erro: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
});

// Top bar actions
els.btnScrapeNow.addEventListener("click", async () => {
  try {
    els.btnScrapeNow.disabled = true;
    els.btnScrapeNow.textContent = "Raspando 99 + Freelancer...";
    const res = await apiJson("/api/scrape/run?platform=all&wait=true", { method: "POST" });
    showToast(
      `Scraping concluído: ${res.fetched} vagas lidas, ${res.inserted} novas na fila!`,
    );
    await refreshAll();
  } catch (err) {
    showToast(`Erro no scraping: ${err.message}`);
  } finally {
    els.btnScrapeNow.disabled = false;
    els.btnScrapeNow.textContent = "Raspar 99 + Freelancer";
  }
});

els.btnReprocessAi.addEventListener("click", async () => {
  try {
    await apiJson("/api/ai/reprocess?includeHeuristic=true", { method: "POST" });
    showToast("Fila de IA iniciada em segundo plano.");
  } catch (err) {
    showToast(`Erro ao iniciar IA: ${err.message}`);
  }
});

// Native <dialog> management + closedBy fallback
for (const btn of document.querySelectorAll("[data-close-dialog]")) {
  btn.addEventListener("click", () => {
    const target = document.getElementById(btn.dataset.closeDialog);
    target?.close();
  });
}

if (!("closedBy" in HTMLDialogElement.prototype)) {
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }
}

els.btnOpenWorkana.addEventListener("click", async () => {
  try {
    const scripts = await apiJson("/api/automation/scripts");
    els.workanaBookmarkletLink.href = scripts.workanaBookmarklet;
    if (els.upworkBookmarkletLink && scripts.upworkBookmarklet) {
      els.upworkBookmarkletLink.href = scripts.upworkBookmarklet;
    }
    if (els.upworkUserscriptLink && scripts.upworkUserscriptUrl) {
      els.upworkUserscriptLink.href = scripts.upworkUserscriptUrl;
    }
    els.freelasPrefillLink.href = scripts.freelas99PrefillBookmarklet;
  } catch {
    // keep fallback
  }
  els.workanaDialog.showModal();
});

els.btnTestSampleWorkana.addEventListener("click", () => {
  if (els.dropPlatform) els.dropPlatform.value = "workana";
  els.workanaRawInput.value = JSON.stringify(
    {
      jobs: [
        {
          id: "wk_demo_iot_3d",
          title: "Protótipo IoT com ESP32 + Case em Impressão 3D e Painel Web",
          description:
            "Precisamos de equipe para desenvolver firmware em ESP32 com leitura de sensor via MQTT, painel web simples em React/TypeScript e modelagem 3D do gabinete fechado (STL/STEP) para impressão 3D.",
          url: "https://www.workana.com/job/prototipo-iot-esp32-case-3d",
          budgetText: "USD 500 - 1.000",
          bids: 6,
          tags: ["ESP32", "Modelagem 3D", "React", "MQTT"],
        },
      ],
    },
    null,
    2,
  );
});

els.btnTestSampleUpwork?.addEventListener("click", () => {
  if (els.dropPlatform) els.dropPlatform.value = "upwork";
  els.workanaRawInput.value = JSON.stringify(
    {
      jobs: [
        {
          id: "2120254505643819478",
          title: "ESP32 PCB Designer & 3D Printed Enclosure Needed",
          description:
            "Looking for an engineering team to design an ESP32 custom PCB schematic in KiCad, embedded MQTT firmware, and a snap-fit 3D printed enclosure (STEP/STL).",
          url: "https://www.upwork.com/jobs/ESP32-PCB-Designer-Needed_~022120254505643819478/",
          budgetText: "Fixed price • $500.00",
          level: "Intermediate",
          publishedAtText: "Posted 2 hours ago",
          tags: ["ESP32", "PCB Design", "3D Modeling", "KiCad"],
        },
      ],
    },
    null,
    2,
  );
});

els.workanaDropForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const raw = els.workanaRawInput.value.trim();
  if (!raw) return;

  const platform = els.dropPlatform?.value === "upwork" ? "upwork" : "workana";
  const endpoint = platform === "upwork" ? "/upwork-drop" : "/workana-drop";

  try {
    const body =
      raw.startsWith("{") || raw.startsWith("[") ? JSON.parse(raw) : { html: raw };
    const res = await apiJson(endpoint, {
      method: "POST",
      body: JSON.stringify(body),
    });
    showToast(
      `${platform === "upwork" ? "Upwork" : "Workana"} Drop: ${res.inserted} nova(s) de ${res.totalParsed} vagas recebidas!`,
    );
    els.workanaRawInput.value = "";
    els.workanaDialog.close();
    await refreshAll();
  } catch (err) {
    showToast(`Erro no Drop (${platform}): ${err.message}`);
  }
});

els.btnOpenSettings.addEventListener("click", async () => {
  try {
    const data = await apiJson("/api/settings");
    const s = data.settings;
    els.cfgCollectiveName.value = s.collectiveName;
    els.cfgGeminiModel.value = s.geminiModel;
    els.cfgGeminiKey.value = "";
    els.cfgMinConfidence.value = String(s.minConfidence);
    els.cfgPollInterval.value = String(s.pollIntervalMinutes);
    els.cfgPollPages.value = String(s.pollPagesPerCategory);
    els.cfgAutoPoll.checked = Boolean(s.autoPollEnabled);
    els.cfgCategories.value = (s.freelas99Categories || []).join(", ");
    if (els.cfgFreelancerEnabled) {
      els.cfgFreelancerEnabled.checked = Boolean(s.freelancerEnabled);
    }
    if (els.cfgFreelancerQueries) {
      els.cfgFreelancerQueries.value = (s.freelancerQueries || []).join(", ");
    }
    els.cfgSystemBio.value = data.systemBio || "";
    els.settingsDialog.showModal();
  } catch (err) {
    showToast(`Erro ao carregar configs: ${err.message}`);
  }
});

els.settingsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const payload = {
      collectiveName: els.cfgCollectiveName.value.trim(),
      geminiModel: els.cfgGeminiModel.value.trim(),
      minConfidence: Number(els.cfgMinConfidence.value),
      pollIntervalMinutes: Number(els.cfgPollInterval.value),
      pollPagesPerCategory: Number(els.cfgPollPages.value),
      autoPollEnabled: els.cfgAutoPoll.checked,
      freelas99Categories: els.cfgCategories.value
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
      freelancerEnabled: els.cfgFreelancerEnabled
        ? els.cfgFreelancerEnabled.checked
        : true,
      freelancerQueries: els.cfgFreelancerQueries
        ? els.cfgFreelancerQueries.value
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)
        : undefined,
      systemBio: els.cfgSystemBio.value,
    };
    if (els.cfgGeminiKey.value.trim()) {
      payload.geminiApiKey = els.cfgGeminiKey.value.trim();
    }
    await apiJson("/api/settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
    showToast("Configurações e system.md salvos!");
    els.settingsDialog.close();
    await refreshAll();
  } catch (err) {
    showToast(`Erro ao salvar configs: ${err.message}`);
  }
});

// Live SSE stream
function connectSse() {
  const es = new EventSource("/api/events");
  es.addEventListener("connected", (evt) => {
    els.sseBadge.textContent = "Tempo real (SSE): ON";
    els.sseBadge.className = "status-pill is-ok";
    try {
      const data = JSON.parse(evt.data);
      renderStats(data.stats);
      renderStatusBadges(data);
    } catch {
      // ignore
    }
  });

  es.addEventListener("job_updated", () => void refreshAll({ fromSse: true }));
  es.addEventListener("jobs_batch", () => void refreshAll({ fromSse: true }));
  es.addEventListener("stats_updated", (evt) => {
    try {
      renderStats(JSON.parse(evt.data));
    } catch {
      void refreshAll({ fromSse: true });
    }
  });
  es.addEventListener("scrape_status", (evt) => {
    try {
      renderStatusBadges({ scheduler: JSON.parse(evt.data) });
    } catch {
      // ignore
    }
  });
  es.addEventListener("ai_status", () => void refreshAll({ fromSse: true }));

  es.onerror = () => {
    els.sseBadge.textContent = "SSE: reconectando...";
    els.sseBadge.className = "status-pill is-warn";
  };
}

connectSse();
void refreshAll();
