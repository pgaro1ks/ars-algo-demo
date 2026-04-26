/*
 * ARS-Algo Simulation Core
 * -------------------------
 * Everything in this file is the economic/institutional model:
 *   - State representation
 *   - Wallet address book
 *   - Smart-contract mint rule (the ceiling, enforced)
 *   - Scenario handlers
 *   - Transaction generation
 *
 * The UI layer (ui.js) is strictly read-only with respect to `state`.
 *
 * Units:
 *   - Supply is in ARS-Algo units (₳). We start at 85,000,000,000,000 (≈ 85T ₳)
 *     to match Argentine M2 of ~84T ARS (Feb 2026 data).
 *   - FX is in ₳ per USD. Starts at 1,200 (midpoint of the Dec-2025 peso band).
 *   - 1 tick = 1 simulated month.
 *
 * Framing:
 *   This is a simulation of smart-contract enforcement and public-ledger
 *   visibility, NOT a live blockchain and NOT a macro forecast of Argentina.
 *   Calibration starts at "Year 2 of adoption, steady state" to sidestep
 *   transition-path realism questions that would distract from the mechanism.
 */

// -----------------------------------------------------------------------------
// Deterministic PRNG (seedable mulberry32)
// -----------------------------------------------------------------------------
function makePRNG(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// -----------------------------------------------------------------------------
// Wallet address book — fake but stable 0x… addresses with human labels
// -----------------------------------------------------------------------------
function randomAddress(prng) {
  const hex = "0123456789abcdef";
  let s = "0x";
  for (let i = 0; i < 8; i++) s += hex[Math.floor(prng() * 16)];
  return s;
}

function makeAddresses(prng) {
  const book = {
    // Protocol / treasury
    TREASURY:         { addr: randomAddress(prng), label: "TREASURY",      kind: "gov" },
    STABILITY_RES:    { addr: randomAddress(prng), label: "STABILITY_RES", kind: "gov" },
    PUBLIC_GOODS:     { addr: randomAddress(prng), label: "PUBLIC_GOODS",  kind: "gov" },
    MIN_HEALTH:       { addr: randomAddress(prng), label: "MIN_HEALTH",    kind: "gov" },
    MIN_EDU:          { addr: randomAddress(prng), label: "MIN_EDU",       kind: "gov" },
    MIN_INFRA:        { addr: randomAddress(prng), label: "MIN_INFRA",     kind: "gov" },
    // Citizens, merchants, vendors (generate a pool)
    citizens:  [],
    merchants: [],
    vendors:   [],
  };
  for (let i = 0; i < 40; i++) {
    book.citizens.push({ addr: randomAddress(prng), label: "CITIZEN_" + String(i).padStart(2, "0"), kind: "citizen" });
  }
  for (let i = 0; i < 15; i++) {
    book.merchants.push({ addr: randomAddress(prng), label: "MERCHANT_" + String(i).padStart(2, "0"), kind: "merchant" });
  }
  for (let i = 0; i < 10; i++) {
    book.vendors.push({ addr: randomAddress(prng), label: "VENDOR_" + String(i).padStart(2, "0"), kind: "vendor" });
  }
  return book;
}

// -----------------------------------------------------------------------------
// Simulation state
// -----------------------------------------------------------------------------
const SEED = 20260421;
const STARTING_SUPPLY = 85_000_000_000_000;  // 85T ₳
const STARTING_FX     = 1200;                // ₳/USD
const K_ANNUAL        = 0.04;                // 4% annual cap
const K_MONTHLY       = Math.pow(1 + K_ANNUAL, 1 / 12) - 1;  // ≈ 0.00327
const HISTORY_WINDOW  = 48;                  // last 4 years shown on charts

const state = {
  // Clock
  tick: 0,
  running: true,

  // Deterministic random
  prng: makePRNG(SEED),

  // Supply tracking
  supply: STARTING_SUPPLY,               // ARS-Algo (rule-bound) supply
  counterfactualSupply: STARTING_SUPPLY, // what a discretionary regime's supply would look like
  mintedThisMonth: 0,

  // FX
  fx: STARTING_FX,                  // ARS-Algo per USD
  counterfactualFx: STARTING_FX,    // discretionary counterfactual per USD

  // Scenario state (event-driven)
  activeScenario: null,  // null | "override" | "outflow"
  scenarioStartTick: -1,

  // History for charts (circular arrays, newest pushed)
  supplyHistory: [],
  fxHistory: [],

  // Ledger (held by UI as well; app.js only emits events)
  ledgerEvents: [],  // pending ledger events consumed by UI each frame

  // Address book
  addresses: null,
};

state.addresses = makeAddresses(state.prng);

// Seed history with one entry so charts don't render empty
state.supplyHistory.push({ tick: 0, supply: state.supply, counter: state.counterfactualSupply });
state.fxHistory.push({ tick: 0, fx: state.fx, counter: state.counterfactualFx });

// -----------------------------------------------------------------------------
// Smart-contract mint function
// -----------------------------------------------------------------------------
// This is the institutional core. The cap is a ceiling, not a floor.
// The function returns {ok, minted, reason} and NEVER exceeds the monthly cap.
const contract = {
  /**
   * Attempt to mint `amount` new ARS-Algo this month.
   * @returns {{ok: boolean, minted: number, reason?: string, cap: number}}
   */
  mint(amount) {
    const monthlyCap = state.supply * K_MONTHLY;
    const remaining = monthlyCap - state.mintedThisMonth;
    if (amount > remaining) {
      return {
        ok: false,
        minted: 0,
        reason: `Request ${fmtAmt(amount)} exceeds remaining monthly cap ${fmtAmt(remaining)} (cap: ${fmtAmt(monthlyCap)}).`,
        cap: monthlyCap,
      };
    }
    state.supply += amount;
    state.mintedThisMonth += amount;
    return { ok: true, minted: amount, cap: monthlyCap };
  },
};

// -----------------------------------------------------------------------------
// Ledger event emission
// -----------------------------------------------------------------------------
// app.js emits events here; ui.js drains them each frame into the DOM.
function emit(event) {
  // event: { type, from, to, amount?, note? }
  event.tick = state.tick;
  state.ledgerEvents.push(event);
}

// -----------------------------------------------------------------------------
// Formatting helpers shared with UI
// -----------------------------------------------------------------------------
function fmtAmt(n) {
  if (n >= 1e12) return (n / 1e12).toFixed(2) + "T ₳";
  if (n >= 1e9)  return (n / 1e9).toFixed(2) + "B ₳";
  if (n >= 1e6)  return (n / 1e6).toFixed(2) + "M ₳";
  if (n >= 1e3)  return (n / 1e3).toFixed(1) + "K ₳";
  return Math.round(n) + " ₳";
}
function fmtFx(n) { return n.toFixed(0) + " ₳/USD"; }
function fmtMonth(tick) {
  const y = Math.floor(tick / 12);
  const m = tick % 12;
  const names = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `Y${y}·${names[m]}`;
}

// -----------------------------------------------------------------------------
// Transaction generation (normal background activity)
// -----------------------------------------------------------------------------
function pickOne(arr) { return arr[Math.floor(state.prng() * arr.length)]; }

function generateBackgroundTransactions() {
  // Each month, emit a mix of tagged transactions to make the ledger legible:
  //   - 2-3 salary disbursements (Treasury → Citizen)
  //   - 2-3 tax payments       (Citizen → Treasury)
  //   - 2-3 vendor payments    (Ministry → Vendor)
  //   - 3-5 citizen payments   (Citizen → Merchant / Citizen)

  const addr = state.addresses;

  // Salaries (paid in ARS-Algo — establishes the wage anchor)
  const nSalaries = 2 + Math.floor(state.prng() * 2);
  for (let i = 0; i < nSalaries; i++) {
    const c = pickOne(addr.citizens);
    const amt = 800_000 + Math.floor(state.prng() * 400_000);
    emit({ type: "SALARY", from: addr.TREASURY, to: c, amount: amt, note: "Public-sector salary" });
  }

  // Taxes (collected in ARS-Algo — establishes the tax anchor)
  const nTaxes = 2 + Math.floor(state.prng() * 2);
  for (let i = 0; i < nTaxes; i++) {
    const c = pickOne(addr.citizens);
    const amt = 150_000 + Math.floor(state.prng() * 200_000);
    emit({ type: "TAX", from: c, to: addr.TREASURY, amount: amt, note: "Tax obligation settled" });
  }

  // Government vendor payments (category wallet → verified vendor)
  const nVendors = 2 + Math.floor(state.prng() * 2);
  const ministries = [addr.MIN_HEALTH, addr.MIN_EDU, addr.MIN_INFRA];
  for (let i = 0; i < nVendors; i++) {
    const min = pickOne(ministries);
    const v = pickOne(addr.vendors);
    const amt = 5_000_000 + Math.floor(state.prng() * 20_000_000);
    emit({ type: "VENDOR", from: min, to: v, amount: amt, note: "Procurement disbursement" });
  }

  // Citizen-to-merchant commerce
  const nPay = 3 + Math.floor(state.prng() * 3);
  for (let i = 0; i < nPay; i++) {
    const c = pickOne(addr.citizens);
    const m = pickOne([...addr.merchants, ...addr.citizens]);
    const amt = 5_000 + Math.floor(state.prng() * 45_000);
    emit({ type: "PAYMENT", from: c, to: m, amount: amt, note: "Commerce" });
  }
}

// -----------------------------------------------------------------------------
// Scenario handlers
// -----------------------------------------------------------------------------
function triggerOverrideAttempt() {
  state.activeScenario = "override";
  state.scenarioStartTick = state.tick;
}

function triggerCapitalOutflow() {
  state.activeScenario = "outflow";
  state.scenarioStartTick = state.tick;
}

// Event fired on the tick after a scenario activates
function handleScenarioTick() {
  if (!state.activeScenario) return;
  const tSinceStart = state.tick - state.scenarioStartTick;

  if (state.activeScenario === "override") {
    // The fiscal authority attempts a 5% emergency mint, over and above the rule.
    const attempted = state.supply * 0.05;
    const result = contract.mint(attempted);

    if (!result.ok) {
      emit({
        type: "REJECTED",
        from: state.addresses.TREASURY,
        to: { addr: "0xSMART_CONTRACT", label: "SMART_CONTRACT", kind: "gov" },
        amount: attempted,
        note: "Monthly cap enforced — request refused",
        reason: result.reason,
      });

      // Counterfactual: a discretionary regime DOES monetize.
      state.counterfactualSupply *= 1.05;
      emit({
        type: "COUNTER",
        from: { addr: "0xCOUNTERFACTUAL", label: "DISCRETIONARY_REGIME", kind: "gov" },
        to: { addr: "0xCOUNTERFACTUAL", label: "(supply expansion)", kind: "gov" },
        amount: attempted,
        note: "Counterfactual regime monetizes the deficit demand",
      });
    }

    // One-shot event — deactivate
    state.activeScenario = null;
  } else if (state.activeScenario === "outflow") {
    // 6-month gradual depreciation event
    if (tSinceStart < 6) {
      // ARS-Algo floats cleanly — ~1% depreciation per month for 6 months ≈ 6% total
      state.fx *= 1.010;
      // Counterfactual: discretionary regime tries to resist, then breaks later
      if (tSinceStart < 3) {
        state.counterfactualFx *= 1.004;  // "defending" — slower initial move
      } else {
        state.counterfactualFx *= 1.030;  // "gives up" — overshoots
      }

      emit({
        type: "SHOCK",
        from: { addr: "0xEXTERNAL", label: "EXTERNAL", kind: "external" },
        to: { addr: "0xFX_MARKET", label: "FX_MARKET", kind: "external" },
        amount: 500_000_000,  // display amount (~USD 500M leg of the outflow)
        note: `Capital outflow — ARS-Algo depreciates to ${fmtFx(state.fx)}`,
      });
    } else {
      state.activeScenario = null;
    }
  }
}

// -----------------------------------------------------------------------------
// Main tick — advance one simulated month
// -----------------------------------------------------------------------------
function tickOnce() {
  state.tick += 1;

  // Reset per-month mint counter
  state.mintedThisMonth = 0;

  // 1. The rule mints the full allowed amount (ceiling = cap; rule uses the full cap each month)
  //    In a more complex model this might be less than the cap; for demo clarity, rule = cap.
  const monthlyMint = state.supply * K_MONTHLY;
  const mintResult = contract.mint(monthlyMint);
  if (mintResult.ok) {
    const toTreas  = mintResult.minted * 0.70;
    const toReserv = mintResult.minted * 0.20;
    const toPublic = mintResult.minted * 0.10;
    emit({
      type: "MINT",
      from: { addr: "0xRULE", label: "PROTOCOL", kind: "gov" },
      to:   state.addresses.TREASURY,
      amount: toTreas,
      note: `Rule mint · Treasury 70% · Reserve ${fmtAmt(toReserv)} · Public ${fmtAmt(toPublic)}`,
    });
  }

  // 2. Baseline counterfactual supply — roughly matches the rule during normal ops.
  //    During override scenarios it jumps; during outflow scenarios it stays with the rule.
  if (state.activeScenario !== "override") {
    // Small drift up matching the rule baseline
    state.counterfactualSupply *= (1 + K_MONTHLY);
  }

  // 3. FX drift (small noise around baseline during normal ops)
  if (state.activeScenario !== "outflow") {
    const noise = (state.prng() - 0.5) * 0.004;  // ±0.2%
    state.fx *= (1 + noise);
    state.counterfactualFx *= (1 + noise + (state.prng() - 0.5) * 0.006);  // noisier
  }

  // 4. Background transactions (salaries, taxes, vendors, commerce)
  generateBackgroundTransactions();

  // 5. Scenario-specific effects (override rejection, outflow depreciation)
  handleScenarioTick();

  // 6. Push history — used by charts
  state.supplyHistory.push({
    tick: state.tick,
    supply: state.supply,
    counter: state.counterfactualSupply,
  });
  state.fxHistory.push({
    tick: state.tick,
    fx: state.fx,
    counter: state.counterfactualFx,
  });
  if (state.supplyHistory.length > HISTORY_WINDOW) state.supplyHistory.shift();
  if (state.fxHistory.length > HISTORY_WINDOW)     state.fxHistory.shift();
}

// -----------------------------------------------------------------------------
// Reset
// -----------------------------------------------------------------------------
function resetSim() {
  state.tick = 0;
  state.prng = makePRNG(SEED);
  state.supply = STARTING_SUPPLY;
  state.counterfactualSupply = STARTING_SUPPLY;
  state.mintedThisMonth = 0;
  state.fx = STARTING_FX;
  state.counterfactualFx = STARTING_FX;
  state.activeScenario = null;
  state.scenarioStartTick = -1;
  state.supplyHistory.length = 0;
  state.fxHistory.length = 0;
  state.ledgerEvents.length = 0;
  state.addresses = makeAddresses(state.prng);
  state.supplyHistory.push({ tick: 0, supply: state.supply, counter: state.counterfactualSupply });
  state.fxHistory.push({ tick: 0, fx: state.fx, counter: state.counterfactualFx });
  state.running = true;
}

// Expose what ui.js needs
window.ArsAlgo = {
  state,
  contract,
  tickOnce,
  resetSim,
  triggerOverrideAttempt,
  triggerCapitalOutflow,
  fmtAmt,
  fmtFx,
  fmtMonth,
  K_ANNUAL,
  K_MONTHLY,
  HISTORY_WINDOW,
};
