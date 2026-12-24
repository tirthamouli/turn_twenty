---
name: turn20-studio-ui-verification
description: "Turn20 Material 3 Expressive UI, Tailwind v4 tokens, all 6 UX upgrades (Plain-English vs Dev Mode, Edge-Fade Scroller, Split Button, Collapsible Studio, Coachmark Tour, Banner Safe Zone), WCAG AA, and E2E gates."
---

# Turn20 — Layer 4b Material 3 Expressive Studio UI & Verification (`src/ui/`)

Use this skill whenever authoring, testing, or reviewing `src/ui/**`, `src/App.tsx`, `src/index.css`, `index.html`, or Phase 5 Browser E2E (`evals/m5-browser-e2e.eval.ts`).

## 1. Strict UI Layer Boundaries

- Allowed internal imports: `src/core/**`, `src/solvers` (barrel) or `src/solvers/types.ts`, `src/playback/**`, `src/scene/**`, `src/ui/**`.
- **Forbidden:** Direct `three` or `@react-three/*` imports outside `src/scene/**`, and **ALL** deep `src/solvers/*/*` imports.
- Subscribe to `PlaybackController` cleanly via `useSyncExternalStore`; keep React 19 `StrictMode` safe.

## 2. Tailwind CSS v4 + Material 3 Expressive Tokens (`src/index.css`)

- Strictly CSS-first Tailwind v4 (`@import "tailwindcss";`, `@theme`, `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));`) — zero `tailwind.config.ts`.
- Define all **35/35 M3 Expressive tokens** from `docs/UI_SPEC.md` §2.4 (Light defaults in `@theme`, Dark overrides in `[data-theme="dark"]`, synchronized `color-scheme` and `<meta name="theme-color">`).
- **Shape Scale & Motion:** `28px` floating dock/playback bar (`--radius-dock`), `20px` nested cards (`--radius-card`), `16px` morphing Play/Pause squircle (`--radius-squircle`), `8px` split-button inner seam (`--radius-split-inner`), `9999px` capsules. Honor `@media (prefers-reduced-motion: reduce)` by disabling springs/spinners and snapping turns to `0ms`.
- **WCAG AA & 1.4.11 Contrast:** Text `>= 4.5:1`, interactive borders `--color-outline` `>= 3.0:1`, slider/progress/facelet wells use `--color-track-well` + `1.5px --color-outline`.

## 3. All 6 Mandatory UX Upgrades (`docs/UI_SPEC.md` §3)

1. **Zero-Scrollbar Edge-Fade Move Scroller (`MovePillStrip.tsx`):**
   - Semantic `<ol id="move-strip"><li><button>` with `overflow-x: auto; overflow-y: hidden; scrollbar-width: none` + `::-webkit-scrollbar { display: none }` + `padding-block: 8px` (zero vertical clipping).
   - Dynamic `32px` CSS `mask-image` fades (`data-fade-left`/`data-fade-right`), flanking `48px` `‹`/`›` chevron buttons (`±220px`, auto-disabled at edges), wheel vertical→horizontal scroll, pointer drag scroll (`6px` threshold so drags never scrub), `aria-current="step"` auto-centering, friendly tooltips (`"Front 180° (F2)"`), and `N / M` counter pinned outside `.move-strip-viewport`.
2. **M3 Expressive Scramble Split Button (`ScrambleSplitButton.tsx`):**
   - `Scramble` + `▾` (`9999px 8px 8px 9999px` / `8px 9999px 9999px 8px`, `2px` gap, `48px` height) with `aria-haspopup="menu"` offering: Random (~20), Easy (6–8), Classic Patterns (*Checkerboard*, *Superflip*, *Cube-in-a-Cube*), and validated `CustomNotationDialog` (`role="dialog"`, `aria-modal="true"`, inline `role="alert"` preserving last valid state).
3. **Plain-English Default vs. Dev Mode (`turn20_dev_mode` in `localStorage`, default `false`):**
   - `Quick` \| `Shortest` ↔ `Fast · Kociemba` \| `Optimal · WASM ≤20`
   - `Top/Bottom/Left/Right/Front/Back` + `WASD+QE` + single `↺ Reverse` ↔ `U/D/L/R/F/B` + `'` + `2`
   - `Watch`/`Watching` ↔ `Load Path`/`Loaded`; hide vs. show 54-char `URFDLB` FaceletString (`translate="no"`), `IndexedDB Cached`, `Depth`/`Nodes`, `ValidationResult.code`, and WASM tier selector.
4. **Promoted Stage Action Bar + Collapsible Right Control Studio (`StageActionBar.tsx`, `ControlDock.tsx`):**
   - Bottom-center state-aware stack: Solved elevates `Scramble ▾` to primary (hides solver/playback); Scrambled adds toggle + `Solve Cube`; Solving shows telemetry pill + morphs to `Cancel Search`; Loaded docks cleanly above `SimulationToolbar`.
   - `StageTelemetryPill` renders incremental `solveProgress.message` + live elapsed seconds during `phase: 'initializing'` (so 27–50s `cube48opt3` first-time table builds show live progress rather than frozen `0.0 s`).
   - Desktop `344px` dock collapses via `›` revealing top-right `Tools` pill; Tablet slide-over; Mobile `< 768px` bottom drawer (`max-height: 76dvh`, `overscroll-behavior: contain`, `env(safe-area-inset-*)`) containing `Reset to Solved`, `ManualTurningPad`, `ComparisonCard`, and `DevDiagnosticsCard`.
5. **3-Step Coachmark Tour (`OnboardingTour.tsx`):**
   - Persisted via `turn20_tour_done`, auto-shown once, replayable via `?`, dismissible via `Skip`/`×`/`Escape`, suppresses cube keyboard shortcuts while open.
6. **Non-Overlapping Status Banner Safe Zone (`StatusBanner.tsx`):**
   - Anchored strictly below `--header-safe-top` (`84px` desktop, `128px` mobile), `aria-live="polite"`. Covers all 6 banner states: Solution Ready (`Play Solve` CTA), Solved Celebration (`Replay` CTA), Validation Error (`Reset Cube` CTA), Pattern Loaded, COOP/COEP Degraded Warning, and Search Cancelled.

## 4. Accessibility, Keyboard Guard & Testing Gates

- **48px Touch Targets:** Direct `min-h-12` (`48px`) on all primary controls; compact pills/chips expose centered `48px × 48px` `::after` hit-target expanders.
- **Keyboard Guard (`keyboard.ts`):** `WASD+QE` (Plain) / `U/D/L/R/F/B` (Dev), `Space`, `ArrowLeft`/`ArrowRight`, `Escape`. Strictly ignore when `INPUT`/`TEXTAREA`/`SELECT`/`[contenteditable]` is focused, `Ctrl`/`Meta`/`Alt` is held, or Custom Notation modal / Coachmark Tour is open.
- **Zero-Warning Lint Gate:** `pnpm lint` (`eslint . --max-warnings 0`) must pass with 0 errors and 0 warnings.
- **Testing:** Use `// @vitest-environment jsdom` for `tests/ui-*.test.tsx` and stub `<CubeViewport>` in `tests/app-integration.test.tsx`. Never mount WebGL `<Canvas>` in `jsdom`.
- **Phase 5 Browser E2E:**
  - Verify **both** dev root (`http://localhost:5173/`) **and** production subpath preview (`VITE_BASE_PATH=/turn_twenty/ pnpm build && pnpm preview`), including `coi-serviceworker.js` / COOP+COEP headers and zero failed `/turn_twenty/wasm/cubeopt/*` requests.
  - Verify `crossOriginIsolated === true`, `console.error === 0`, `webglcontextlost === 0`, Desktop (`1440×900`) & Mobile (`390×844`), Dark & Light, Plain & Dev, `>= 48px` targets, zero scrollbars on `#move-strip`, and non-overlapping banner geometry.
  - Verify live Chromium Optimal WASM proofs for **every shipped tier**: `cube48opt3` (desktop default: cold build + IndexedDB warm reload + optimal solves) **and** `cube48opt1` (30 MB tier).
