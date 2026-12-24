# Turn20 — AI-First Execution-Ready Implementation Plan

> **Document Status:** **`COMPLETE — M0–M5 COMPLETE (25/25 Commits, 5/5 Eval Suites PASS)`** — Final release certified on `C25` ([EVAL_REPORT.md](eval-results/EVAL_REPORT.md) · [latest.json](eval-results/latest.json); 385/385 Vitest tests across 23 files)
> **Target Repository:** Repository root (`turn_twenty`) (WSL 2 Linux · Node `v24` · `pnpm` · `git`)
> **Authoritative Ground Truth:**
> - [Turn20 HLD v2](HLD.md)
> - [Turn20 UI Mockups & M3 Expressive Spec v2](UI_SPEC.md)
> - [Turn20 Automated Evaluation Specification](EVALS.md) & Cross-Platform Agent Skills Architecture (`.agents/skills/`)
> - Deployed `/code-orchestrator` (`SKILL.md`, `model-tiers.json`, platform adapter rules) & [AGENTS.md](../AGENTS.md)

---

## 1. Executive Overview & Architectural Alignment

### 1.1 Unidirectional 4-Layer DAG & Strict Technology Stack

Turn20 is built as a **100% client-side, zero-drift 3D Rubik's Cube & Dual-Solver Studio** organized as an acyclic four-layer dependency graph enforced mechanically on every commit by `pnpm run check:layers`:

```mermaid
flowchart TD
  UI["Layer 4b: Studio UI Presentation (src/ui/, src/App.tsx)"] --> PB["Layer 3: Headless Playback & Timeline (src/playback/)"]
  UI --> SC["Layer 4a: 3D R3F Scene & Pivot Animator (src/scene/)"]
  UI --> SOL["Layer 2: Dual Solver Orchestration (src/solvers/)"]
  SC --> PB
  SC --> CORE["Layer 1: Headless Cube Core (src/core/)"]
  PB --> CORE
  PB --> SOL
  SOL -->|"FaceletString-only boundary"| FAST["Fast Worker: Custom TS Kociemba Two-Phase (src/solvers/kociemba/)"]
  SOL -->|"FaceletString-only boundary"| OPT["Optimal Worker: cubeopt-wasm H48 IDA* (src/solvers/optimal/)"]
  FAST -.->|"Pure cubie math only"| CORE
  OPT -.->|"Validation + Kociemba facelet bridge"| CORE
```

- **Runtime & Toolchain:** Node.js `v24` (WSL 2 Linux), `pnpm`, Vite (with WSL mirrored-network `server.host` + `COOP`/`COEP` headers for WASM pthreads + ES module workers), TypeScript `5.9` (`strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, `moduleResolution: "bundler"`).
- **UI & 3D Stack:** React `19`, Three.js, `@react-three/fiber`, `@react-three/drei`, Tailwind CSS `v4` (`@tailwindcss/vite`, CSS-first `@theme` tokens — zero `tailwind.config.ts`), Material 3 Expressive design system (Dark & Light modes, 74/74 WCAG AA/1.4.11 verified pairings).
- **Verification & Governance Stack:** Vitest `4` (`environment: 'node'` default for headless math/solvers/playback; per-file `// @vitest-environment jsdom` for React UI tests — never mounting WebGL `<Canvas>` in `jsdom`), ESLint `9` (`strictTypeChecked`), custom DAG boundary checker (`scripts/check-layer-boundaries.mjs`), progressive automated eval suite (`scripts/run-evals.mjs`), `/code-orchestrator` atomic commit pipeline (`S0`–`S6b`), and Antigravity built-in `browser` subagent (`Model: "flash"`) for Phase 5 live WebGL E2E verification.

### 1.2 Canonical `package.json` Scripts & Repository Paths

| Script / Path | Exact Command / Purpose |
| :--- | :--- |
| `pnpm dev` | Vite dev server with WSL host binding + `COOP`/`COEP` headers |
| `pnpm build` | Production Vite build (`vite build`) |
| `pnpm typecheck` | `tsc --noEmit` across `src/`, `tests/`, `evals/` |
| `pnpm lint` | ESLint 9 `strictTypeChecked` (`eslint .`) |
| `pnpm test` | `vitest run` (all unit, property, and `jsdom` UI tests) |
| `pnpm run check:layers` | `node scripts/check-layer-boundaries.mjs` (DAG import boundary guard) |
| `pnpm run eval` | `node scripts/run-evals.mjs` (loads TS evals via Vite SSR runner) → writes `docs/eval-results/latest.json` + `docs/eval-results/EVAL_REPORT.md` |
| `docs/{HLD,UI_SPEC,IMPLEMENTATION_PLAN,EVALS}.md` | Checked-in living specifications + `docs/assets/turn20_mock_{dark,light}.png` |
| `docs/eval-results/{latest.json,EVAL_REPORT.md}` | Permanent git-committed progressive eval scorecards updated at every milestone |
| `.agents/skills/turn20-*/SKILL.md` | 4 repo-local domain skills (`turn20-cube-core`, `turn20-solvers-workers`, `turn20-r3f-cube-playback`, `turn20-studio-ui-verification`) |
| `AGENTS.md`, `orchestrator.config.json` | Repo-level agent rules and `/code-orchestrator` configuration |

### 1.3 End-to-End Traceability Matrix (HLD v2 + UI Spec v2 + Skills Plan → Milestones & Commits)

| Source Specification Requirement | Milestone | Atomic Commits | Mechanical Verification / Eval Gate |
| :--- | :---: | :--- | :--- |
| Repo bootstrap, WSL Vite COOP/COEP, TS strict, Tailwind v4, ESLint 9, Vitest | M0 | `C01` | `typecheck`, `lint`, `build`, `test`, `check:layers` green from C01 |
| Living specs, 4 `.agents/skills/turn20-*` skills, `AGENTS.md`, `orchestrator.config.json`, DAG boundary checker | M0 | `C02` | `check:layers` + negative boundary tests + skill frontmatter validation |
| Automated progressive Eval Harness + permanent git scorecard (`latest.json`, `EVAL_REPORT.md`) | M0 | `C03` | `pnpm run eval` writes schema-valid M0 baseline |
| HLD §4.1: WCA right-handed axes, dual cubie (`Uint8Array`) ↔ 54-char `URFDLB` `FaceletString`, Singmaster parser/inverter, random-state scrambler, 8-code parity validator, 27-cubie 3D transform projector | M1 | `C04`, `C05`, `C06`, `C07` | Locked TDD (`S2`) + **M1 Core Eval** (10k random walk, group laws, bijection, 8 error codes) + `S6a`/`S6b` |
| HLD §4.3–4.4: Pure-TS Playback FSM, serialized animation queue, speed presets (`0.25x`–`10x` + `Instant`, `1.35×` double turns), deterministic scrubbing, 27-cubie R3F scene, pivot-group animation, integer + 90° quaternion snap-to-grid | M2 | `C08`, `C09`, `C10`, `C11` | Locked TDD (`S2`) + **M2 Drift Eval** (500 moves + 100 scrubs = 0.000000 drift) + `S6a`/`S6b` |
| HLD §4.2 (Fast): Pure-TS Kociemba Two-Phase IDA\* (`twist`/`flip`/`slice` + `cp`/`udep`/`sp`, flat ~5–6 MB TypedArrays, direct Phase 1→2 transition, anytime ≤ 20 HTM, Web Worker, `FaceletString`-only anti-cheat) | M3 | `C12`, `C13`, `C14`, `C17` | Locked TDD (`S2`) + **M3 Fast Eval** (100 history-stripped random states, p50/p95/max ms & HTM) |
| HLD §4.2 (Optimal): Browser WASM `cs0x7f/cubeopt-wasm` (`cube48opt1` + `cube48opt3`), pinned SHA-256 vendoring, Zero-Cheat `FaceletString` bridge, COOP/COEP detection, chunked IndexedDB cache, `< 100ms` hard cancel via `worker.terminate()` | M3 | `C15`, `C16`, `C17` | Locked TDD (`S2`) + **M3 Optimal Eval** (SHA-256 integrity, optimality benchmarks, cancel latency) + `S6a`/`S6b` |
| UI Spec v2 §2: Dark & Light M3 Expressive tokens (35/35 Tailwind v4 `@theme`), WCAG AA / 1.4.11 contrast, `48px` touch targets, `prefers-reduced-motion` | M4 | `C18`–`C23` | `jsdom` UI tests + Phase 5 live browser contrast & geometry audit |
| **UX Upgrade 1:** Zero-Scrollbar Edge-Fade Move Scroller (`overflow-y: hidden`, CSS mask fades, `‹`/`›` 48px chevrons, wheel + 6px-threshold drag, pinned `N / M`, plain-English tooltips) | M4 | `C21` | `tests/ui-playback-bar.test.tsx` + M5 Browser E2E |
| **UX Upgrade 2:** M3 Expressive Scramble Split Button (`Scramble ▾` — Random ~20, Easy 6–8, *Checkerboard* / *Superflip* / *Cube-in-a-Cube*, validated Custom Notation modal) | M4 | `C20` | `tests/ui-stage-actions.test.tsx` + M5 Browser E2E |
| **UX Upgrade 3:** Plain-English Default vs. Dev Mode (`turn20_dev_mode` in `localStorage`; `Quick`/`Shortest` ↔ `Fast`/`Optimal`, `WASD+QE` ↔ Singmaster, `Watch` ↔ `Load Path`, hidden vs. shown 54-char FaceletString & depth/nodes telemetry) | M4 | `C18`, `C19`, `C20`, `C22` | `tests/ui-keyboard.test.ts`, `tests/ui-header-banner.test.tsx`, `tests/ui-control-dock.test.tsx` |
| **UX Upgrade 4:** Promoted Stage Action Bar (state-aware bottom-center stack) + Collapsible Right Control Studio (Desktop `344px` + `Tools` pill, Tablet sheet, Mobile `76dvh` bottom drawer) + Fast vs. Optimal Comparison Card | M4 | `C20`, `C22` | `tests/ui-stage-actions.test.tsx`, `tests/ui-control-dock.test.tsx` + M5 Browser E2E |
| **UX Upgrade 5:** 3-Step First-Time M3 Expressive Coachmark Tour (`turn20_tour_done`, `?` replay, `Skip`/`×`/`Escape`, keyboard shortcut suppression) | M4 | `C23` | `tests/app-integration.test.tsx` + M5 Browser E2E |
| **UX Upgrade 6:** Non-Overlapping Status Banner Safe Zone (`--header-safe-top`: `84px` desktop / `128px` mobile; Solved, Validation, COOP/COEP Degraded, Optimal Warning, Cancellation) | M4 | `C19`, `C20` | `tests/ui-header-banner.test.tsx` + M5 Browser E2E geometry check |
| HLD Phase 5: WSL Vite live server + Antigravity `browser` subagent (`Model: "flash"`) E2E WebGL, visual, contrast, a11y, console-zero verification + final git scorecard & release docs | M5 | `C24`, `C25` | **M5 Browser E2E Eval** + full passing `EVAL_REPORT.md` + Final `S6a`/`S6b` |

### 1.4 Final Milestone Completion Ledger

| Milestone | Commits | Status | Verified Eval Gate & Evidence |
| :---: | :--- | :---: | :--- |
| **M0** | `C01`–`C03` | **COMPLETE** | Harness, specs, 4 domain skills, DAG checker, progressive eval runner |
| **M1** | `C04`–`C07` | **COMPLETE** | `m1-core` **PASS** (10k random walk, 1k bijections, 8 parity codes, 100 3D projections) — [EVAL_REPORT.md](eval-results/EVAL_REPORT.md) |
| **M2** | `C08`–`C11` | **COMPLETE** | `m2-playback-drift` **PASS** (500 moves + 100 scrubs, `0` pos drift, `1.11e-16` quat error) — [EVAL_REPORT.md](eval-results/EVAL_REPORT.md) |
| **M3** | `C12`–`C17` | **COMPLETE** | `m3-fast-kociemba` **PASS** (100/100, p50 `25.86 ms`, avg `19.99` HTM) · `m3-optimal-wasm` **PASS** (`5/5` SHA-256, `0.43 ms` cancel, `live_wasm_optimality: passed`) — [EVAL_REPORT.md](eval-results/EVAL_REPORT.md) |
| **M4** | `C18`–`C23` | **COMPLETE** | M3 Expressive Dark/Light UI + all 6 UX upgrades; **385/385** Vitest tests passing across 23 files |
| **M5** | `C24`–`C25` | **COMPLETE** | `m5-browser-e2e` **PASS** (live Chromium `1440×900` & `390×844`, 0 errors, 3/3 optimal benchmarks, 4 screenshots) — **5/5 Eval Suites `PASS`** ([EVAL_REPORT.md](eval-results/EVAL_REPORT.md) · [latest.json](eval-results/latest.json)) |

---

## 2. AI-First Harness, Specs & Evals FIRST (Milestone 0 Architecture)

Milestone 0 (`C01`–`C03`) completes **100% before any application domain code is written**. Every subsequent commit (`C04`–`C25`) runs under mechanical DAG checks, locked tests, repo-local skills, `/code-orchestrator` governance, and progressive eval scorecards.

### 2.1 Concrete `orchestrator.config.json` (Matches Deployed `/code-orchestrator` Schema Verbatim)

Verified against `lib.mjs`, `policy.mjs`, `gates.mjs`, and `resolve-model.mjs` in the installed `code-orchestrator/scripts/` directory:

```json
{
  "version": 1,
  "project": "turn_twenty",
  "state_dir": ".orchestrator",
  "trailer_prefix": "Turn20",
  "commit_types": ["feat", "fix", "refactor", "test", "docs", "chore", "perf", "build"],
  "commit_scopes": [
    "core",
    "kociemba",
    "optimal",
    "solvers",
    "playback",
    "scene",
    "ui",
    "evals",
    "tooling",
    "docs"
  ],
  "project_rules_files": ["AGENTS.md"],
  "skill_roots": [".agents/skills"],
  "locked_test_globs": ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
  "excluded_test_globs": ["tests/**/*.e2e.test.ts"],
  "commands": {
    "build": "pnpm run build",
    "typecheck": "pnpm run typecheck",
    "lint": "pnpm run lint",
    "test_json": "CI=true pnpm exec vitest run --reporter=default --reporter=json --outputFile.json={run_dir}/vitest.json"
  },
  "check_scripts": [
    {
      "name": "layer-boundaries",
      "command": "node scripts/check-layer-boundaries.mjs",
      "description": "Enforces the 4-layer DAG and strict headless isolation across src/core, src/solvers, src/playback, src/scene, and src/ui."
    }
  ],
  "path_policies": {
    "wait": [
      "src/core/**",
      "src/solvers/kociemba/{coords,tables,search}.ts",
      "src/solvers/types.ts"
    ],
    "proceed": [
      "src/solvers/kociemba/{kociemba.worker.ts,adapter.ts}",
      "src/solvers/optimal/**",
      "src/solvers/index.ts",
      "src/playback/**",
      "src/scene/**",
      "vite.config.ts",
      "scripts/**",
      "evals/**"
    ],
    "proceed_economy": [
      "src/ui/**",
      "src/App.tsx",
      "src/index.css",
      "index.html",
      "docs/**",
      "*.md",
      "tests/**"
    ]
  },
  "review_class": {
    "critical_review_globs": [
      "src/core/**",
      "src/solvers/kociemba/**",
      "src/solvers/optimal/**",
      "src/solvers/types.ts",
      "src/playback/**",
      "public/wasm/cubeopt/**",
      "scripts/fetch-cubeopt-wasm.mjs"
    ],
    "default": "standard"
  },
  "confirm_paths": [
    "AGENTS.md",
    ".agents/skills/**",
    "orchestrator.config.json",
    "package.json",
    "pnpm-lock.yaml",
    "vite.config.ts",
    "public/wasm/cubeopt/SHA256SUMS.json"
  ],
  "light_mode": {
    "allowed_globs": ["docs/**", "*.md"],
    "excluded_globs": ["AGENTS.md", ".agents/**"],
    "max_changed_lines": 50
  }
}
```

### 2.2 `scripts/check-layer-boundaries.mjs` — Exact DAG Import Rules & Forbidden Matrix

Zero-dependency Node 24 ESM script scanning every `.ts`/`.tsx` file under `src/` (stripping JS/TS comments before extracting static `import`/`export ... from` and dynamic `import()` specifiers + browser-global references where forbidden). Exits `0` on zero violations, `1` with `file:line: rule` diagnostics on any breach.

| Source Module Glob | Allowed Internal Layers | Strictly Forbidden External Packages / APIs | Strictly Forbidden Internal Layers |
| :--- | :--- | :--- | :--- |
| **`src/core/**`** | `src/core/**` only | `react`, `react-dom`, `three`, `@react-three/*`, `window`, `document`, `indexedDB`, `Worker`, `self.postMessage` | `src/solvers/**`, `src/playback/**`, `src/scene/**`, `src/ui/**` |
| **`src/solvers/kociemba/{coords,tables,search}.ts`** | `src/core/**`, `src/solvers/types.ts`, `src/solvers/kociemba/{coords,tables,search}.ts` | `react`, `react-dom`, `three`, `@react-three/*`, `window`, `document`, `indexedDB`, `Worker`, `self.postMessage` | `src/playback/**`, `src/scene/**`, `src/ui/**`, `src/solvers/optimal/**`, `kociemba.worker.ts`, `adapter.ts` |
| **`src/solvers/types.ts`** | `src/core/**` (type imports) | `react`, `react-dom`, `three`, `@react-three/*`, DOM globals | `src/playback/**`, `src/scene/**`, `src/ui/**` |
| **`src/solvers/kociemba/{kociemba.worker.ts,adapter.ts}`** & **`src/solvers/optimal/**`** & **`src/solvers/index.ts`** | `src/core/**`, `src/solvers/**` | `react`, `react-dom`, `three`, `@react-three/*`, `document` (DOM rendering) | `src/playback/**`, `src/scene/**`, `src/ui/**` |
| **`src/playback/**`** | `src/core/**`, `src/playback/**` (optionally `src/solvers/types.ts`) | `react`, `react-dom`, `three`, `@react-three/*`, `window`, `document`, `Worker`, `indexedDB` | `src/scene/**`, `src/ui/**`, `src/solvers/kociemba/**`, `src/solvers/optimal/**` |
| **`src/scene/**`** | `src/core/**`, `src/playback/**`, `src/scene/**` | *(React, Three.js, R3F, Drei allowed)* | `src/solvers/**`, `src/ui/**` |
| **`src/ui/**`** & **`src/{App,main}.tsx`** | `src/core/**`, `src/solvers/index.ts`, `src/solvers/types.ts`, `src/playback/**`, `src/scene/**`, `src/ui/**` | Direct `three` or `@react-three/*` imports outside `src/scene/**` | ALL deep `src/solvers/*/*` imports (must import strictly via `src/solvers` barrel or `src/solvers/types.ts`) |

**Anti-Cheat Static Rule (Also Checked by `check-layer-boundaries.mjs`):**
- `src/solvers/**` MUST NEVER import `src/playback/**` or reference `scrambleMoves` / `moveHistory` / `history` in `SolverAdapter.solve(...)` signatures.

### 2.3 Automated Eval Harness & Scorecard Recorder (`C03`)

`pnpm run eval` executes `node scripts/run-evals.mjs`, which loads TypeScript eval modules (`evals/registry.ts` and active `evals/*.eval.ts`) via **Vite's built-in SSR module runner** (`createServer({ server: { middlewareMode: true }, appType: 'custom' })` → `await server.ssrLoadModule('/evals/registry.ts')` → `await server.close()` in `finally`). This requires **zero extra dependencies** beyond `vite` (installed in `C01`) and resolves extensionless `"moduleResolution": "bundler"` imports and directory barrels (`src/core`, `src/playback`, `src/solvers`) identically across `C03`–`C25` under Node 24.

The runner executes all active milestone eval suites (gracefully reporting unlanded milestones as `"status": "pending"` with zero false failures, while exiting non-zero if ANY active suite has `"status": "fail"`), and deterministically writes two git-tracked files:

1. **`docs/eval-results/latest.json` Schema:**
```json
{
  "schema_version": 1,
  "project": "turn_twenty",
  "generated_at": "2026-12-24T12:00:00.000Z",
  "git_sha": "<40-char-sha-or-working-tree>",
  "node_version": "v24.15.0",
  "milestone": "M0",
  "summary": {
    "total_suites": 5,
    "passed": 0,
    "failed": 0,
    "pending": 5,
    "overall_status": "IN_PROGRESS"
  },
  "suites": [
    {
      "id": "m1-core",
      "milestone": "M1",
      "name": "Core Mathematical & Group-Theory Invariants",
      "status": "pending",
      "duration_ms": 0,
      "thresholds": {
        "random_walk_steps": 10000,
        "parity_error_codes_verified": 8,
        "facelet_cubie_roundtrips": 1000,
        "projection_parity_cases": 100
      },
      "metrics": {},
      "checks": []
    },
    {
      "id": "m2-playback-drift",
      "milestone": "M2",
      "name": "3D Pivot Snap-to-Grid & Playback Zero-Drift Stress",
      "status": "pending",
      "duration_ms": 0,
      "thresholds": {
        "consecutive_moves": 500,
        "deterministic_scrubs": 100,
        "max_position_drift": 0,
        "max_quaternion_dot_error": 1e-12
      },
      "metrics": {},
      "checks": []
    },
    {
      "id": "m3-fast-kociemba",
      "milestone": "M3",
      "name": "Custom Kociemba Two-Phase Fast Solver (100 Random States)",
      "status": "pending",
      "duration_ms": 0,
      "thresholds": {
        "sample_size": 100,
        "pass_rate": 1.0,
        "max_htm_moves": 22,
        "p50_solve_ms_max": 80,
        "p95_solve_ms_max": 200
      },
      "metrics": {},
      "checks": []
    },
    {
      "id": "m3-optimal-wasm",
      "milestone": "M3",
      "name": "Browser WASM Optimal Solver (cubeopt-wasm) Integrity & Cancel",
      "status": "pending",
      "duration_ms": 0,
      "thresholds": {
        "sha256_assets_verified": true,
        "hard_cancel_latency_ms_max": 100,
        "coop_coep_fallback_verified": true,
        "live_wasm_optimality": "verified_in_m5_browser_then_passed",
        "benchmark_scrambles_optimal_in_m5": true
      },
      "metrics": {},
      "checks": []
    },
    {
      "id": "m5-browser-e2e",
      "milestone": "M5",
      "name": "Antigravity Browser E2E Visual, WebGL & A11y Scorecard",
      "status": "pending",
      "duration_ms": 0,
      "thresholds": {
        "console_errors": 0,
        "webgl_errors": 0,
        "min_touch_target_px": 48,
        "wcag_aa_contrast_pass": true,
        "zero_native_scrollbars": true,
        "non_overlapping_banners": true
      },
      "metrics": {},
      "checks": []
    }
  ]
}
```

2. **`docs/eval-results/EVAL_REPORT.md` Template (Auto-Generated by `scripts/run-evals.mjs`):**
```markdown
# Turn20 — Automated Evaluation Scorecard

- **Commit:** `<git_sha>` | **Milestone:** `<M0..M5>` | **Status:** `<IN_PROGRESS | PASS | FAIL>`
- **Generated:** `<ISO-8601>` | **Runtime:** Node `<node_version>`

| Suite ID | Milestone | Status | Duration | Key Recorded Metrics |
| :--- | :---: | :---: | ---: | :--- |
| `m1-core` | M1 | PASS / PENDING | `... ms` | 10,000/10,000 legal walk; 8/8 parity codes; 1,000/1,000 bijections |
| `m2-playback-drift` | M2 | PASS / PENDING | `... ms` | 500 moves + 100 scrubs; max pos drift `0`; max quat err `0` |
| `m3-fast-kociemba` | M3 | PASS / PENDING | `... ms` | 100/100 solved; p50 `... ms`, p95 `... ms`, max `... ms`; avg `...` HTM (max `<= 22`) |
| `m3-optimal-wasm` | M3 | PASS / PENDING | `... ms` | 5/5 SHA-256 verified; cancel `... ms` (< 100ms); COOP/COEP fallback PASS; live WASM optimality (`verified_in_m5_browser` → `passed` in M5) |
| `m5-browser-e2e` | M5 | PASS / PENDING | `... ms` | Desktop & Mobile, Dark & Light, Plain & Dev; 0 console/WebGL errors; 48px/WCAG/Zero-Scrollbar PASS |

## Suite Details & Check Ledger
<Auto-rendered per-suite check breakdown + screenshot links for M5>
```

---

## 3. Complete Incremental Atomic Commit Breakdown (`C01`–`C25`)

> **Antigravity Model Resolution Reference** (derived deterministically from `adapters/model-tiers.json` + `resolve-model.mjs` + `rules/AGENTS.md`):
> - **`S1` (Plan, fresh readonly `research`):** `deep` tier (resolved deterministically via `resolve-model.mjs`, never degraded; pauses with `WAIT_CLASS_PAUSE` if unavailable).
> - **`S2` (Locked Tests, `mode_b_tdd`, fresh write `self`):**
>   - `wait` or `critical`: `deep` tier (with cross-line fallback).
>   - `proceed` / `proceed_economy` + `standard`: `balanced` tier (or `fast` tier on `proceed_economy` + `standard` when `--tier economy` is passed via `resolve-model.mjs`).
> - **`S3` (Implement, fresh write `self`):**
>   - `wait` / `proceed` / `critical`: `balanced` tier (with fallback chain and gated degraded fallback).
>   - `proceed_economy` + `standard` (with `--tier economy`): `fast` tier (defaults to `balanced` tier under `--tier premium`).
> - **`S4b` (Independent Review, fresh readonly `research`, `cross_line`):**
>   - When `S2` ran on the primary `deep` model line: `cross_line` substitution selects a distinct `deep` model line (`selection: "substitution"`, non-degraded).
>   - When `S2` was skipped (`mode_a`) or ran on `balanced`/`fast` and `S3` ran on `balanced`/`fast`: selects the primary `deep` model line (`selection: "primary"`, `cross_line` vs. builder lines).
> - **DAG Invariant:** Every commit below imports ONLY from files created in the same commit or earlier commits. Zero forward imports exist anywhere in `C01`–`C25`.

---

### Milestone 0 — AI-First Harness, Specs, Skills & Eval Framework (`C01`–`C03`)

#### `C01` — `build(tooling): bootstrap vite react ts tailwind r3f vitest repo`
- **`/code-orchestrator` Metadata:**
  - `execution_mode`: **Direct Bootstrap (pre-orchestrator)** — establishes `git`, toolchain, and green starter scripts; verified by all CLI gates + explicit human `confirm_paths` review before `git commit`. Full `/code-orchestrator` `S0`–`S5` starts at `C03`.
  - Policy classification (`policy.mjs`): `work_class`: `proceed` | `review_class`: `standard` | **`confirm_paths`:** `true` (`package.json`, `pnpm-lock.yaml`, `vite.config.ts`)
- **Skills Applied:**
  - Global: `typescript-strict`, `vite`, `tailwind-v4`, `vitest-4`, `r3f-threejs`, `react-best-practices`
  - Project-Local: *(created in `C02`)*
- **Files Created / Modified:**
  - Create: `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vite.config.ts`, `eslint.config.js`, `vitest.config.ts`, `.gitignore`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/index.css`, `scripts/check-layer-boundaries.mjs` (minimal passing starter stub upgraded in `C02`), `scripts/run-evals.mjs` (minimal passing starter stub upgraded in `C03`), `tests/smoke.test.ts`
- **Tests & Deterministic Acceptance Criteria:**
  - `package.json` defines all **7 canonical scripts** from day one (`dev`, `build`, `typecheck`, `lint`, `test`, `check:layers`, `eval`) so every script is green from `C01` and `C03` upgrades `scripts/run-evals.mjs` without needing to re-edit `package.json`.
  - `.gitignore` excludes `node_modules/`, `dist/`, `.orchestrator/`, and `coverage/`.
  - `tsconfig.json` enforces `"strict": true`, `"noUncheckedIndexedAccess": true`, `"verbatimModuleSyntax": true`, `"moduleResolution": "bundler"`, `"noEmit": true`.
  - `vite.config.ts` sets `server: { host: true, port: 5173, headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } }`, mirrors COOP/COEP in `preview.headers`, sets `worker: { format: 'es' }`, and mounts `@vitejs/plugin-react` + `@tailwindcss/vite`.
  - `eslint.config.js` configures ESLint 9 flat config with `tseslint.configs.strictTypeChecked` and `projectService: true`, explicitly ignores `dist/**`, `.orchestrator/**`, and `public/wasm/**`, and applies `tseslint.configs.disableTypeChecked` to `*.js`/`*.mjs` tooling files (`eslint.config.js`, `scripts/*.mjs`).
  - `vitest.config.ts` defaults to `environment: 'node'` with `include: ['tests/**/*.test.{ts,tsx}']`.
  - `tests/smoke.test.ts` asserts app entrypoint module exports cleanly and `1 + 1 === 2` smoke check.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`

---

#### `C02` — `docs(tooling): add living specs skills agents rules and layer checks`
- **`/code-orchestrator` Metadata:**
  - `execution_mode`: **Direct Bootstrap (pre-orchestrator)** — installs `orchestrator.config.json`, `AGENTS.md`, all 4 `.agents/skills/turn20-*` skills, living specs, and the full DAG checker + unit tests; verified by all CLI gates + explicit human `confirm_paths` review before `git commit`. Full `/code-orchestrator` `S0`–`S5` starts at `C03`.
  - Policy classification (`policy.mjs`): `work_class`: `proceed` | `review_class`: `standard` | **`confirm_paths`:** `true` (`AGENTS.md`, `.agents/skills/**`, `orchestrator.config.json`)
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: authors all 4 `.agents/skills/turn20-*/SKILL.md`
- **Files Created / Modified:**
  - Create: `docs/HLD.md`, `docs/UI_SPEC.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/EVALS.md`, `docs/assets/turn20_mock_dark.png`, `docs/assets/turn20_mock_light.png`, `README.md`, `AGENTS.md`, `orchestrator.config.json`, `.agents/skills/turn20-cube-core/SKILL.md`, `.agents/skills/turn20-solvers-workers/SKILL.md`, `.agents/skills/turn20-r3f-cube-playback/SKILL.md`, `.agents/skills/turn20-studio-ui-verification/SKILL.md`, `tests/layer-boundaries.test.ts`
  - Modify: `scripts/check-layer-boundaries.mjs` (upgrade from stub to full DAG & forbidden-import checker per §2.2)
- **Bootstrap Test Contract (`tests/layer-boundaries.test.ts`) & Acceptance Criteria:**
  - Tests `scripts/check-layer-boundaries.mjs` against synthetic temp directory fixtures proving it: (1) passes valid DAG imports (`src/playback` → `src/core`, `src/ui` → `src/solvers/index.ts`), (2) rejects `src/core/` importing `three`, `react`, or `src/playback/`, (3) rejects `src/solvers/kociemba/search.ts` importing `Worker` or `window`, (4) rejects `src/solvers/` importing `src/playback/`, (5) rejects `src/scene/` importing `src/ui/` or `src/solvers/`, and (6) rejects `src/ui/**` or root `src/{App,main}.tsx` importing deep `src/solvers/*/*` paths or `three`/`@react-three/*`.
  - All 4 `.agents/skills/turn20-*/SKILL.md` files satisfy `name === folderName`, `description.length <= 220`, and body `<= 150` lines.
  - `orchestrator.config.json` parses cleanly and matches §2.1 verbatim.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C03` — `feat(evals): add progressive eval harness and scorecard recorder`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` *(first full `/code-orchestrator` `S0`–`S5` commit)* | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`, `vite`
  - Project-Local: *(harness layer)*
- **Files Created / Modified:**
  - Create: `evals/types.ts`, `evals/registry.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`, `tests/eval-harness.test.ts`
  - Modify: `scripts/run-evals.mjs` (upgrade from `C01` stub to full Vite SSR runner loading `/evals/registry.ts` via `createServer({ server: { middlewareMode: true }, appType: 'custom' })` + `ssrLoadModule` + `finally { await server.close(); }`)
- **Locked TDD Contract (`S2` — `tests/eval-harness.test.ts`) & Acceptance Criteria:**
  - Verifies `EvalScorecard` JSON schema serialization, progressive status aggregation (`pending` suites yield `IN_PROGRESS` with exit code `0`; any `fail` suite yields `FAIL` with exit code `1`; all `pass` yields `PASS` with exit code `0`), and deterministic Markdown rendering of `EVAL_REPORT.md`.
  - Running `pnpm run eval` executes `node scripts/run-evals.mjs` cleanly under Node 24 via Vite SSR runner and generates valid `docs/eval-results/latest.json` and `docs/eval-results/EVAL_REPORT.md` with all 5 milestone suites cleanly registered as `pending`.
- **Verification Commands & Milestone 0 Exit Gate:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
  - **Milestone 0 Gate:** Harness, specs, 4 skills, DAG checker, and eval scorecard recorder all operational before `C04`.

---

### Milestone 1 — Phase 1: Headless Cube Core (`src/core/`) + Core Eval Gate (`C04`–`C07`)

#### `C04` — `feat(core): define cube types wca constants and singmaster notation`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `wait` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep` (`selection: "substitution"`, `cross_line` vs. `S2`/`S3`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `src/core/types.ts` (defines pure domain types `Face`, `Modifier`, `Move`, `FaceletString`, `CubieState`, `ValidationResult`, `CubieTransform`, plus shared pure solver-result data contracts `SolverMode`, `SolveProgress`, `SolveResult` so Layer 3 `src/playback/` in `C08` has zero forward references to `C12`), `src/core/constants.ts`, `src/core/notation.ts`, `tests/core-notation.test.ts`
- **Locked TDD Contract (`S2` — `tests/core-notation.test.ts`) & Acceptance Criteria:**
  - Parses all 18 valid HTM Singmaster moves (`U, U', U2, D, D', D2, L, L', L2, R, R', R2, F, F', F2, B, B', B2`) and multi-move algorithms with arbitrary whitespace; rejects invalid tokens (`X`, `R3`, `r`, empty junk) with typed error.
  - `invertMove(invertMove(m)) === m` for all 18 moves; `invertMoves([R, U, F2])` returns `[F2, U', R']`.
  - `normalizeMoves` collapses consecutive same-face moves (`[R, R] -> [R2]`, `[R, R'] -> []`, `[R2, R] -> [R']`) and handles opposite-face commutation cleanly.
  - `plainEnglishMoveLabel` maps all 18 moves to UI Spec v2 friendly labels (e.g., `F2 -> "Front 180° (F2)"`, `U' -> "Top Counter-Clockwise (U')"`).
  - Zero React/Three/DOM/Worker imports.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C05` — `feat(core): implement cubie state moves facelet bijection and scrambler`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `wait` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `src/core/cube.ts`, `tests/core-cube.test.ts`
- **Locked TDD Contract (`S2` — `tests/core-cube.test.ts`) & Acceptance Criteria:**
  - Group-theory laws verified: $X^4 = I$ for all 6 faces, $(R U R' U')^6 = I$, $(R U)^{105} = I$, $M \cdot M^{-1} = I$ for all 18 moves.
  - All 18 single moves from solved produce exact, hardcoded-verified 54-char `URFDLB` `FaceletString` outputs (catches any corner/edge orientation twist sign bug!).
  - Exact cubie ↔ facelet bijection: `fromFacelets(toFacelets(state))` equals `state` across solved, all 18 moves, and 100 seeded random states.
  - `generateRandomStateCube(rng)` produces valid random states with zero move history, matching even total permutation parity and orientation invariants.
  - `generateEasyScramble(length, rng)` generates 6–8 non-canceling moves from solved (default 7; no consecutive same-face or canceling turns; produces a non-solved state) for the Scramble Split Button's **Easy (6–8 turns)** preset, covered by dedicated assertions in `tests/core-cube.test.ts`.
  - Classic presets verified: `Checkerboard` (`M2 E2 S2` equivalent in HTM: `R2 L2 U2 D2 F2 B2`), `Superflip` (20 HTM — all 12 edges flipped `eo[i] === 1`, all permutations identity, all corners untwisted), and `Cube-in-a-Cube` (`F L F U' R U F2 L2 U' L' B D' B' L2 U`).
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C06` — `feat(core): add solvability parity validator and 3d cubie projector`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `wait` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `src/core/validator.ts`, `src/core/transforms.ts`, `src/core/index.ts`, `tests/core-validator.test.ts`
- **Locked TDD Contract (`S2` — `tests/core-validator.test.ts`) & Acceptance Criteria:**
  - Triggers and asserts every one of the 8 `ValidationResult.code` values on exact negative fixtures: `INVALID_LENGTH`, `INVALID_CHAR`, `INVALID_CENTERS`, `INVALID_COLOR_COUNTS`, `INVALID_CUBIE`, `CORNER_TWIST_PARITY`, `EDGE_FLIP_PARITY`, `PERMUTATION_PARITY`.
  - Accepts solved cube, all 18 single moves, and 50 random-state cubes with `{ valid: true }`.
  - `projectCubieTransforms(cube)` returns exact 27 cubie records (26 outer + 1 core) with integer `(x, y, z) ∈ {-1, 0, 1}` and exact 90° orthogonal quaternions; rotating each cubie's local sticker normals by its projected quaternion reproduces all 54 characters of `toFacelets(cube)` identically across all 18 moves and 50 random scrambles.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C07` — `test(evals): wire m1 core invariants eval suite and record scorecard`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_a` (eval wiring + scorecard run) | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: skipped · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `evals/m1-core.eval.ts`
  - Modify: `evals/registry.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Deterministic Eval Criteria:**
  - Runs 10,000-step seeded random walk checking `validateFacelets(toFacelets(c)).valid === true` on every step, 1,000 cubie↔facelet round-trips, all 8 invalid parity codes, Singmaster round-trips, and 100 3D projection facelet parity verifications.
  - `docs/eval-results/latest.json` records `m1-core: "pass"` with exact counts and timing.
- **Verification Commands & Milestone 1 Checkpoint (`S6a` / `S6b`):**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
  - **Milestone 1 Audit:** Run `S6a` (`deep`) and blind `S6b` (`deep`, `cross_line` substitution distinct from milestone builders) over `C04..C07` verifying zero leaks in `src/core/**` and crisp, minimal abstractions.

---

### Milestone 2 — Phase 2: Headless Playback Engine (`src/playback/`) + Fluid 3D R3F Scene (`src/scene/`) + Drift Eval Gate (`C08`–`C11`)

#### `C08` — `feat(playback): implement headless timeline fsm speed mapper and queue`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` (`critical`) · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution vs. `S2`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-r3f-cube-playback`, `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `src/playback/types.ts` (imports `FaceletString`, `Move`, `SolverMode`, `SolveResult` directly from `src/core` — zero forward imports from `src/solvers/`), `src/playback/speed.ts`, `src/playback/controller.ts`, `src/playback/index.ts`, `tests/playback.test.ts`
- **Locked TDD Contract (`S2` — `tests/playback.test.ts`) & Acceptance Criteria:**
  - Speed mapping exact values: `0.25x = 1200ms`, `1x = 300ms`, `2x = 150ms`, `5x = 60ms`, `10x = 30ms`, `Infinity (Instant) = 0ms`; double turns (`R2`, `U2`) multiply quarter-turn duration by `1.35`; `isLinearEasing(speed)` returns `true` strictly for `speed > 5`; `reducedMotion = true` snaps duration to `0ms`.
  - Serialized animation queue: enqueuing 10 rapid manual moves executes strictly one `activeAnimation` at a time (never overlapping slices); completing each move commits to logical `CubeState` via `src/core/`.
  - Live mid-turn speed adjustment updates remaining turn duration proportionally without aborting or snapping `activeAnimation`.
  - `scrubTo(k)` cancels any active tween, sets `cursorIndex = k`, and deterministically recomputes `applyMoves(fromFacelets(scrambleSnapshot), solution.slice(0, k))`.
  - `stepForward()` / `stepBackward()` advance/invert single moves; `comparisonCache` stores both `fast` and `optimal` `SolveResult` for the active `scrambleSnapshot`, switching cleanly between them and clearing stale entries whenever a new scramble/manual edit occurs.
  - Zero React/Three/DOM/Worker imports (verified by `check:layers`).
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C09` — `feat(scene): build 27-cubie geometry studio environment and materials`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `r3f-threejs`, `react-best-practices`, `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-r3f-cube-playback`
- **Files Created / Modified:**
  - Create: `src/scene/materials.ts`, `src/scene/StudioEnvironment.tsx`, `src/scene/CubieMesh.tsx`, `tests/scene-materials.test.ts`
- **Locked TDD Contract (`S2` — `tests/scene-materials.test.ts`) & Acceptance Criteria:**
  - Runs strictly in Node (never mounts WebGL `<Canvas>` in `jsdom`): verifies exact studio-calibrated WCA hex palette (`U: #F6F7F9`, `D: #FFD500`, `R: #C41E3A`, `L: #FF5800`, `F: #009E60`, `B: #0051BA`, `Body: #181A1F`), satin polymer roughness/metalness values, and exact outward-facing sticker descriptors for all 27 cubie coordinates (8 corners = 3 stickers, 12 edges = 2 stickers, 6 centers = 1 sticker, 1 core = 0 stickers, total = 54 stickers).
  - `CubieMesh.tsx` uses shared geometries/materials with `dispose={null}` and explicit resource lifecycle cleanup safe under React 19 `StrictMode` double-mount.
  - `StudioEnvironment.tsx` uses `shadows="percentage"` (Three.js r188 compliant), adapts radial cyclorama backdrop & lighting smoothly to `theme: 'dark' | 'light'` (cool-mineral `#F3F6FB→#D7DFEC` light backdrop so white stickers pop; `#111318` + `#232939` dark bloom).
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C10` — `feat(scene): add pivot-group animator snap-to-grid and cube viewport`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `r3f-threejs`, `react-best-practices`, `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-r3f-cube-playback`
- **Files Created / Modified:**
  - Create: `src/scene/pivotMath.ts`, `src/scene/PivotAnimator.tsx`, `src/scene/CubeViewport.tsx`, `src/scene/index.ts`, `tests/scene-pivot.test.ts`
- **Locked TDD Contract (`S2` — `tests/scene-pivot.test.ts`) & Acceptance Criteria:**
  - `selectSliceCubies(face, positions)` selects strictly 9 cubies for each of `U/D/L/R/F/B` matching WCA right-handed coordinates (`+Y/-Y/+X/-X/+Z/-Z`).
  - `finalizeCubieSnap` snaps arbitrary noisy floats `(0.99998, -0.00003, -1.00002)` to exact integers `(1, 0, -1)` and snaps perturbed quaternions to the exact nearest 90° orthogonal rotation.
  - Chaining 500 simulated pivot rotations + `finalizeCubieSnap` matches `src/core` `projectCubieTransforms()` bit-for-bit with `0` positional drift and `< 1e-12` quaternion error.
  - `PivotAnimator.tsx` uses `pivot.attach(cubie)` (never `pivot.add`), module-level pre-allocated scratch `Vector3`/`Quaternion` (zero per-frame heap allocations, zero React `setState` inside `useFrame`, uses `delta` not `getElapsedTime()`), and instantly rehydrates all 27 cubie transforms from Core on scrub/`Instant`/`prefers-reduced-motion`.
  - `CubeViewport.tsx` exposes camera reset ref, `OrbitControls` damping, `<canvas role="img" aria-label=...>`, and WebGL `webglcontextlost` / `webglcontextrestored` handling.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C11` — `test(evals): wire m2 playback drift eval suite and record scorecard`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_a` | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: skipped · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-r3f-cube-playback`
- **Files Created / Modified:**
  - Create: `evals/m2-playback-drift.eval.ts`
  - Modify: `evals/registry.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Deterministic Eval Criteria:**
  - Executes 500 consecutive random pivot rotations + 100 random-index deterministic scrubs through `PlaybackController` + `pivotMath`, proving `max_position_drift === 0`, `max_quaternion_dot_error < 1e-12`, and 100% sticker parity with `src/core`.
  - Updates `docs/eval-results/latest.json` (`m1-core: pass`, `m2-playback-drift: pass`).
- **Verification Commands & Milestone 2 Checkpoint (`S6a` / `S6b`):**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
  - **Milestone 2 Audit:** Run `S6a` (`deep`) and blind `S6b` (`deep`, `cross_line` substitution distinct from milestone builders) across `C08..C11` verifying R3F ref discipline, zero per-frame allocations, and strict headless separation in `src/playback/`.

---

### Milestone 3 — Phase 3: Custom Kociemba Fast Solver + Browser WASM (`cubeopt-wasm`) Optimal Solver + Solver Eval Gates (`C12`–`C17`)

#### `C12` — `feat(solvers): define solver adapter contract and kociemba coordinates`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `wait` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-solvers-workers`, `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `src/solvers/types.ts` (re-exports `SolverMode`, `SolveProgress`, `SolveResult` from `src/core` alongside `SolverAdapter`, `SolverCapabilities`, and worker message protocol discriminated unions), `src/solvers/kociemba/coords.ts`, `tests/kociemba-coords.test.ts`
- **Locked TDD Contract (`S2` — `tests/kociemba-coords.test.ts`) & Acceptance Criteria:**
  - `SolverAdapter.solve(facelets: FaceletString, options)` accepts **strictly** a 54-char `FaceletString` (anti-cheat contract).
  - Exact coordinate round-trip bijections:
    - Phase 1: `twist` (`0..2186`, $3^7$), `flip` (`0..2047`, $2^{11}$), `slice` (`0..494`, $\binom{12}{4}$)
    - Phase 2: `cp` (`0..40319`, $8!$), `udep` (`0..40319`, $8!$), `sp` (`0..23`, $4!$)
  - Solved cube maps to `0` across all 6 coordinates.
  - Applying any of the 10 $G_1$ subgroup moves $\{U, U', U^2, D, D', D^2, R^2, L^2, F^2, B^2\}$ to any $G_1$ state preserves `twist === 0 && flip === 0 && slice === 0`.
  - Pure TS only: zero DOM/Worker/React/Three imports (`check:layers` enforced).
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C13` — `feat(kociemba): build flat typedarray move and bfs pruning tables`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `wait` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-solvers-workers`
- **Files Created / Modified:**
  - Create: `src/solvers/kociemba/tables.ts`, `tests/kociemba-tables.test.ts`
- **Locked TDD Contract (`S2` — `tests/kociemba-tables.test.ts`) & Acceptance Criteria:**
  - Builds flat TypedArrays (~5–6 MB total): `twistMove` (`2187×18`), `flipMove` (`2048×18`), `sliceMove` (`495×18`), `sliceTwistPrune` (`495×2187`), `sliceFlipPrune` (`495×2048`), `cpMove` (`40320×10`), `udepMove` (`40320×10`), `spMove` (`24×10`), `sliceCpPrune` (`24×40320`), `sliceUdepPrune` (`24×40320`).
  - Table build completes in `< 1000ms` (target ~150–300ms) with zero unvisited (`0xFF`) entries in all 4 pruning tables.
  - Move tables agree 100% with direct `applyMove()` on sampled coordinate transitions.
  - Admissibility proven: for states at known BFS depth $d \in [0..5]$, `max(sliceTwistPrune, sliceFlipPrune) <= d` and (in $G_1$) `max(sliceCpPrune, sliceUdepPrune) <= d`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C14` — `feat(kociemba): implement two-phase ida-star search and worker adapter`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `wait` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vite`, `vitest-4`
  - Project-Local: `turn20-solvers-workers`, `turn20-cube-core`
- **Files Created / Modified:**
  - Create: `src/solvers/kociemba/search.ts`, `src/solvers/kociemba/kociemba.worker.ts`, `src/solvers/kociemba/adapter.ts`, `tests/kociemba-search.test.ts`
- **Locked TDD Contract (`S2` — `tests/kociemba-search.test.ts`) & Acceptance Criteria:**
  - Validates input via `validateFacelets()` and rejects invalid facelets cleanly with typed error.
  - Solved cube returns `moves: []`, `moveCount: 0`, `isProvablyOptimal: false` immediately.
  - Direct Phase 1→2 transition applies the $\le 12$ Phase 1 moves directly to `cp`/`ep` byte arrays (no fragile merge tables) before entering Phase 2 IDA\* with redundant-axis pruning.
  - **Anti-Cheat Property Test:** Solves **50 freshly generated random-state 54-facelet cubes (zero move history)** verifying `isSolved(applyMoves(fromFacelets(facelets), res.moves)) === true`, `res.moveCount <= 22`, and median solve time `< 80ms`.
  - Two distinct scramble algorithms producing the same 54-char `FaceletString` produce valid solutions from `FaceletString` alone.
  - Cooperative `AbortSignal` / cancel callback aborts search cleanly with `AbortError`.
  - `KociembaSolverAdapter` lifecycle verified via mock worker factory in `tests/kociemba-search.test.ts`: `init()`, `solve()` streaming `SolveProgress` (`phase1`/`phase2`/`currentDepth`/`nodesExplored`/`elapsedMs`), `AbortSignal` cancellation, and `dispose()`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C15` — `build(optimal): vendor pinned cubeopt-wasm assets and sha256 manifest`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` (`critical`) · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `true` (`public/wasm/cubeopt/SHA256SUMS.json`)
- **Skills Applied:**
  - Global: `vite`, `vitest-4`
  - Project-Local: `turn20-solvers-workers`
- **Files Created / Modified:**
  - Create: `scripts/fetch-cubeopt-wasm.mjs`, `public/wasm/cubeopt/cube48opt1.mjs`, `public/wasm/cubeopt/cube48opt1.wasm`, `public/wasm/cubeopt/cube48opt3.mjs`, `public/wasm/cubeopt/cube48opt3.wasm`, `public/wasm/cubeopt/LICENSE`, `public/wasm/cubeopt/SHA256SUMS.json`, `tests/cubeopt-assets.test.ts`
- **Locked TDD Contract (`S2` — `tests/cubeopt-assets.test.ts`) & Acceptance Criteria:**
  - Verifies offline (zero network calls) that all 5 vendored files (`cube48opt1.{mjs,wasm}`, `cube48opt3.{mjs,wasm}`, `LICENSE`) exist under `public/wasm/cubeopt/`, match the pinned upstream commit `cs0x7f/cubeopt-wasm@1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41`, pass exact SHA-256 verification against `SHA256SUMS.json`, and total disk footprint stays `< 700 KB`.
  - `node scripts/fetch-cubeopt-wasm.mjs --verify-only` exits `0`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && node scripts/fetch-cubeopt-wasm.mjs --verify-only`

---

#### `C16` — `feat(optimal): implement wasm optimal worker idb cache and hard cancel`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed` | `review_class`: `critical`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `deep` (`critical`) · `S3`: `balanced` · `S4b`: `deep` (`cross_line` substitution)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vite`, `vitest-4`
  - Project-Local: `turn20-solvers-workers`
- **Files Created / Modified:**
  - Create: `src/solvers/optimal/protocol.ts`, `src/solvers/optimal/tableCache.ts`, `src/solvers/optimal/optimal.worker.ts` (loads `/wasm/cubeopt/<tier>.mjs` via dynamic `import(/* @vite-ignore */ moduleUrl)` so Rollup/Vite production builds succeed cleanly), `src/solvers/optimal/adapter.ts`, `src/solvers/index.ts` (implements unified `SolverOrchestrator` coordinating `KociembaSolverAdapter` + lazy `OptimalSolverAdapter`, single-flight active-solve cancellation, `checkOptimalCapabilities()`, and `dispose()`), `tests/solvers-optimal.test.ts`
- **Locked TDD Contract (`S2` — `tests/solvers-optimal.test.ts`) & Acceptance Criteria:**
  - `checkOptimalCapabilities()` returns `{ supported: false, reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED' }` whenever `crossOriginIsolated !== true` or `SharedArrayBuffer` is unavailable, leaving Fast Kociemba 100% functional.
  - `selectDefaultWasmTier()` chooses `cube48opt3` on ≥ 8 GB desktop, and `cube48opt1` on ≤ 4 GB or explicit `opt1` override.
  - `parseCube48OptOutputLine()` extracts live IDA\* depth, nodes explored, elapsed time, and verified Singmaster optimal solution lines from Emscripten `print` output.
  - **Zero-Cheat `FaceletString` Bridge:** Verified that `optimal.worker.ts` accepts strictly a 54-char `FaceletString`, derives a generating scramble exclusively via in-worker pure-TS Kociemba + `invertMoves()`, calls `cur_solver.solve_scramble(...)`, and verifies `isSolved(applyMoves(fromFacelets(facelets), optMoves)) === true`.
  - **Hard Cancel Guarantee:** Injecting a mock worker factory in Vitest proves `AbortSignal.abort()` calls `worker.terminate()` and settles with `AbortError` in **`< 100ms`** (actually `< 10ms`), cleanly respawning a fresh worker on the next solve request.
  - `tableCache.ts` persists and restores chunked 64 MB `Uint8Array` slices in IndexedDB keyed by `table_name` + exact byte length, gracefully falling back to fresh generation if IndexedDB is blocked or quota-exceeded.
  - `SolverOrchestrator` unit tests verify mode routing (`fast` vs. `optimal`), lazy Optimal worker initialization (never spawned until Optimal mode is requested), single-flight enforcement (starting a new solve cancels any prior active solve), and `dispose()` teardown of both adapters.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C17` — `test(evals): wire m3 solver eval suites and record scorecard`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_a` | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: skipped · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-solvers-workers`
- **Files Created / Modified:**
  - Create: `evals/m3-solvers.eval.ts`
  - Modify: `evals/registry.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Deterministic Eval Criteria:**
  - **`m3-fast-kociemba`:** Benchmarks 100 freshly generated random-state history-stripped 54-facelet cubes; records table init ms, solve p50/p95/max ms (gate: p50 ≤ 80ms, p95 ≤ 200ms), move count min/avg/max HTM (gate: max ≤ 22 HTM), and 100/100 Core verification.
  - **`m3-optimal-wasm`:** Deterministically verifies all Node-runnable gates in M3 without deadlocking on browser-only Emscripten pthreads: 5/5 SHA-256 WASM asset integrity, COOP/COEP fallback detection, `< 100ms` hard-cancel latency benchmark via `worker.terminate()`, Zero-Cheat `FaceletString` bridge round-trip, and Emscripten output line parser. Probes `cube48opt1.mjs` in Node if supported; when browser pthreads are required, records `live_wasm_optimality: "verified_in_m5_browser"` (passing M3's Node gate cleanly) and automatically reads `evals/m5-e2e-results.json` once `C24` lands to upgrade `live_wasm_optimality: "passed"` and `benchmark_scrambles_optimal_in_m5: true` (`R U R' U'` = 4 HTM, `Checkerboard` = 6 HTM, Easy 6-move scramble ≤ 6 HTM).
  - Updates `docs/eval-results/latest.json` + `docs/eval-results/EVAL_REPORT.md`.
- **Verification Commands & Milestone 3 Checkpoint (`S6a` / `S6b`):**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
  - **Milestone 3 Audit:** Run `S6a` (`deep`) and blind `S6b` (`deep`, `cross_line` substitution distinct from milestone builders) over `C12..C17` auditing algorithmic soundness, anti-cheat contract, and worker cancellation safety.

---

### Milestone 4 — Phase 4: Material 3 Expressive Studio UI (`src/ui/`) (`C18`–`C23`)

> **UI Completeness Guarantee:** Every visual token, layout region, and **all 6 approved UX upgrades** from [UI_SPEC.md](UI_SPEC.md) v2 are implemented across `C18`–`C23`.

#### `C18` — `feat(ui): add m3 expressive tokens theme hook and keyboard shortcuts`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` (or `fast` under `--tier economy`) · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `tailwind-v4`, `react-best-practices`, `web-design-guidelines`, `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Modify: `src/index.css`, `index.html`
  - Create: `src/ui/useStudioState.ts`, `src/ui/keyboard.ts`, `tests/ui-keyboard.test.ts`
- **Locked TDD Contract (`S2` — `tests/ui-keyboard.test.ts`) & Acceptance Criteria:**
  - `src/index.css` contains all 35/35 Tailwind v4 `@theme` Light & `[data-theme="dark"]` M3 Expressive tokens from UI Spec v2 §2.4, shape radii (`28px` dock/toolbar, `20px` cards, `16px` squircle, `8px` split inner), spatial spring easing, `.move-strip` zero-scrollbar CSS, `--header-safe-top` (`84px` desktop / `128px` mobile), `48px` `::after` hit-target utility, and `@media (prefers-reduced-motion: reduce)`.
  - `index.html` loads `Plus Jakarta Sans` & `JetBrains Mono`, syncs `<meta name="theme-color">`, and avoids layout flash.
  - `keyboard.ts` maps Plain-English default `WASD + QE` (`W=U, S=D, A=L, D=R, E=F, Q=B`, `Shift` reverse) vs. Dev Mode Singmaster (`U/D/L/R/F/B`, `Shift` prime), `Space` (Play/Pause), `ArrowLeft`/`ArrowRight` (Step), `Escape` (dismiss modal/tour/menu or cancel search).
  - Focus/modal guard strictly ignores keystrokes when `INPUT`/`TEXTAREA`/`SELECT`/`[contenteditable]` is focused, `Ctrl`/`Meta`/`Alt` is held, or the Custom Notation dialog / 3-Step Tour is open.
  - `useStudioState.ts` persists `turn20_dev_mode` (default `false`) and `turn20_tour_done` in `localStorage`, syncs `data-theme`, exposes `PlaybackController` state via `useSyncExternalStore`, manages `SolverOrchestrator` calls, soft-timeout warning (> 8s Optimal), and COOP/COEP capability banner.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C19` — `feat(ui): build studio header and non-overlapping status banner zone`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` (or `fast` under `--tier economy`) · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `frontend-design`, `tailwind-v4`, `web-design-guidelines`, `react-best-practices`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Create: `src/ui/StudioHeader.tsx`, `src/ui/StatusBanner.tsx`, `tests/ui-header-banner.test.tsx`
- **Locked TDD Contract (`S2` — `tests/ui-header-banner.test.tsx`, `jsdom`) & Acceptance Criteria:**
  - `StudioHeader.tsx`: Skip link to `#cube-stage`, `Turn20` wordmark (`translate="no"`), live Solved/Scrambled status chip, Reset Camera button, Dark/Light theme toggle, compact `role="switch"` + `aria-checked` **Dev Mode** toggle, `?` Help/Replay Tour button, and floating `Tools` pill when Control Studio is collapsed. Every button satisfies `min-h-12` (`48px`).
  - `StatusBanner.tsx` (**UX Upgrade 6 — Non-Overlapping Banner Safe Zone**): Anchored strictly below `--header-safe-top` (`top: calc(max(16px, env(safe-area-inset-top)) + var(--header-safe-top))`), `aria-live="polite"`. Renders distinct M3 semantic pills for: (1) Solution ready success toast with **`Play Solve` CTA** (UI Spec v2 §4 State 5), (2) Solved celebration + `Replay` CTA, (3) Validation error (plain-English guidance by default; appends exact `ValidationResult.code` in Dev Mode) + `Reset Cube` CTA, (4) Classic Pattern loaded toast, (5) COOP/COEP degraded warning banner (explaining Optimal WASM requires cross-origin isolation while Fast mode remains active), and (6) Search Cancelled notice. All 6 banner states are covered in `tests/ui-header-banner.test.tsx`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C20` — `feat(ui): build promoted stage action bar and scramble split button`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` (or `fast` under `--tier economy`) · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `frontend-design`, `tailwind-v4`, `web-design-guidelines`, `react-best-practices`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Create: `src/ui/ScrambleSplitButton.tsx`, `src/ui/CustomNotationDialog.tsx`, `src/ui/StageActionBar.tsx`, `tests/ui-stage-actions.test.tsx`
- **Locked TDD Contract (`S2` — `tests/ui-stage-actions.test.tsx`, `jsdom`) & Acceptance Criteria:**
  - `ScrambleSplitButton.tsx` (**UX Upgrade 2**): Authentic M3 Expressive Split Button (`Scramble` + `▾`, `9999px 8px 8px 9999px` / `8px 9999px 9999px 8px`, `2px` gap, `48px` height) with `aria-haspopup="menu"` popover offering: Random (~20 turns), Easy (6–8 turns), Classic Patterns (*Checkerboard*, *Superflip*, *Cube-in-a-Cube*), and Custom Notation dialog.
  - `CustomNotationDialog.tsx`: `role="dialog"` + `aria-modal="true"`, validates Singmaster notation (and 54-char `URFDLB` FaceletString in Dev Mode) via `src/core`, displays inline `role="alert"` on syntax/parity errors while preserving last valid cube state, dismisses on `Escape`/Cancel.
  - `StageActionBar.tsx` (**UX Upgrade 4a**): Docked bottom-center above the 3D canvas:
    - Solved (no solution): `Scramble ▾` elevates to primary filled CTA; Solver toggle & Solve button hide.
    - Scrambled (no solution): Secondary `Scramble ▾` + `Quick | Shortest` (`Fast · Kociemba | Optimal · WASM ≤20` in Dev Mode) + primary `Solve Cube` CTA.
    - Solving: Floating live `StageTelemetryPill` renders above the action pill (Plain Mode: *"Finding shortest solution… 3.2 s"* + wavy bar; Dev Mode: Phase 1/2 / H48 IDA\*, `Depth`, `Nodes`, `Elapsed`, `IndexedDB Cached` badge + soft-timeout warning); `Solve Cube` morphs into `Cancel Search` (`error-container`).
    - Solution Loaded: Compact pill docks cleanly above `SimulationToolbar`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C21` — `feat(ui): build playback toolbar and zero-scrollbar move scroller`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` (or `fast` under `--tier economy`) · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `frontend-design`, `tailwind-v4`, `web-design-guidelines`, `react-best-practices`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`, `turn20-r3f-cube-playback`
- **Files Created / Modified:**
  - Create: `src/ui/MovePillStrip.tsx`, `src/ui/SpeedController.tsx`, `src/ui/SimulationToolbar.tsx`, `tests/ui-playback-bar.test.tsx`
- **Locked TDD Contract (`S2` — `tests/ui-playback-bar.test.tsx`, `jsdom`) & Acceptance Criteria:**
  - `MovePillStrip.tsx` (**UX Upgrade 1 — Zero-Scrollbar Edge-Fade Move Scroller**):
    - Semantic `<ol id="move-strip"><li><button>` with `overflow-x: auto; overflow-y: hidden; scrollbar-width: none`, `padding-block: 8px`, and centered `48px × 48px` `::after` hit-target expanders.
    - Dynamic `32px` CSS `mask-image` left/right fades (`data-fade-left` / `data-fade-right`), flanking `48px` `‹` / `›` chevron nudge buttons (`±220px` smooth scroll, auto-disabled at edges), mouse-wheel vertical→horizontal scroll, and pointer click-drag scrolling (`6px` drag threshold so drags never trigger accidental scrubs).
    - Friendly plain-English `title` & `aria-label` tooltips (`"Front 180° (F2)"`), `aria-current="step"` active pill (`9999px` full pill), auto-centers active step, and pinned `N / M` counter strictly outside `.move-strip-viewport`.
  - `SpeedController.tsx`: Continuous speed slider (`.sr-only` label, `--color-track-well` + `1.5px --color-outline`) + preset chips (`0.25x`, `1x`, `2x`, `5x`, `10x`, `Instant`) updating pace smoothly mid-solve.
  - `SimulationToolbar.tsx`: Floating `28px`-radius Playback Bar with Reset to Scramble, Step Back, morphing `9999px` circle ↔ `16px` squircle Play/Pause button, Step Forward, `SpeedController`, and `MovePillStrip`; gracefully locks while solving.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C22` — `feat(ui): build collapsible control studio pad comparison and dev card`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` (or `fast` under `--tier economy`) · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `frontend-design`, `tailwind-v4`, `web-design-guidelines`, `react-best-practices`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Create: `src/ui/ManualTurningPad.tsx`, `src/ui/ComparisonCard.tsx`, `src/ui/DevDiagnosticsCard.tsx`, `src/ui/ControlDock.tsx`, `tests/ui-control-dock.test.tsx`
- **Locked TDD Contract (`S2` — `tests/ui-control-dock.test.tsx`, `jsdom`) & Acceptance Criteria:**
  - `ManualTurningPad.tsx` (**UX Upgrade 3**): Plain-English mode renders `Top/Bottom/Left/Right/Front/Back` + WCA color dots + `WASD+QE` keycaps + single `↺ Reverse` toggle (no `2` toggle); Dev Mode switches to `U/D/L/R/F/B` + `'` + `2` modifier toggles + Singmaster shortcuts.
  - `ComparisonCard.tsx`: Side-by-side same-scramble metrics for `fast` & `optimal` cached solves: Plain Mode (`Quick: 19 turns · instant` / `Shortest: 17 turns · 5.8 s` + `Watch`/`Watching`), Dev Mode (`Fast: 19 moves · 24 ms` / `Optimal: 17 moves · 5.8 s` + `Load Path`/`Loaded`) with one-click replay switching.
  - `DevDiagnosticsCard.tsx`: Rendered ONLY when `devMode === true`; shows live 54-char `URFDLB` `FaceletString` (`translate="no"`, monospace well) + Copy button, Optimal WASM tier selector (`opt1` 30 MB / `opt3` 243 MB) + `IndexedDB Cached` badge, and quick Demo/Parity Error state testers.
  - `ControlDock.tsx` (**UX Upgrade 4b**): Collapsible right Control Studio (`344px` floating `28px`-radius dock on Desktop ≥ `1280px` with collapse chevron `›` expanding 3D stage to 100%; slide-over sheet on Tablet `768–1279px`; bottom sheet drawer `max-height: 76dvh` + `overscroll-behavior: contain` + `env(safe-area-inset-*)` on Mobile `< 768px`), explicitly housing the **`Reset to Solved`** action button (`min-h-12`, covered in `tests/ui-control-dock.test.tsx`) alongside `ManualTurningPad`, `ComparisonCard`, and `DevDiagnosticsCard`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

---

#### `C23` — `feat(ui): add 3-step coachmark tour and wire complete studio app`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_b_tdd` | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: `balanced` (or `fast` under `--tier economy`) · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `frontend-design`, `tailwind-v4`, `web-design-guidelines`, `react-best-practices`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Create: `src/ui/OnboardingTour.tsx`, `src/ui/index.ts`, `tests/app-integration.test.tsx`
  - Modify: `src/App.tsx`
- **Locked TDD Contract (`S2` — `tests/app-integration.test.tsx`, `jsdom` with `<CubeViewport>` stub) & Acceptance Criteria:**
  - `OnboardingTour.tsx` (**UX Upgrade 5**): 3-Step M3 Expressive Coachmark Tour (*Step 1: Orbit & Turn*, *Step 2: Scramble & Solve*, *Step 3: Animate & Scrub*), auto-shown on first visit (`localStorage('turn20_tour_done')`), replayable via `?`, dismissible via `Skip`/`×`/`Escape`, suppresses cube keyboard shortcuts while open, respects `prefers-reduced-motion`.
  - `src/App.tsx`: Full studio composition wiring `useStudioState`, `CubeViewport`, `StudioHeader`, `StatusBanner`, `StageActionBar`, `SimulationToolbar`, `ControlDock`, `OnboardingTour`, and a React ErrorBoundary for graceful fallback.
  - Integration test verifies full interactive flow (tour dismiss → Scramble → Fast Solve → Play/Pause/Scrub → Dev Mode toggle → Collapse/Expand dock) with zero React warnings.
- **Verification Commands & Milestone 4 Checkpoint (`S6a` / `S6b`):**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`
  - **Milestone 4 Audit:** Run `S6a` (`deep`) and blind `S6b` resolved dynamically via `resolve-model.mjs --platform antigravity --stage S6b --checkpoint M4` (`deep` tier in a fresh blind context separate from `S6a`, automatically applying `cross_line` substitution if the primary `deep` line was recorded as a `repair-r2` builder in M4) across `C18..C23` including `web-design-guidelines` ARIA/contrast/keyboard audit.

---

### Milestone 5 — Phase 5: WSL + Antigravity Browser E2E Verification, Full Recorded Eval Scorecard, Polish & Final Push (`C24`–`C25`)

#### `C24` — `test(evals): add browser e2e verification suite and full scorecard`
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_a` (parent-orchestrated Browser E2E capture + `/code-orchestrator` `S0`–`S5` eval wiring) | `work_class`: `proceed` | `review_class`: `standard`
  - **Antigravity Tiers:** **Parent Coordinator** runs `pnpm dev` (`IsDaemon: true`) + Antigravity `browser` subagent (`Model: "flash"`) → verifies against `BROWSER_HOST_FACTS` → stages evidence in `.orchestrator/e2e-staging/` before `S0` (`S3` NEVER spawns subagents per `SKILL.md` §1) · `S1`: `deep` · `S2`: skipped · `S3`: `balanced` · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `web-design-guidelines`, `frontend-design`, `typescript-strict`, `vitest-4`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Create: `evals/m5-browser-e2e.eval.ts`, `evals/m5-e2e-results.json`, `docs/eval-results/screenshots/{desktop-dark-plain.png,desktop-light-dev.png,mobile-dark-drawer.png,comparison-playback.png}`
  - Modify: `evals/registry.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Two-Stage Execution Protocol (Parent E2E Capture → `S3` Eval Wiring):**
  - **Stage A — Parent Coordinator Live E2E (`browser` subagent, `Model: "flash"`, before `S0`):**
    1. Parent starts `pnpm dev` in WSL (`IsDaemon: true`, port `5173`) serving COOP/COEP headers.
    2. Parent invokes Antigravity's `browser` subagent (`Model: "flash"`) to execute & verify in live Chromium:
       - `globalThis.crossOriginIsolated === true` and `typeof SharedArrayBuffer === 'function'`.
       - **3-Step Walkthrough Tour:** Step 1→2→3 navigation, `Skip`/`Escape` dismissal, `?` replay, keyboard shortcut suppression while open.
       - **Desktop (`1440×900`) Dark & Light + Plain-English & Dev Modes:** Non-blank WebGL `<canvas>` rendering crisp white stickers (Light) and sculpted dark cubies (Dark); capture proof screenshots.
       - **End-to-End Dual-Solver, Optimal Optimality & Timeline Flow:** `Scramble ▾` Split Button (*Superflip* / *Easy 6–8 turns* / *Random ~20 turns*) → non-overlapping banner below header → **Quick (Fast Kociemba)** solve `< 100ms` → **Shortest (Optimal WASM)** certifying live Chromium optimal solutions on benchmark scrambles (`R U R' U'` = 4 HTM, `Checkerboard` = 6 HTM, Easy 6-move scramble ≤ 6 HTM — closing M3's `benchmark_scrambles_optimal_in_m5: true`) → live **Cancel Search** (`< 100ms` abort) on a hard random scramble → Play solve + mid-solve **Speed Slider** (`0.25x`→`5x`→`Instant`) + move pill & `‹`/`›` scrub with zero native/vertical scrollbars on `#move-strip`.
       - **Mobile (`390×844`) Viewport & A11y Audit:** Collapsible bottom drawer (`76dvh`), `>= 48px` touch targets, non-overlapping header vs. status banner geometry, WCAG AA contrast, and `WASD+QE` / Singmaster input-focus guard inside Custom Notation modal.
       - **Zero-Error Gate:** `console.error === 0`, `pageerror === 0`, `webglcontextlost === 0`.
    3. Parent verifies all claims and screenshot paths against `BROWSER_HOST_FACTS`, writes staged evidence JSON & verified screenshots into `.orchestrator/e2e-staging/` (ignored by `gates.mjs` so `S0` preflight stays clean), and stops the dev daemon if desired.
  - **Stage B — `/code-orchestrator` `S0`–`S5` (`S3` = `balanced`, zero subagents):**
    - `S3` authors `evals/m5-browser-e2e.eval.ts`, wires `evals/registry.ts`, copies verified results/screenshots from `.orchestrator/e2e-staging/` into `evals/m5-e2e-results.json` and `docs/eval-results/screenshots/*.png`, and runs `pnpm run eval` — certifying **5/5 suites `PASS`** (including upgrading `m3-optimal-wasm` `live_wasm_optimality: "passed"`) in `docs/eval-results/latest.json` and `docs/eval-results/EVAL_REPORT.md`.
- **Verification Commands:**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`

---

#### `C25` — `docs(docs): finalize readme release notes and benchmark summary`
- **Status:** **COMPLETE / FINALIZED** — See [docs/eval-results/EVAL_REPORT.md](eval-results/EVAL_REPORT.md) and [docs/eval-results/latest.json](eval-results/latest.json) (**5/5 Eval Suites `PASS`**, **385/385** Vitest tests across 23 files).
- **`/code-orchestrator` Metadata:**
  - `mode`: `mode_a` (or `--light` if `<= 50` lines) | `work_class`: `proceed_economy` | `review_class`: `standard`
  - **Antigravity Tiers:** `S1`: `deep` · `S2`: skipped · `S3`: `balanced` (or `fast` under `--tier economy`) · `S4b`: `deep` (`cross_line`)
  - **`confirm_paths`:** `false`
- **Skills Applied:**
  - Global: `frontend-design`
  - Project-Local: `turn20-studio-ui-verification`
- **Files Created / Modified:**
  - Modify: `README.md`, `docs/IMPLEMENTATION_PLAN.md` (stamp final completion status & link `docs/eval-results/EVAL_REPORT.md`)
- **Acceptance Criteria:**
  - `README.md` documents WSL 2 + `pnpm` quickstart, architecture DAG, Fast vs. Optimal WASM details (including COOP/COEP hosting requirements), keyboard shortcuts (`WASD+QE` & Singmaster), and links directly to the committed `docs/eval-results/EVAL_REPORT.md` scorecard and E2E screenshots.
  - Clean `git status`, all 5/5 eval suites green.
- **Verification Commands & Final Release Checkpoint (`S6a` / `S6b`):**
  - `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
  - **Final Milestone 5 Audit:** Run `S6a` (`deep`) and blind `S6b` resolved dynamically via `resolve-model.mjs --platform antigravity --stage S6b --checkpoint M5` (`deep` tier in a fresh blind context separate from `S6a`, automatically applying `cross_line` substitution if the primary `deep` line was recorded as a `repair-r2` builder in M5) before final `git push` (with explicit user confirmation).

---

## 4. Concrete `cubeopt-wasm` Asset Acquisition, Vendoring & Runtime Architecture

Turn20 uses **[`cs0x7f/cubeopt-wasm`](https://github.com/cs0x7f/cubeopt-wasm)** (MIT License, Copyright Chen Shuang) for 100% client-side provably optimal HTM solving — **requiring zero local Emscripten or C++ toolchain** at any point in development or CI.

### 4.1 Deterministic Asset Acquisition & Pinned SHA-256 Vendoring (`C15`)

- **Pinned Upstream Commit:** `cs0x7f/cubeopt-wasm@1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41` (2026-02-25, MIT License).
- **Exact Vendored Footprint (`~631 KB` total on disk — small enough to commit directly in git under `public/wasm/cubeopt/`):**

| Vendored File | Disk Size | Runtime Pruning Table RAM | Typical Desktop Optimal Solve Speed | Primary Use Case |
| :--- | ---: | ---: | :---: | :--- |
| `public/wasm/cubeopt/cube48opt1.{mjs,wasm}` | `310 KB` | **30.4 MB** | ~2–5 s init · instant on ≤ 14 HTM / ~80 s on hard 18–20 HTM | Low-RAM devices (`<= 4 GB`), fast CI/E2E verification |
| `public/wasm/cubeopt/cube48opt3.{mjs,wasm}` | `321 KB` | **243 MB** | ~30–50 s one-time init (cached in IDB) · **~9.6 s/random cube** | **Desktop Default (`>= 8 GB` RAM)** |
| `public/wasm/cubeopt/LICENSE` | `1 KB` | — | — | MIT attribution |
| `public/wasm/cubeopt/SHA256SUMS.json` | `< 1 KB` | — | — | Offline cryptographic integrity manifest |

- **Acquisition & Verification Script (`scripts/fetch-cubeopt-wasm.mjs`):**
  - Zero-dependency Node 24 ESM script with two explicit modes:
    1. `node scripts/fetch-cubeopt-wasm.mjs` — Downloads the exact 5 files (`cube48opt1.{mjs,wasm}`, `cube48opt3.{mjs,wasm}`, `LICENSE`) from `https://raw.githubusercontent.com/cs0x7f/cubeopt-wasm/1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41/<file>`, computes SHA-256 digests, writes `public/wasm/cubeopt/SHA256SUMS.json` (on initial pin) or verifies against existing `SHA256SUMS.json` (failing closed on any byte mismatch).
    2. `node scripts/fetch-cubeopt-wasm.mjs --verify-only` — Offline CI/test verification checking every file in `public/wasm/cubeopt/` against `SHA256SUMS.json` with zero network calls.
  - Because `cube48opt1` + `cube48opt3` + `LICENSE` total `~631 KB`, committing them into `public/wasm/cubeopt/` in `C15` guarantees offline reproducibility, zero runtime CDN dependency, and clean Vite `public/` static serving (`/wasm/cubeopt/cube48opt3.mjs`).

### 4.2 Zero-Cheat `FaceletString` Bridge (Honoring HLD §4.1 Anti-Cheat Contract)

Direct inspection of `cs0x7f/cubeopt-wasm`'s `wasm-worker.js` confirms that the compiled Emscripten module exports `cur_solver.solve_scramble(scrambleStr, nThreads, nGroup, debug)` (accepting a Singmaster generating sequence rather than a raw 54-char `URFDLB` string). To preserve Turn20's **strict anti-cheat contract** (the solver boundary accepts **only** a 54-char `FaceletString`, never user move history):

1. `OptimalSolverAdapter.solve(facelets, { signal, onProgress })` sends **strictly** `{ facelets, tier, nThreads }` to `optimal.worker.ts`.
2. Inside `optimal.worker.ts`:
   - Validates `facelets` via `validateFacelets(facelets)`.
   - If already solved, returns immediately (`moves: []`, `moveCount: 0`, `isProvablyOptimal: true`).
   - Runs our own pure-TS Fast Kociemba `search.ts` (~15–40 ms in-worker) on `facelets` to compute any valid solution `S`, then inverts it: `canonicalScramble = formatMoves(invertMoves(S))`.
   - Passes `canonicalScramble` into `cur_solver.solve_scramble(canonicalScramble, nThreads, 1, 1)`. `cube48opt` applies `canonicalScramble` to its internal solved state and runs a fresh H48 IDA\* optimal search from that pure state (completely independent of how the user scrambled the cube).
   - Captures Emscripten `print(text)` output lines via `parseCube48OptOutputLine(line)` to stream live `SolveProgress` (`currentDepth`, `nodesExplored`, `elapsedMs`) and extract the optimal `Move[]`.
   - Independently verifies `isSolved(applyMoves(fromFacelets(facelets), optMoves)) === true` before returning `SolveResult { mode: 'optimal', isProvablyOptimal: true, ... }`.

### 4.3 COOP/COEP Headers, Runtime Capability Guard & Graceful Degradation

Because `cube48opt*.mjs` is compiled with Emscripten pthreads (`PThread` + `SharedArrayBuffer`), cross-origin isolation is mandatory for Optimal WASM execution:

- **Vite Dev & Preview Headers (`vite.config.ts`):**
  ```ts
  const COOP_COEP_HEADERS = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  } as const;
  // Applied to both server.headers and preview.headers
  ```
- **Runtime Capability Detection (`checkOptimalCapabilities()`):**
  - Checks `globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function'` before spawning `optimal.worker.ts`.
  - If absent (e.g., deployed on static hosting without COOP/COEP headers):
    - Displays a non-overlapping, non-blocking warning banner in the `StatusBanner` safe zone (*"Shortest-path WASM solver needs cross-origin isolation headers (COOP/COEP). Quick solver remains fully available."*).
    - Disables only Optimal initiation with an accessible tooltip/reason; **Custom Kociemba Fast Solver remains 100% functional**.
- **Emscripten Dynamic Load & `locateFile` Binding (`vite build` Safe):**
  - Inside `optimal.worker.ts`, load the static public module using `const moduleUrl = new URL(`/wasm/cubeopt/${tier}.mjs`, self.location.origin).href; const createModule = await import(/* @vite-ignore */ moduleUrl);` so Rollup static analysis in `vite build` does not fail on runtime-computed `public/` paths.
  - Pass `locateFile: (file) => new URL(file, `${self.location.origin}/wasm/cubeopt/`).href` to `createModule.default({ locateFile, print, printErr })` so `.wasm` and pthread helper scripts resolve identically across Vite dev and production builds.

### 4.4 Chunked IndexedDB Pruning-Table Cache & `< 100ms` Hard Cancellation

- **Lazy Init & IndexedDB Caching (`src/solvers/optimal/tableCache.ts`):**
  - `optimal.worker.ts` is **never spawned** until the user first switches to Optimal (`Shortest`) mode or triggers an Optimal solve.
  - On first init, `optimal.worker.ts` queries `cur_solver.get_table_name()` and `Number(cur_solver.get_table_size())`.
  - **Cache Hit:** Reads 64 MB `Uint8Array` chunks from IndexedDB (`turn20_cubeopt_tables_v1`) directly into `cur_solver.HEAPU8.set(chunk, tableBase + offset)` and calls `cur_solver.init(0, nThreads)` (restores in seconds without recomputing tables, emitting `IndexedDB Cached` badge in Dev Mode).
  - **Cache Miss:** Calls `cur_solver.init(nThreads, nThreads)` streaming progress, then persists `cur_solver.HEAPU8.slice(...)` in 64 MB chunks to IndexedDB (swallowing quota errors non-fatally so solving still succeeds in-memory).
- **Hard Cancellation (`< 100ms` Latency Guarantee):**
  - Synchronous WASM IDA\* search blocks the worker's JS event loop while searching deep branches.
  - Therefore, `OptimalSolverAdapter.solve()` binds `options.signal.addEventListener('abort', ...)` directly to **`worker.terminate()`** (killing the worker and its spawned pthreads immediately), rejects the active promise with `DOMException('Aborted', 'AbortError')` in **`< 100ms`**, marks `worker = null`, and **lazily respawns** a fresh worker (fast-restoring the table from IndexedDB!) only on the next Optimal request.

---

## 5. 1-Click Automated Execution Runbook

Once the user gives the **"Go"** signal, execute the following deterministic autopilot protocol from the repository root:

### 5.1 Pre-Flight Verification (Run Once Before `C01`)

```bash
cd <repo-root>
node -v        # Required: >= v24.0.0 (verified: v24.15.0)
pnpm -v        # Required: pnpm 10.x (verified: 10.34.10)
git --version  # Required: git 2.x (verified: 2.53.0)
ls -la $ORCHESTRATOR_SCRIPTS_DIR/resolve-model.mjs
```
- Confirm the repository root is initialized with `git init -b main` during `C01`.
- If the user opts to link a GitHub remote up front (see §5.4), create it via `gh repo create <name> --<private|public> --source=.` (do NOT push until Milestone 5 completion or explicit user request).

### 5.2 Commit-by-Commit `/code-orchestrator` Autopilot Loop (`C01`–`C25`)

For every commit `Cxx` in order (`C01` → `C25`):

1. **Direct Bootstrap Commits (`C01`–`C02`, Pre-Orchestrator):**
   - `C01` bootstraps `git`, `package.json` (all 7 scripts), `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `.gitignore`, starter stubs (`check-layer-boundaries.mjs`, `run-evals.mjs`), and the green starter app; verify all CLI gates and pause for explicit human confirmation (`confirm_paths`: `package.json`, `pnpm-lock.yaml`, `vite.config.ts`) before `git commit`.
   - `C02` installs `orchestrator.config.json`, `AGENTS.md`, the 4 `.agents/skills/turn20-*` skills, living docs, and the full `scripts/check-layer-boundaries.mjs` + `tests/layer-boundaries.test.ts`; verify all CLI gates and pause for explicit human confirmation (`confirm_paths`: `AGENTS.md`, `.agents/skills/**`, `orchestrator.config.json`) before `git commit`.
2. **Full `/code-orchestrator` Pipeline (`C03`–`C25`):**
   - Generate Crockford ULID `<run_id>` under `.orchestrator/runs/<run_id>`.
   - **`S0` Preflight:** `node $SCRIPTS_DIR/gates.mjs preflight --run-dir .orchestrator/runs/<run_id>`.
   - **`S1` Plan (`deep`, fresh `research`):** Resolve via `resolve-model.mjs --platform antigravity --stage S1`; planner writes `<run_dir>/plan.json` scoped strictly to the commit's exact file list & `test_matrix`.
   - **`S2` Locked Tests (`mode_b_tdd` commits):** Resolve `S2` (`deep` on `wait`/`critical`, `balanced` on `standard`, or `fast` on `proceed_economy` + `standard` + `--tier economy`); fresh `self` subagent writes ONLY `locked_test_files`, proves **RED** via `pnpm test`, writes `<run_dir>/locked-tests.sha256`; parent verifies `sha256sum -c`.
   - **`S3` Implement (`balanced`, fresh `self`, zero subagents):** Reads `AGENTS.md` + commit's `required_skills`; edits strictly inside `allowed_files` without touching `locked_test_files`; writes `<run_dir>/build-report.json`.
   - **`S4a` Deterministic Gates (Parent, zero LLM):** `node $SCRIPTS_DIR/gates.mjs run --run-dir .orchestrator/runs/<run_id>` (runs scope gate, SHA-256 test lock, `pnpm run build`, `pnpm run typecheck`, `pnpm run lint`, `vitest --reporter=json`, `node scripts/check-layer-boundaries.mjs`, tree-freeze, and `policy.mjs` classification). On repairable failure, run Repair Loop (`r1` resume → `r2` fresh degraded → `r3` fresh independent review).
   - **`S4b` Independent Review (fresh `research`, `cross_line`):** Resolve `S4b` via `resolve-model.mjs` (`deep` tier with automatic `cross_line` substitution whenever `S2` used the primary `deep` line); reviews `gates.json`, `models.json`, `git diff`, and `verification-checklist.md`.
   - **`S5` Commit (Parent):** Write `<run_dir>/commit-msg.txt` matching the exact Conventional Commit subject in §3, append `Turn20-Run:`/`Turn20-Models:` trailers via `resolve-model.mjs trailers`, validate via `gates.mjs commit-msg`, stage via `gates.mjs stage`, commit via `git commit -F`, and append full SHA to `.orchestrator/ledger.jsonl` with **`--checkpoint <M0|M1|M2|M3|M4|M5>`** (`C03 -> M0`, `C04..C07 -> M1`, `C08..C11 -> M2`, `C12..C17 -> M3`, `C18..C23 -> M4`, `C24..C25 -> M5`) so `S6b` checkpoint independence filtering has complete actor history.
3. **Milestone Eval & Checkpoint Gates (`M1` after `C07`, `M2` after `C11`, `M3` after `C17`, `M4` after `C23`, `M5` after `C25`):**
   - Run `pnpm run eval` inside the milestone's eval commit (`C07`, `C11`, `C17`, `C24`) to permanently commit updated `docs/eval-results/latest.json` and `docs/eval-results/EVAL_REPORT.md` to git.
   - Run **`S6a`** (`resolve-model.mjs --platform antigravity --stage S6a --checkpoint <M1..M5>`) and blind **`S6b`** (`resolve-model.mjs --platform antigravity --stage S6b --checkpoint <M1..M5>` — resolves via `cross_line` substitution for M1/M2/M3 where `S2` used the primary `deep` line, and uses a fresh blind `deep` context for M4/M5 unless the primary `deep` line was used in `repair-r2`).
4. **Phase 5 Live Browser E2E Verification (`C24` — Parent Capture Before `S0`, Zero Worker Subagents):**
   - **Parent Coordinator** starts `pnpm dev` in WSL (`IsDaemon: true`, port `5173`) and invokes Antigravity's built-in **`browser` subagent (`Model: "flash"`)** to execute the full desktop + mobile, Dark + Light, Plain + Dev, Fast + Optimal (including live Chromium optimality proofs) + Cancel + Playback + Scrub + A11y checklist.
   - **Parent Coordinator** verifies every claim and screenshot path against `BROWSER_HOST_FACTS` and writes the verified JSON + PNGs into `.orchestrator/e2e-staging/` (clean working tree for `S0` preflight).
   - **Parent Coordinator** then executes `/code-orchestrator` `S0`–`S5` for `C24`, dispatching `S3` (`balanced`) solely to author `evals/m5-browser-e2e.eval.ts`, wire `evals/registry.ts`, copy the parent-verified artifacts into `evals/m5-e2e-results.json` and `docs/eval-results/screenshots/*.png`, and run `pnpm run eval` to certify **5/5 suites `PASS`**.

### 5.3 Strict Autopilot Pause Policy

The autopilot runs continuously without unnecessary interruptions and **pauses ONLY** on:
1. **`WAIT_CLASS_PAUSE` / `DEGRADED_FLAG_REQUIRED` / `NO_ELIGIBLE_MODEL` / `STAGE_MODEL_LIMIT` / `ALL_MODELS_FAILED` / `DISPATCH_CAP` / `TIER_REFUSED`** returned by `resolve-model.mjs` (never invent or substitute models in prose).
2. **`confirm_paths` matches** (`C01`: `package.json`/`pnpm-lock.yaml`/`vite.config.ts`; `C02`: `AGENTS.md`/`.agents/skills/**`/`orchestrator.config.json`; `C15`: `public/wasm/cubeopt/SHA256SUMS.json`) or any degraded run (`requires_confirm: true`), showing the full staging receipt before committing.
3. **Non-repairable gate halts** (`OUT_OF_SCOPE`, `LOCKED_TEST_TAMPERED`, `CRITICAL LOCKED_TEST_WEAK`, `BASELINE_MUTATED`) or unrecoverable external fetch failures (e.g., offline network during `C15` `fetch-cubeopt-wasm.mjs`).
4. **Final `git push`** after `C25` (never push to remote without explicit user instruction).

### 5.4 Locked-In Go-Live Decisions (Confirmed by User)

| # | Decision | Locked Choice |
| :-: | :--- | :--- |
| **1** | **GitHub Remote Creation & Push Cadence** | Local-only `git` during `C01`–`C25`; create public GitHub repo `tirthamouli/turn_twenty` via `gh` and push once cleanly after final `C25` sign-off. |
| **2** | **`confirm_paths` Approval Mode (`C01`/`C02`/`C15`)** | Strict `/code-orchestrator` policy: pause and confirm explicitly at `C01`, `C02`, and `C15` staging receipts. |
| **3** | **Optimal WASM Vendored Tiers** | Vendor `cube48opt1` + `cube48opt3` (`~631 KB` total, 5 files + `SHA256SUMS.json`) from pinned `cs0x7f/cubeopt-wasm@1733d1f1...` with RAM-aware default (`opt3` ≥ 8 GB desktop / `opt1` ≤ 4 GB & CI/E2E); halt if GitHub fetch is offline. |
