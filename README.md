# ARS-Algo — Live Simulation

A browser-based demo of a proposed sovereign algorithmic currency for Argentina. Built for the Act 2 segment of a 15-minute group presentation in International Macroeconomics & Finance (Stern, Spring 2026).

**What this is:** a deterministic simulation of smart-contract enforcement and public-ledger visibility for a rule-based currency regime. Three panels, two scenario buttons, runs live in the browser.

**What this is not:** a live blockchain, a macro forecast of Argentina, or a proof that this regime would work in the real world. It illustrates the *institutional mechanism* — specifically, what it means for a monetary rule to be a cryptographically enforced ceiling rather than a norm a central banker might bend.

---

## How to run

No build step. No backend.

```bash
# From the repo root
python3 -m http.server 8000
# then open http://localhost:8000
```

Or double-click `index.html` directly — works in Chrome and Safari. (Firefox may block local `file://` script loads; use the local server command above.)

---

## What you're looking at

**Panel 1 (top-left): Supply vs. rule ceiling.** The blue line is ARS-Algo supply, minted monthly under a strict 4% annual cap. The red dashed line is what a discretionary counterfactual regime's money supply would do under the same fiscal pressure. During normal operation they track; during a fiscal-override scenario, the red line spikes while the blue stays on the rule.

**Panel 2 (top-right): Exchange rate.** ARS-Algo/USD under free float (blue) vs. a discretionary counterfactual regime (red dashed). Free floating is explicit: the quantity rule is fixed, so price does the adjusting.

**Panel 3 (bottom): Public ledger.** Every transaction tagged. `MINT` is the monthly rule-mint event; `SALARY` and `TAX` make the chartalist anchor visible; `VENDOR` is category-wallet disbursements (ministry → pre-registered vendor); `PAYMENT` is citizen-to-merchant commerce. `REJECTED` appears when the smart contract refuses an override attempt; `SHOCK` appears during external shocks.

---

## The rule, precisely

```
S(t)        = supply at end of month t
k_annual    = 0.04               # 4% cap
k_monthly   = (1 + k_annual)^(1/12) - 1  ≈ 0.00327

Each month, the protocol mints exactly:
    ΔS = S(t-1) × k_monthly

The mint function rejects any request that would push cumulative
monthly issuance above the cap. It is a ceiling, not a floor.

New issuance is distributed:
    Treasury        70%
    Stability Reserve  20%
    Public Goods    10%
```

Calibration starts at 85T ₳ supply, 1,200 ₳/USD — rough matches to Argentine M2 (84T ARS, Feb 2026) and the midpoint of the Dec-2025 peso band (921–1,518). The simulation is framed as "Year 2 of adoption, steady state" to sidestep transition-path questions not relevant to the mechanism demo.

---

## Scenarios

**Button 1 — "Fiscal pressure: attempted override" (keyboard: 1).**  
Simulates fiscal authorities attempting to force a 5% emergency mint beyond the rule. The smart contract rejects the request. The counterfactual discretionary regime, by contrast, monetizes the demand — visible as a spike in the red supply line.

**Button 2 — "External shock: capital outflow" (keyboard: 2).**  
Simulates a 6-month capital-outflow episode (e.g., Fed tightening, Rey's global financial cycle biting). The ARS-Algo exchange rate floats freely and absorbs the shock (~6% total depreciation). Supply stays exactly on the rule. The discretionary counterfactual attempts to resist initially, then overshoots — a common empirical pattern for EMs with fear-of-floating tendencies.

**Reset (keyboard: R).** Clears state; re-seeds the PRNG deterministically.

**Speed** can be set to 1× (1 month/sec), 2× (default, 500ms/month), or 3× (~333ms/month). Pause with Space.

---

## What the simulation does NOT model

This is a 3-minute demo of an institutional mechanism. The following are real concerns the presentation addresses *verbally* and in the written framework, but are out of scope here:

- **Original sin / USD debt mismatch.** The largest honest problem with the proposal (see §7.1 of the written framework). A free-floating currency in a country with USD-denominated debt creates balance-sheet risk during depreciations. Mitigated partially by phased rollout and a USD-denominated stability reserve, but not eliminated. Not modeled on-screen.
- **Banking layer / LOLR.** The simulation tracks base supply only. Commercial-bank deposits, credit creation, and lender-of-last-resort responses are not modeled.
- **Velocity dynamics.** Argentine currency substitution (into USDT, USD) means velocity is unstable; the quantity-theoretic mapping from supply growth to inflation is not precise. The simulation avoids quantitative inflation claims for this reason.
- **Off-chain corruption.** The smart-contract transparency layer prevents one specific pattern (direct discretionary transfers to unapproved wallets). It does not prevent inflated invoices from "verified" contractors.
- **Oracle dependencies.** Any rule that eventually references external data (CPI, stress indices) relies on decentralized oracle feeds whose manipulation is a distinct problem.
- **Exact peso-regime counterfactual behavior.** The red "discretionary" lines illustrate what *some* discretionary regime would do under fiscal pressure. They are not a prediction of any specific 2026 BCRA action. Under Milei's current inflation-targeting framework, the realistic response is more nuanced than a band-defense story would suggest.

---

## Architecture

```
ars-algo-demo/
├── index.html             layout, panels, buttons
├── app.js                 simulation state, contract.mint(), scenarios, transaction generation
├── ui.js                  Chart.js setup, ledger circular buffer, rAF loop, input handling
├── style.css              light theme, projector-readable
├── vendor/chart.min.js    bundled locally — no CDN dependency
├── README.md              this file
└── LICENSE                MIT
```

Key design choices:
- Deterministic seeded PRNG — reproducible runs.
- `requestAnimationFrame` + elapsed-time bookkeeping instead of `setInterval` — survives background-tab throttling.
- `chart.update('none')` with pre-allocated arrays — no stutter at higher speeds.
- Ledger is a capped (14-row) circular buffer — DOM never grows unboundedly.

---

## Deploying to GitHub Pages

1. Push to a public repo (e.g., `ars-algo-demo`).
2. Repo Settings → Pages → Source: `main` branch, root folder.
3. Live URL appears within 1–2 minutes at `https://<username>.github.io/ars-algo-demo/`.

The `.nojekyll` file is unnecessary for this repo (no underscore-prefixed files), but harmless if added.

---

## References grounding this work

- Kydland, F. E., & Prescott, E. C. (1977). *Rules Rather Than Discretion.*
- Friedman, M. (1960). *A Program for Monetary Stability.*
- Dos Santos, A. (Spring 2026). *International Finance and Macroeconomics*, Lectures 5a, 5b, 7, 9.
- Rey, H. (2013). *Dilemma not Trilemma.*
- Argentina Trading Economics data (M2, inflation, FX) as of March/April 2026.

Full references and the theoretical framework are in `../framework_v2.md` and `../outline_v3.md` of the parent project folder.

---

## License

MIT. Feel free to fork, adapt, or use for teaching.
