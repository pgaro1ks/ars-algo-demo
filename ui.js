/*
 * ARS-Algo UI layer
 * -----------------
 * - Builds the two Chart.js charts (supply, FX)
 * - Drains the ledger event queue into a capped circular-buffer DOM
 * - Runs the simulation on requestAnimationFrame with elapsed-time bookkeeping
 *   (so tab backgrounding doesn't throttle the demo)
 * - Wires up scenario buttons, speed buttons, and keyboard shortcuts
 */

(function () {
  "use strict";

  const A = window.ArsAlgo;
  const MAX_LEDGER_ROWS = 14;       // projector-readable without overflow
  const BANNER_MS       = 4000;
  const MS_PER_TICK     = { 1: 1000, 2: 500, 3: 333 };

  // ---------------------------------------------------------------------------
  // Chart.js configuration — use update('none') for stutter-free redraws
  // ---------------------------------------------------------------------------
  Chart.defaults.font.family = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  Chart.defaults.font.size = 12;
  Chart.defaults.color = "#475569";

  const supplyCtx = document.getElementById("chart-supply").getContext("2d");
  const fxCtx     = document.getElementById("chart-fx").getContext("2d");

  const LABEL_RULE        = "ARS-Algo (rule-bound)";
  const LABEL_COUNTER_SUP = "Discretionary counterfactual";
  const LABEL_FX_ARS      = "ARS-Algo / USD";
  const LABEL_COUNTER_FX  = "Discretionary / USD";

  const supplyChart = new Chart(supplyCtx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: LABEL_RULE,
          data: [],
          borderColor: "#1e4aa3",
          backgroundColor: "rgba(30, 74, 163, 0.08)",
          borderWidth: 2.5,
          tension: 0.25,
          pointRadius: 0,
          fill: false,
        },
        {
          label: LABEL_COUNTER_SUP,
          data: [],
          borderColor: "#c2410c",
          borderWidth: 2,
          borderDash: [6, 4],
          tension: 0.25,
          pointRadius: 0,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { display: true, position: "bottom", labels: { usePointStyle: true, boxWidth: 8 } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${A.fmtAmt(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: { display: true, grid: { display: false } },
        y: {
          display: true,
          grid: { color: "#f1f5f9" },
          ticks: { callback: (v) => A.fmtAmt(v) },
          beginAtZero: false,
        },
      },
    },
  });

  const fxChart = new Chart(fxCtx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        {
          label: LABEL_FX_ARS,
          data: [],
          borderColor: "#1e4aa3",
          backgroundColor: "rgba(30, 74, 163, 0.08)",
          borderWidth: 2.5,
          tension: 0.25,
          pointRadius: 0,
          fill: false,
        },
        {
          label: LABEL_COUNTER_FX,
          data: [],
          borderColor: "#c2410c",
          borderWidth: 2,
          borderDash: [6, 4],
          tension: 0.25,
          pointRadius: 0,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { intersect: false, mode: "index" },
      plugins: {
        legend: { display: true, position: "bottom", labels: { usePointStyle: true, boxWidth: 8 } },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${A.fmtFx(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: { display: true, grid: { display: false } },
        y: {
          display: true,
          grid: { color: "#f1f5f9" },
          ticks: { callback: (v) => A.fmtFx(v) },
          beginAtZero: false,
        },
      },
    },
  });

  function refreshCharts() {
    const sh = A.state.supplyHistory;
    const fh = A.state.fxHistory;

    // Reuse arrays (Chart.js picks up the new contents on update('none'))
    supplyChart.data.labels = sh.map((h) => A.fmtMonth(h.tick));
    supplyChart.data.datasets[0].data = sh.map((h) => h.supply);
    supplyChart.data.datasets[1].data = sh.map((h) => h.counter);
    supplyChart.update("none");

    fxChart.data.labels = fh.map((h) => A.fmtMonth(h.tick));
    fxChart.data.datasets[0].data = fh.map((h) => h.fx);
    fxChart.data.datasets[1].data = fh.map((h) => h.counter);
    fxChart.update("none");
  }

  // ---------------------------------------------------------------------------
  // Ledger — circular buffer of MAX_LEDGER_ROWS DOM nodes
  // ---------------------------------------------------------------------------
  const ledgerEl = document.getElementById("ledger");

  function shortAddr(addr) {
    if (!addr) return "";
    if (addr.length > 10) return addr.slice(0, 6) + "…" + addr.slice(-2);
    return addr;
  }

  function renderEntity(e) {
    if (!e) return "";
    if (e.kind === "gov" || e.kind === "external") return e.label;
    return `${e.label} (${shortAddr(e.addr)})`;
  }

  function appendLedgerEvent(event) {
    const row = document.createElement("div");
    row.className = "ledger-row";
    row.dataset.type = event.type;

    const block = document.createElement("span");
    block.className = "lg-block";
    block.textContent = A.fmtMonth(event.tick);

    const tag = document.createElement("span");
    tag.className = "lg-tag";
    tag.textContent = event.type;

    const body = document.createElement("span");
    body.className = "lg-body";
    const from = renderEntity(event.from);
    const to = renderEntity(event.to);
    let text = `${from} → ${to}`;
    if (event.note) text += `  ·  ${event.note}`;
    body.textContent = text;

    const amt = document.createElement("span");
    amt.className = "lg-amt";
    amt.textContent = event.amount ? A.fmtAmt(event.amount) : "";

    row.appendChild(block);
    row.appendChild(tag);
    row.appendChild(body);
    row.appendChild(amt);

    // Prepend (newest on top)
    ledgerEl.insertBefore(row, ledgerEl.firstChild);

    // Cap the buffer
    while (ledgerEl.childElementCount > MAX_LEDGER_ROWS) {
      ledgerEl.removeChild(ledgerEl.lastChild);
    }
  }

  function drainLedgerEvents() {
    const events = A.state.ledgerEvents;
    for (let i = 0; i < events.length; i++) appendLedgerEvent(events[i]);
    events.length = 0;
  }

  // ---------------------------------------------------------------------------
  // Rejection banner
  // ---------------------------------------------------------------------------
  const bannerEl = document.getElementById("banner");
  let bannerTimer = null;

  function showBanner(title, body) {
    bannerEl.innerHTML = `<span class="b-title">${title}</span><span class="b-body">${body}</span>`;
    bannerEl.classList.remove("hidden");
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => bannerEl.classList.add("hidden"), BANNER_MS);
  }

  // Intercept REJECTED events to show the banner
  const origPush = A.state.ledgerEvents.push.bind(A.state.ledgerEvents);
  A.state.ledgerEvents.push = function (event) {
    if (event && event.type === "REJECTED") {
      showBanner(
        "Issuance request rejected by smart contract",
        event.reason || "Monthly cap reached."
      );
    }
    return origPush(event);
  };

  // ---------------------------------------------------------------------------
  // Header clock / labels
  // ---------------------------------------------------------------------------
  const clockLabel  = document.getElementById("clock-label");
  const supplyLabel = document.getElementById("supply-label");
  const fxLabel     = document.getElementById("fx-label");

  function refreshHeader() {
    clockLabel.textContent  = A.fmtMonth(A.state.tick);
    supplyLabel.textContent = A.fmtAmt(A.state.supply);
    fxLabel.textContent     = A.fmtFx(A.state.fx);
  }

  // ---------------------------------------------------------------------------
  // Controls
  // ---------------------------------------------------------------------------
  let currentSpeed = 2; // default 2×
  let running = true;

  document.getElementById("btn-override").addEventListener("click", () => {
    A.triggerOverrideAttempt();
  });
  document.getElementById("btn-outflow").addEventListener("click", () => {
    A.triggerCapitalOutflow();
  });
  document.getElementById("btn-reset").addEventListener("click", () => {
    A.resetSim();
    ledgerEl.innerHTML = "";
    running = true;
    updatePauseLabel();
    refreshAll();
  });
  document.getElementById("btn-pause").addEventListener("click", togglePause);

  document.querySelectorAll(".speed-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentSpeed = parseInt(btn.dataset.speed, 10);
      document.querySelectorAll(".speed-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    });
  });

  function togglePause() {
    running = !running;
    updatePauseLabel();
  }
  function updatePauseLabel() {
    document.getElementById("btn-pause").textContent = running ? "Pause" : "Resume";
  }

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePause();
    } else if (e.key === "1") {
      A.triggerOverrideAttempt();
    } else if (e.key === "2") {
      A.triggerCapitalOutflow();
    } else if (e.key.toLowerCase() === "r") {
      document.getElementById("btn-reset").click();
    }
  });

  // ---------------------------------------------------------------------------
  // Main loop — requestAnimationFrame + elapsed-time bookkeeping
  // Survives background-tab throttling and runs smoothly at any speed.
  // ---------------------------------------------------------------------------
  let lastFrameMs = performance.now();
  let accumulatorMs = 0;

  function refreshAll() {
    drainLedgerEvents();
    refreshCharts();
    refreshHeader();
  }

  function frame(now) {
    const dt = now - lastFrameMs;
    lastFrameMs = now;

    if (running) {
      accumulatorMs += dt;
      const msPerTick = MS_PER_TICK[currentSpeed];
      // Cap at 5 ticks per frame to avoid runaway after background-tab gaps
      let ticksThisFrame = 0;
      while (accumulatorMs >= msPerTick && ticksThisFrame < 5) {
        A.tickOnce();
        accumulatorMs -= msPerTick;
        ticksThisFrame++;
      }
      if (ticksThisFrame > 0) refreshAll();
    }

    requestAnimationFrame(frame);
  }

  // Kick off
  refreshAll();
  requestAnimationFrame(frame);

  // Small console breadcrumb for debugging
  window.addEventListener("error", (e) => console.error("[ARS-Algo]", e.message));
  console.log("[ARS-Algo] demo loaded at", new Date().toISOString());
})();
