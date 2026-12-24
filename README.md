<div align="center">

# Turn20

### *43,252,003,274,489,856,000 scrambled states. At most 20 moves home.*

**A 3D web-based Rubik's Cube Studio & Dual-Solver — pairing a hand-crafted pure-TypeScript Kociemba Two-Phase sprinter with a provably optimal browser WASM solver.**

*Zero scramble-history cheating. Zero quaternion drift. Two brains in your browser.*

[![Live Demo — Play Turn20](https://img.shields.io/badge/Live_Demo-Play_Turn20-4F46E5?style=for-the-badge&logo=githubpages&logoColor=white)](https://tirthamouli.github.io/turn_twenty/)

**[Launch Turn20 Live on GitHub Pages → `tirthamouli.github.io/turn_twenty`](https://tirthamouli.github.io/turn_twenty/)**

[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![Three.js + R3F](https://img.shields.io/badge/Three.js-R3F-181A1F?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Vitest 4](https://img.shields.io/badge/Vitest-385%2F385_Passing-6E9F18?style=flat-square&logo=vitest&logoColor=white)](https://vitest.dev/)
[![Evals 5/5 PASS](https://img.shields.io/badge/Evals-5%2F5_PASS_(M5)-16A34A?style=flat-square)](docs/eval-results/EVAL_REPORT.md)
[![Web Workers + WASM](https://img.shields.io/badge/Workers_%2B_WASM-100%25_Client--Side-654FF0?style=flat-square&logo=webassembly&logoColor=white)](https://webassembly.org/)
[![Material 3 Expressive](https://img.shields.io/badge/UI-Material_3_Expressive-4F5D8C?style=flat-square&logo=materialdesign&logoColor=white)](docs/UI_SPEC.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/turn20_mock_dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/turn20_mock_light.png" />
  <img alt="Turn20 3D Rubik's Cube Studio — Material 3 Expressive UI" src="docs/assets/turn20_mock_dark.png" width="100%" />
</picture>

*Adaptive studio preview — automatically matches your GitHub Light or Dark theme.*

</div>

---

## Why Turn20?

In 2010, mathematicians proved **God's Number** for the 3×3×3 Rubik's Cube: no matter how hopelessly scrambled a cube is across all **43 quintillion** valid states, an optimal sequence of **20 moves or fewer** (Half-Turn Metric) always solves it.

Most browser Rubik's Cube demos cheat by recording your scramble moves and playing them backward — or they let floating-point 3D rotations slowly drift until slices shear off-axis. **Turn20** refuses both shortcuts:

- **Genuine state-based solving only:** Every solver receives strictly a 54-character `URFDLB` `FaceletString` snapshot with zero move history. Scramble it, hand-twist it, or load a classic pattern — the cube has to think its way home.
- **100% client-side dual engines:** Race our from-scratch TypeScript **Kociemba Two-Phase** solver against a **provably optimal WebAssembly H48** solver inside dedicated Web Workers, with zero backend required.
- **Zero-drift 3D studio:** A headless TypeScript cubie engine owns the truth; the React Three Fiber viewport snaps every completed turn back to exact `{-1, 0, 1}` integer grid coordinates and exact 90° orthogonal quaternions.

---

## Dark & Light Material 3 Expressive Studio

Because a Rubik's Cube blasts six saturated WCA sticker colors (`White`, `Yellow`, `Red`, `Orange`, `Green`, `Blue`) at once, Turn20 wraps the stage in a calm **Cool Mineral Slate-Indigo** Material 3 Expressive palette (WCAG AA/AAA & 1.4.11 contrast verified across both themes).

| Dark Mode Studio | Light Mode Studio |
| :---: | :---: |
| ![Turn20 Dark Mode Studio](docs/assets/turn20_mock_dark.png) | ![Turn20 Light Mode Studio](docs/assets/turn20_mock_light.png) |
| Deep mineral slate (`#111318`) with a centered radial studio bloom, rim-lit beveled dark ABS cubies, floating tonal docks, and glowing indigo/plum active pills. | Cool-mineral daylight cyclorama (`#F3F6FB` → `#D7DFEC`) instead of harsh white, so `U` White stickers framed by dark cubie plastic stay razor-sharp. |

---

## Feature Tour

### Two Solvers, One Scramble

Toggle between two radically different solving philosophies — both running off the main thread in dedicated Web Workers — and pit them head-to-head on the exact same scramble with the **Same-Scramble Comparison Card**:

| Capability | Quick Mode (`Fast · Kociemba`) | Shortest Mode (`Optimal · WASM ≤ 20`) |
| :--- | :--- | :--- |
| **Personality** | *The Sprinter* — blinks and hands you a crisp solution | *The Philosopher* — searches until it can prove nothing shorter exists |
| **Engine** | Pure-TS Kociemba Two-Phase IDA\* built from scratch (`src/solvers/kociemba/`), direct Phase 1→2 transition | Vendored [`cs0x7f/cubeopt-wasm`](https://github.com/cs0x7f/cubeopt-wasm) (`1733d1f`, MIT) H48 symmetry IDA\* (`src/solvers/optimal/`) |
| **Move Count** | Anytime ≤ 20 HTM target (`min=17`, `avg=20.06`, `max=22` HTM over 100 random states) | **Provably optimal (≤ 20 HTM)** |
| **Recorded Latency** | `p50 = 31.02 ms`, `p95 = 80.1 ms`, `max = 102.51 ms` | Instant on short scrambles (`49–495 ms` in Chromium `cube48opt1` benchmarks); longer on deep 18–20 HTM states |
| **Tables & Cache** | `5,815,005` B (~5.55 MB) flat TypedArrays; `488.41 ms` one-time BFS build (`0` unvisited) | Lazy-loaded on demand; `64 MB` (`67,108,864` B) chunked IndexedDB cache (`turn20_cubeopt_tables_v1`) |
| **Cancellation** | Cooperative `AbortSignal` + worker cancel | Live depth/elapsed telemetry + `< 100 ms` hard cancel via `worker.terminate()` (`0.42 ms` max Node / `335 ms` UI roundtrip) + lazy respawn |

#### Vendored `cubeopt-wasm` Assets & Integrity

All 5 upstream files from `cs0x7f/cubeopt-wasm` (commit `1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41`, MIT License) are committed under `public/wasm/cubeopt/` totaling **`632,591` bytes (~618 KB)** on disk and verified offline against [`public/wasm/cubeopt/SHA256SUMS.json`](public/wasm/cubeopt/SHA256SUMS.json):

| Tier / File | Disk Size | Runtime Pruning Table | Selection Rule |
| :--- | ---: | ---: | :--- |
| **`cube48opt1`** (`cube48opt1.mjs` + `cube48opt1.wasm`) | `183,096` B + `126,954` B | `h48prun01.dat` (`30,401,280` B / ~30.4 MB) | Low-RAM (`≤ 4 GB`), mobile, and CI / E2E tier |
| **`cube48opt3`** (`cube48opt3.mjs` + `cube48opt3.wasm`) | `183,096` B + `138,377` B | `h48prun31h3.dat` (`243,210,240` B / ~243 MB) | Desktop default (`≥ 8 GB` RAM) |
| **`LICENSE`** | `1,068` B | — | Upstream MIT attribution |

**Zero-Cheat In-Worker Bridge:** Because `cubeopt-wasm` exports `solve_scramble(...)`, `optimal.worker.ts` accepts strictly a 54-char `URFDLB` `FaceletString`, solves it inside the worker with our pure-TS Kociemba engine, calls `invertMoves()`, passes the canonical inverse scramble to `solve_scramble()`, and verifies the returned optimal solution with `src/core` `isSolved` — never touching user move history.

### Production Hosting & COOP/COEP Requirements

`cube48opt*.mjs` uses Emscripten pthreads (`SharedArrayBuffer`), which require cross-origin isolation. Any static host serving Turn20 **must** send both HTTP response headers:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

- `vite.config.ts` already configures both headers for `pnpm dev` (port `5173`) and `vite preview` (port `4173`).
- For static hosts that do not support custom response headers (including the live GitHub Pages deployment at [tirthamouli.github.io/turn_twenty](https://tirthamouli.github.io/turn_twenty/)), Turn20 bundles a self-contained Service Worker (`public/coi-serviceworker.js`) that injects COOP/COEP headers on same-origin HTTPS requests and reloads once to enable `SharedArrayBuffer`.
- If deployed on a host missing these headers or in a context where cross-origin isolation cannot be enabled (`globalThis.crossOriginIsolated !== true` or `SharedArrayBuffer` unavailable), `checkOptimalCapabilities()` gracefully degrades **Optimal** mode with a non-overlapping `StatusBanner` warning while leaving **Fast Kociemba** 100% functional.

### Plain-English by Default, Dev Mode on Demand

Turn20 welcomes casual cubers without burying them in group-theory jargon — and flips into an engineer's cockpit with a single header switch (`Dev Mode`, persisted in `localStorage` as `turn20_dev_mode`):

- **Plain-English Mode (Default):**
  - Clean **Quick** | **Shortest** solver toggle and **Watch** / **Watching** comparison actions.
  - Intuitive **Top / Bottom / Left / Right / Front / Back** manual turning buttons with WCA color dots, `WASD + QE` keyboard hints, and a single `↺ Reverse` toggle.
  - Friendly move-pill tooltips (e.g., *"Front 180° (F2)"*, *"Top Counter-Clockwise (U')"*) and plain-English solvability messages.
  - A replayable **3-Step M3 Expressive Coachmark Tour** on first visit (`turn20_tour_done`, `?` button in the header to replay anytime).
- **Dev Mode (1-Click Toggle):**
  - Switches labels to **Fast · Kociemba** | **Optimal · WASM ≤ 20** and reveals full Singmaster `U / D / L / R / F / B` + `'` + `2` manual controls.
  - Surfaces live IDA\* telemetry (`Phase 1 → Phase 2`, `H48 IDA*`, current depth, nodes explored, elapsed ms, and `IndexedDB Cached` status).
  - Unlocks exact `ValidationResult.code` parity diagnostics (`CORNER_TWIST_PARITY`, `EDGE_FLIP_PARITY`, `PERMUTATION_PARITY`, etc.) and a live, copyable **54-char `URFDLB` `FaceletString` inspector**.

### Fluid 3D, Variable-Speed Time Machine & 6 UX Upgrades

- **Beveled WCA Cubies & Zero Drift:** 26 outer cubies + inner core rendered in React Three Fiber with satin polymer WCA stickers. `PivotAnimator` attaches the 9 slice cubies via `pivot.attach(cubie)` (never `add`), uses pre-allocated scratch vectors/quaternions (zero per-frame heap allocations, zero `setState` in `useFrame`), and snaps finished cubies to exact `{-1, 0, 1}` integers and 90° orthogonal quaternions.
- **Smooth Mid-Solve Speed Slider:** Dial playback across `0.25x` (`1200 ms`), `1x` (`300 ms`), `2x` (`150 ms`), `5x` (`60 ms`), `10x` (`30 ms`), or `Instant` (`0 ms`) — even mid-turn. Double turns (`R2`, `U2`) run at **1.35×** quarter-turn duration, easing switches to linear above `5x`, and `prefers-reduced-motion` snaps to `0 ms`.
- **All 6 Material 3 Expressive UX Upgrades:**
  1. **Zero-Scrollbar Edge-Fade Move Scroller** — CSS edge fades, flanking `‹` / `›` buttons, wheel-to-horizontal & click-drag scrolling, pinned `N / M` counter, deterministic `scrubTo(k)`.
  2. **Scramble Split Button (`Scramble ▾`)** — Random (~20 turns), Easy (6–8 turns), *Checkerboard*, *Superflip*, *Cube-in-a-Cube*, and validated Custom Notation modal.
  3. **Plain-English Default vs. Dev Mode** (`turn20_dev_mode`).
  4. **Promoted Stage Action Bar + Collapsible Right Control Studio** (desktop dock + mobile `76dvh` bottom drawer) + Same-Scramble Comparison Card.
  5. **3-Step Coachmark Tour** (`turn20_tour_done`, `?` replay).
  6. **Non-Overlapping Status Banner Safe Zone** (`--header-safe-top`).

---

## Architecture at a Glance

Turn20 enforces a strict **4-layer unidirectional DAG** with a `FaceletString`-only anti-cheat boundary, verified mechanically on every commit by `pnpm run check:layers` (`scripts/check-layer-boundaries.mjs`):

```mermaid
flowchart TD
  UI["Layer 4b: Studio UI (src/ui/**, src/App.tsx, src/main.tsx)"] --> SC["Layer 4a: 3D R3F Scene (src/scene/**)"]
  UI --> PB["Layer 3: Playback FSM (src/playback/**)"]
  UI -->|"Barrel / types only"| SOL["Layer 2: Dual Solvers (src/solvers/**)"]
  SC --> PB
  SC --> CORE["Layer 1: Headless Cube Core (src/core/**)"]
  PB --> CORE
  PB -.->|"solvers/types.ts only"| SOL
  SOL -->|"FaceletString only (54-char URFDLB)"| FAST["Fast Worker: Pure-TS Kociemba Two-Phase"]
  SOL -->|"FaceletString only (54-char URFDLB)"| OPT["Optimal Worker: cubeopt-wasm H48 IDA*"]
  FAST -.->|"Pure cubie math"| CORE
  OPT -.->|"Validation + Kociemba bridge"| CORE
```

| Layer | Path | Responsibility | Allowed Internal / External Dependencies |
| :--- | :--- | :--- | :--- |
| **1. Headless Cube Core** | `src/core/**` | `Uint8Array` cubie arrays (`cp[8]`, `co[8]`, `ep[12]`, `eo[12]`) ↔ 54-char `URFDLB` `FaceletString`, Singmaster notation, 8-code parity validator, random-state scrambler, 27-cubie 3D projector | `src/core/**` only (pure TS — zero React, Three, DOM, Worker, IDB) |
| **2. Dual Solvers** | `src/solvers/**` | `SolverAdapter.solve(facelets, options)` anti-cheat contract, pure-TS Kociemba (`kociemba/{coords,tables,search}.ts` pure TS + worker/adapter), Optimal `cubeopt-wasm` worker/cache (`optimal/**`), barrel `src/solvers/index.ts` | `src/core/**`, `src/solvers/**` (zero React, Three, `document`, `playback`, `scene`, `ui`; forbids `scrambleMoves`/`moveHistory`) |
| **3. Playback Engine** | `src/playback/**` | Pure-TS FSM, serialized animation queue, `0.25x`–`10x` + `Instant` speed curve (`1.35×` double turns, linear `> 5x`, `0 ms` reduced motion), deterministic scrubbing, `comparisonCache` | `src/core/**`, `src/playback/**`, `src/solvers/types.ts` (pure TS — zero React, Three, DOM, Worker, IDB) |
| **4a. 3D R3F Scene** | `src/scene/**` | Three.js / R3F 27-cubie studio viewport, `PivotAnimator` (`pivot.attach()` + integer/90° quaternion snap-to-grid) | `src/core/**`, `src/playback/**`, `src/scene/**`, React, Three.js, R3F/Drei (zero `solvers/**`, `ui/**`) |
| **4b. Studio UI & App** | `src/ui/**`, `src/{App,main}.tsx` | Material 3 Expressive Tailwind v4 UI + all 6 UX upgrades, keyboard bindings, tour | `src/core/**`, `src/solvers` barrel or `src/solvers/types.ts`, `src/playback/**`, `src/scene/**`, `src/ui/**` (forbids `three`, `@react-three/*`, and all deep `src/solvers/*/*` imports) |

---

## Controls Cheat Sheet

All shortcuts except `Escape` are automatically suppressed when focus is inside `INPUT`, `TEXTAREA`, `SELECT`, or `[contenteditable]`, when `Ctrl`/`Meta`/`Alt` is held, on key repeat, or while the Custom Notation modal or 3-Step Coachmark Tour (`turn20_tour_done`) is open (`src/ui/keyboard.ts`).

### Turning the Cube

| Face (WCA Color) | Plain Mode (`turn20_dev_mode: false`) | Dev Mode (`turn20_dev_mode: true`) | Modifier |
| :--- | :--- | :--- | :--- |
| **Top — U** (White) | `W` | `U` | Hold `Shift` for counter-clockwise (`'` / Reverse) |
| **Bottom — D** (Yellow) | `S` | `D` | Hold `Shift` for counter-clockwise (`'` / Reverse) |
| **Left — L** (Orange) | `A` | `L` | Hold `Shift` for counter-clockwise (`'` / Reverse) |
| **Right — R** (Red) | `D` | `R` | Hold `Shift` for counter-clockwise (`'` / Reverse) |
| **Front — F** (Green) | `E` | `F` | Hold `Shift` for counter-clockwise (`'` / Reverse) |
| **Back — B** (Blue) | `Q` | `B` | Hold `Shift` for counter-clockwise (`'` / Reverse) |

> **Tip:** In Dev Mode, the on-screen Manual Turning pad also provides both `'` (prime) and `2` (180° double turn) modifier toggles.

### Playback, Camera & Navigation

| Control | Action |
| :--- | :--- |
| `Space` | Play / Pause solve simulation (ignored when focus is on interactive controls such as `button`, `a`, or ARIA roles `switch`/`menuitem`/`slider`/`button`) |
| `ArrowLeft` (`←`) / `ArrowRight` (`→`) | Step Backward (inverse move) / Step Forward |
| `Escape` (`Esc`) | Cancel an active solver search, or dismiss an open modal, menu, or coachmark tour |
| Drag Canvas / Scroll | Orbit 3D camera (`OrbitControls`) / Zoom in & out |
| Click Any Move Pill | Deterministically scrub straight to that step index |

---

## Recorded Benchmarks & Verification

Full machine-readable and human-readable scorecards are committed under [`docs/eval-results/EVAL_REPORT.md`](docs/eval-results/EVAL_REPORT.md) and [`docs/eval-results/latest.json`](docs/eval-results/latest.json).

- **Overall Eval Status:** **5/5 suites `PASS`** (Milestone `M5`, generated `2026-12-24T20:51:21.703Z`, Node `v24.15.0`, recorded eval commit `b2abdc60315f9f77d730dcb7bd779f764a67dcce`)
- **Automated Test Suite (`pnpm test`):** **385/385** unit, property, and `jsdom` tests passing across **23** test files

### Evaluation Suite Summary

| Suite ID | Milestone | Status | Duration | Recorded Metrics & Gates |
| :--- | :---: | :---: | ---: | :--- |
| `m1-core` | M1 | PASS | `204.84 ms` | `10,000/10,000` legal random-walk steps + exact inverse return; `1,000/1,000` cubie↔facelet bijections; `8/8` `ValidationErrorCode` parity fixtures; group laws (`X⁴=I`, `(RUR'U')⁶=I`, `(RU)¹⁰⁵=I`) + 3 presets; `100/100` 27-cubie 3D projections (54/54 sticker parity) |
| `m2-playback-drift` | M2 | PASS | `161.33 ms` | `500` consecutive pivot moves (incl. 10 mid-turn speed changes) + `100` deterministic scrubs (incl. 25 mid-turn cancellations); max pos drift = **`0`**; max quat dot error = **`1.11e-16`** (gate `< 1e-12`); `1,100/1,100` (100%) 3D-to-URFDLB sticker parity |
| `m3-fast-kociemba` | M3 | PASS | `4,609.01 ms` | `100/100` history-stripped random states solved & Core-verified; table init **`488.41 ms`** (`5,815,005` B, `0` unvisited); p50 = **`31.02 ms`** (gate `≤ 80 ms`), p95 = **`80.1 ms`** (gate `≤ 200 ms`), max = **`102.51 ms`**; min = `17`, avg = **`20.06`**, max = **`22` HTM** (gate `≤ 22`) |
| `m3-optimal-wasm` | M3 | PASS | `520.11 ms` | `5/5` SHA-256 vendored WASM assets verified (`632,591` B); COOP/COEP fallback & capability matrix verified (`8` checks); hard cancel via `worker.terminate()` = **`0.42 ms`** max across 5 trials (gate `< 100 ms`); `14/14` Zero-Cheat bridge cases & `11/11` output parser cases; `live_wasm_optimality: passed` |
| `m5-browser-e2e` | M5 | PASS | `2.05 ms` | Live Chromium `http://localhost:5173` (`cube48opt1` tier): `crossOriginIsolated = true`, `SharedArrayBuffer = true`, **`0` console / `0` page / `0` WebGL errors**; WebGL rendered on Desktop `1440×900` & Mobile `390×844`; all 6 UX upgrades + `13/13` a11y checks (`≥ 48px` touch targets, WCAG AA contrast, zero native scrollbars, non-overlapping banners, `76dvh` mobile drawer at `641/646px`, IndexedDB cache hit & browser cancel `335 ms` UI roundtrip) |

### Live Chromium Optimal WASM Benchmarks (`cube48opt1`)

| Benchmark Scramble | Optimal Solution | Optimal HTM | Fast HTM | Optimal Time | Verified |
| :--- | :--- | :---: | :---: | ---: | :---: |
| `R U R' U'` | `U R U' R'` | **`4`** | `10` | `495 ms` | Provably optimal (`isSolved`) |
| `Checkerboard` | `U2 D2 F2 B2 R2 L2` | **`6`** | `6` | `111 ms` | Provably optimal (`isSolved`) |
| `R U F' L D' B` | `B' D L' F U' R'` | **`6`** | — | `49 ms` | Provably optimal (`isSolved`) |

### Live Browser E2E Proof Gallery

Captured in live Chromium against `http://localhost:5173` during Milestone 5 verification ([full report](docs/eval-results/EVAL_REPORT.md) · [raw JSON](docs/eval-results/latest.json)):

| Desktop Dark — Plain-English UI (`1440×900`) | Desktop Light — Dev Mode & Diagnostics (`1440×900`) |
| :---: | :---: |
| ![Desktop Dark Plain-English UI](docs/eval-results/screenshots/desktop-dark-plain.png) | ![Desktop Light Dev Mode UI](docs/eval-results/screenshots/desktop-light-dev.png) |
| **Comparison & Edge-Fade Move Scroller** | **Mobile Dark — Collapsible `76dvh` Drawer (`390×844`)** |
| ![Same-Scramble Comparison and Playback](docs/eval-results/screenshots/comparison-playback.png) | ![Mobile Dark Collapsible Drawer](docs/eval-results/screenshots/mobile-dark-drawer.png) |

---

## AI-First Engineering & Living Docs

Turn20 is engineered end-to-end as an **AI-first benchmark repository** — pairing structured specs, strict architectural guardrails, and repeatable automated evaluations across all 25 atomic commits (`M0`–`M5`).

- **Living Specs (`docs/`):**
  - [High-Level Design (`docs/HLD.md`)](docs/HLD.md) — cubie math, Two-Phase coordinate spaces, WASM H48 integration, data contracts, and risk mitigations.
  - [Material 3 Expressive UI Spec (`docs/UI_SPEC.md`)](docs/UI_SPEC.md) — tonal color tokens, WCAG contrast tables, Tailwind v4 `@theme` config, and UX upgrade specs.
  - [Implementation Plan (`docs/IMPLEMENTATION_PLAN.md`)](docs/IMPLEMENTATION_PLAN.md) — complete `M0`–`M5` commit blueprint & completion ledger.
  - [Evaluation Specification (`docs/EVALS.md`)](docs/EVALS.md) — group-theory invariants, anti-cheat random-state solving tests, drift checks, and UI/accessibility rubrics.
  - [Evaluation Scorecard (`docs/eval-results/EVAL_REPORT.md`)](docs/eval-results/EVAL_REPORT.md) & [`docs/eval-results/latest.json`](docs/eval-results/latest.json) — recorded 5/5 `PASS` M5 results.
- **Agent Harness & Domain Skills:**
  - [`AGENTS.md`](AGENTS.md) & [`orchestrator.config.json`](orchestrator.config.json) — repo-level coding rules, strict TypeScript/Tailwind v4 policies, and orchestration config.
  - [`.agents/skills/`](.agents/skills/) — 4 dedicated Turn20 domain skills covering core cube math, solver architecture, 3D R3F studio rendering, and M3 Expressive UI verification.

---

## Quickstart

### Prerequisites

- **Node.js 24+** (verified on `v24.15.0`)
- **pnpm** (`corepack enable` or standalone install)
- **WSL 2 Linux recommendation:** Keep the repository on the native Linux filesystem (avoid `/mnt/c`) for fast Vite HMR, `pnpm` installs, and Vitest runs.

### Run Locally

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5173` in your browser, hit **Scramble**, and watch both solvers race to 20 (or fewer). To test the production bundle locally with matching COOP/COEP headers:

```bash
pnpm build
pnpm exec vite preview   # serves on http://localhost:4173 (host: true) with COOP/COEP headers
```

### Canonical Scripts Reference

| Command | Description |
| :--- | :--- |
| `pnpm dev` | Start Vite dev server (`host: true`, port `5173`) with COOP/COEP headers for WASM workers |
| `pnpm build` | Produce the production Vite bundle |
| `pnpm typecheck` | Run strict TypeScript check (`tsc --noEmit`: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) |
| `pnpm lint` | Run ESLint 9 `strictTypeChecked` (`eslint .`) |
| `pnpm test` | Execute Vitest 4 (`vitest run` — 23 test files, 385 unit/property/`jsdom` tests) |
| `pnpm run check:layers` | Enforce the 4-layer DAG & anti-cheat boundary (`node scripts/check-layer-boundaries.mjs`) |
| `pnpm run eval` | Run progressive Vite SSR eval runner (`node scripts/run-evals.mjs`) → [`docs/eval-results/EVAL_REPORT.md`](docs/eval-results/EVAL_REPORT.md) & [`latest.json`](docs/eval-results/latest.json) |

---

<div align="center">

**Turn20** — *Built to solve any of 43 quintillion states, cleanly, inside your browser.*

[HLD](docs/HLD.md) · [UI Spec](docs/UI_SPEC.md) · [Implementation Plan](docs/IMPLEMENTATION_PLAN.md) · [Evals](docs/EVALS.md) · [Eval Report](docs/eval-results/EVAL_REPORT.md)

</div>
