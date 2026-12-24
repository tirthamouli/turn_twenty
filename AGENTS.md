# Turn20 — Repository Rules & Architectural Invariants

Turn20 is a 100% client-side, zero-drift 3D Rubik's Cube & Dual-Solver Studio (Vite, React 19, TypeScript 5.9 strict, Three.js / R3F, Tailwind CSS v4, Vitest 4) living in this repository.

## 1. Unidirectional 4-Layer DAG (Mechanically Enforced)

Every commit MUST pass `pnpm run check:layers` (`scripts/check-layer-boundaries.mjs`):

```text
Layer 1: src/core/**           -> src/core/** only (PURE TS: zero React, Three, DOM, Worker, IDB)
Layer 2: src/solvers/**        -> src/core/**, src/solvers/** (zero React, Three, document, playback, scene, ui)
         kociemba/{coords,tables,search}.ts -> PURE TS (also forbids window, indexedDB, Worker, self.postMessage, optimal/**)
Layer 3: src/playback/**       -> src/core/**, src/playback/**, src/solvers/types.ts (PURE TS: zero React, Three, DOM, Worker, IDB)
Layer 4a: src/scene/**         -> src/core/**, src/playback/**, src/scene/** (zero solvers/**, ui/**)
Layer 4b: src/ui/**, App/main  -> src/core/**, src/solvers (barrel) or src/solvers/types.ts, src/playback/**, src/scene/**, src/ui/**
                                  (forbids three, @react-three/*, and ALL deep src/solvers/*/* imports)
```

## 2. Non-Negotiable Domain Invariants

- **WCA Right-Handed Coordinate Convention:** `+Y = U` (White `#F6F7F9`), `-Y = D` (Yellow `#FFD500`), `+X = R` (Red `#C41E3A`), `-X = L` (Orange `#FF5800`), `+Z = F` (Green `#009E60`), `-Z = B` (Blue `#0051BA`), Cubie Body `#181A1F`.
- **Dual State Representation:** Canonical cubie arrays (`cp[8]`, `co[8]`, `ep[12]`, `eo[12]` as `Uint8Array`) with exact bidirectional `toFacelets()` / `fromFacelets()` conversion to 54-char `URFDLB` `FaceletString`.
- **Strict Anti-Cheat Solver Boundary:** `SolverAdapter.solve(facelets: FaceletString, options)` accepts **only** a 54-char `FaceletString`. `src/solvers/**` MUST NEVER import `src/playback/**` or reference `scrambleMoves` / `moveHistory`. Both Fast and Optimal solvers must solve history-stripped random states verified via `src/core`.
- **Dual-Solver Architecture:**
  - **Fast (`src/solvers/kociemba/`):** Pure-TS Kociemba Two-Phase IDA\* (~5–6 MB flat TypedArrays, direct Phase 1→2 transition, anytime ≤ 20 HTM target) in a Web Worker.
  - **Optimal (`src/solvers/optimal/`):** Pinned vendored `cs0x7f/cubeopt-wasm` (`cube48opt1` 30 MB + `cube48opt3` 243 MB under `public/wasm/cubeopt/` with `SHA256SUMS.json`), lazy-loaded in a Web Worker with COOP/COEP headers (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`), runtime `crossOriginIsolated` fallback, 64 MB chunked IndexedDB caching, Zero-Cheat in-worker Kociemba→invert→`solve_scramble` bridge, and `< 100ms` hard cancel via `worker.terminate()`.
- **Zero-Drift Playback & 3D Snap-to-Grid:** All turns serialize through `PlaybackController`'s queue (`0.25x`–`10x` + `Instant`, `1.35×` double turns, linear easing `> 5x`, `0ms` on `prefers-reduced-motion`). `PivotAnimator` uses `pivot.attach(cubie)` (never `add`), pre-allocated scratch vectors/quaternions (zero per-frame heap allocs / zero `setState` in `useFrame`), and snaps finished cubies to exact integers `{-1, 0, 1}` and exact 90° orthogonal quaternions verified against `src/core`.
- **Material 3 Expressive UI + 6 UX Upgrades:** CSS-first Tailwind v4 (`@theme`, zero `tailwind.config.ts`), Dark & Light modes (`≥ 4.5:1` text, `≥ 3.0:1` UI outline, `≥ 48px` touch targets), and all 6 UX upgrades: (1) Zero-Scrollbar Edge-Fade Move Scroller, (2) Scramble Split Button (`Scramble ▾`), (3) Plain-English Default (`WASD+QE`, `Quick`/`Shortest`, `Watch`) vs. Dev Mode (`turn20_dev_mode`), (4) Promoted Stage Action Bar + Collapsible Right Control Studio, (5) 3-Step Coachmark Tour (`turn20_tour_done`), (6) Non-Overlapping Status Banner Safe Zone (`--header-safe-top`).

## 3. Code & Testing Standards

- TypeScript 5.9 `strict: true`, `noUncheckedIndexedAccess: true`, `verbatimModuleSyntax: true`, `moduleResolution: "bundler"` (extensionless relative imports inside `src/`/`tests/`/`evals/`). Zero `any`, zero non-null `!` on indexed lookups, zero `.skip`/`.only`/`.todo`/`skipIf`.
- Vitest 4 runs in `environment: 'node'` by default; use per-file `// @vitest-environment jsdom` only for React UI tests and **never** mount a WebGL `<Canvas>` in `jsdom`.

## 4. Canonical Commands

| Command | Purpose |
| :--- | :--- |
| `pnpm dev` | Start Vite dev server (WSL host binding + COOP/COEP headers) |
| `pnpm build` | Production Vite build |
| `pnpm typecheck` | `tsc --noEmit` across `src/`, `tests/`, `evals/` |
| `pnpm lint` | ESLint 9 `strictTypeChecked` (`eslint .`) |
| `pnpm test` | `vitest run` (unit, property, and `jsdom` UI suites) |
| `pnpm run check:layers` | 4-layer DAG & anti-cheat boundary verification |
| `pnpm run eval` | Progressive Vite SSR eval runner → `docs/eval-results/{latest.json,EVAL_REPORT.md}` |

## 5. Living Specifications & Project-Local Skills

- **Living Specs:** `docs/HLD.md`, `docs/UI_SPEC.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/EVALS.md`, `docs/assets/turn20_mock_{dark,light}.png`
- **Project-Local Domain Skills (read before editing the corresponding layer):**
  - `.agents/skills/turn20-cube-core/SKILL.md` — Layer 1 (`src/core/**`)
  - `.agents/skills/turn20-solvers-workers/SKILL.md` — Layer 2 (`src/solvers/**`, `public/wasm/cubeopt/**`)
  - `.agents/skills/turn20-r3f-cube-playback/SKILL.md` — Layers 3 & 4a (`src/playback/**`, `src/scene/**`)
  - `.agents/skills/turn20-studio-ui-verification/SKILL.md` — Layer 4b & E2E (`src/ui/**`, `src/App.tsx`, `src/index.css`)
