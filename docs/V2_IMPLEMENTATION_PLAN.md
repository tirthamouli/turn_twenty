# Turn20 V2 — Camera Rubik's Cube Scanner: Execution-Ready Implementation Plan

> **Document Status:** **`VERDICT: APPROVED (0 GAPS)`** — Phase 2 Implementation Blueprint (Rev 2, certified via `/spec-to-stack` cross-line review — Ready for `/stack-orchestrator` Execution)
> **Target Repository:** Repository root (`turn_twenty`) · Node `v24` · `pnpm` · Vite · React 19 · TypeScript 5.9 strict · Three.js / R3F · Tailwind CSS v4 · Vitest 4
> **Authoritative V2 & V1 Living Specifications:**
> - [V2 Camera Scanner UX & Mockup Specification](V2_SCANNER_UI_SPEC.md) + visual reference mocks (`docs/assets/v2_scanner_{desktop_dark,desktop_light,mobile_portrait}.png`)
> - [V2 Camera Scanner CV, Color & Custom Scheme Architecture](V2_SCANNER_CV_SPEC.md)
> - [Turn20 V1 HLD](HLD.md) · [Turn20 V1 UI Spec](UI_SPEC.md) · [Turn20 V1 Implementation Plan](IMPLEMENTATION_PLAN.md) · [Turn20 Automated Evaluation Specification](EVALS.md)
> - [AGENTS.md](../AGENTS.md) · `orchestrator.config.json` · `scripts/check-layer-boundaries.mjs`

---

## 1. Executive Scope, DAG Extension & Architecture Guardrails

### 1.1 Locked V2.0 Product & Technical Scope

Turn20 V2 adds a **100% client-side, built-from-scratch Camera Rubik's Cube Scanner** with zero backend, zero cloud uploads, and zero OpenCV.js dependency:

1. **Pure-TS Computer Vision & Color Science Engine (`0 KB` WASM, `< 1.5 ms/frame` typical):**
   - Guided `3×3` reticle in exact `F → R → B → L → U → D` sequence (`src/scanner/orientation.ts`) mapping raw unmirrored sensor frames directly to Kociemba `0..53` `URFDLB` indices (`FACE_OFFSET[face] + 3 * row + col`).
   - Inner-cell `44%` ROI crop (`INNER_ROI_RATIO = 0.44` over `216×216` working frame) with adaptive specular glare masking, dark seam/center-logo outlier rejection, and inner-60% CIELAB-median trimmed-mean linear-XYZ spatial aggregation (`src/scanner/sampler.ts`).
   - Frame-rate-independent `350 ms` (`>= 4` frames) stability auto-capture with multi-frame XYZ temporal averaging, `900 ms` motion debounce cooldown, and duplicate-center guard (`ΔE2000 < 10.0`) (`src/scanner/stability.ts`).
   - Planckian-clamped Bradford Chromatic Adaptation Transform (`adaptXyzBradford`), bounded exposure-gain normalization, exact Sharma-Wu-Dalal (2005) CIEDE2000 with zero-chroma guards (`k_L = 1.5` shadow-tolerant sticker matching), exact `48×48` Hungarian balanced 8-per-center assignment (zero `INVALID_COLOR_COUNTS` by construction), and `< 5 ms` Stage 0 (`U`/`D` accidental rotation recovery with symmetric-pattern ambiguity guard) + Stage 1 (exhaustive 2-swaps `ΔC <= 45.0`) + Stage 2 (top-14 3-cycles & top-24 disjoint double 2-swaps `ΔC <= 55.0`, `MAX_CANDIDATES = 600`) parity disambiguation (`src/scanner/{colorMath,hungarian,classifier,parityFixer}.ts`).
   - Swappable `ScannerEngine` seam (`src/scanner/types.ts`, `src/scanner/engine.ts`) ready for an optional V2.5 custom Rust→WASM freehand quad detector + DLT homography warper with zero UI, core, or classifier changes.
2. **Custom Color Schemes + Default WCA Auto-Detection (`src/scanner/palette.ts`):**
   - 3-Gate WCA Auto-Detector deriving reference Lab anchors directly from `WCA_STICKER_COLORS` (`src/core/constants.ts`): Gate 1 (`6×6` Hungarian `max <= 22.0 && mean <= 14.0`), Gate 2 (opposite-face topology separating Standard WCA vs. Japanese Scheme), Gate 3 (right-handed chirality `(v_Red × v_White) · v_Green === +1`).
   - Defaults `paletteMode` to `'wca'` for standard WCA cubes and `'scanned'` (studio-normalized gamut-clamped `scannedPalette` with min pairwise `ΔE2000 >= 14`) for Japanese, pastel, stickerless, and arbitrary 6-color physical cubes.
   - `buildScannerStudioHandoff()` rotates **both** `editedFacelets` and `scannedPalette` identically by `g ∈ SO(3)` (`wcaOrientationRotation`) on handoff for non-canonically held WCA cubes while strictly preserving the user's chosen `paletteMode` toggle (`Scanned | Standard WCA`).
   - Zero-leak in-place 3D `CubieResourceBundle` material color update (`applyPaletteToResourceBundle`) and `ManualTurningPad` swatch sync.
3. **Full 5-State Material 3 Expressive Scanner UX (`src/ui/scanner/**`):**
   - **State 1:** Permissions & Camera Device Select (post-grant enumeration, `Mirror ON/OFF`, `M` manual-painter shortcut, all 6 `CameraErrorCode` recovery flows, `window.isSecureContext` guard, Plain-English vs. Dev Mode telemetry).
   - **State 2:** Guided 6-Face Live Scan (dual-stroke WCAG 1.4.11 reticle, uniform ringed preview dots, 4 dynamic Reticle Edge-Neighbor Hint Bars, mirror-aware Desktop `→` vs. Mobile Rear `←` 3D Orientation Coach, defensive torch probing, iOS Safari `playsInline`/`muted`/`autoPlay` & `visibilitychange` track teardown, `prefers-reduced-motion` stepped stability ring / flash suppression).
   - **Manual 6-Face Color Painter Fallback:** Complete zero-camera workflow sharing the Master-Detail 2D Net and isolated `ScannerCubePreview`, with WCA / Japanese / Custom center presets, `Clear Unpainted`, `Fill Solved`, and `Switch to Camera`.
   - **State 3 & 4:** Verify, Master-Detail 2D Net (`6` face buttons `>= 64px×64px` + `9` physical `52px×52px` sticker buttons with zero `.hit-target-48` sibling overlap), mobile `2D Editor | 3D Preview` segmented switch, WCAG AAA dark micro-pill Colorblind Labels (`rgb(12 14 19 / 0.90)` + `#F6F7F9`, `>= 14.0:1` contrast persisted in `turn20_colorblind_labels`), `1.5px solid --color-outline` swatches, `"Rescan Face"` jump back to chosen face, full keyboard navigation (`U/R/F/D/L/B`, Arrows, `1–6`, `C`, `P`, `Enter`, State 4 `Escape` focusing first invalid sticker), 8-code `validateFacelets()` recovery banners, and `Apply & Solve` Studio handoff.
   - **State 5:** Optional Follow-Along Physical Solve Mode synchronized to `PlaybackController` (front-isometric camera lock `[3.4, 2.8, 5.4]` + active-slice highlight in `CubeViewport`/`PivotAnimator`, holding-orientation swatch lock banner below `--header-safe-top`, `>= 52px` step controls, `Auto-Pace` `2.5 s / 4 s / 6 s`, opt-in `Voice`, `prefers-reduced-motion` support).
   - **Full Responsive Coverage:** Desktop (`>= 1024px`, `1440×900`), Tablet (`768px–1023px`), Mobile Portrait (`< 768px`, `390×844` & narrow `360×740` zero horizontal overflow), and Mobile Landscape (`max-height: 500px`, `844×390`, 60%/40% viewfinder + Turn-Coach rail, reticle `min(62dvh, 260px)`, `--header-safe-top: 64px`, State 3 56%/44% 2-column layout, zero vertical clipping).

---

### 1.2 Extended Unidirectional 4-Layer DAG (Adding Layer 2b `src/scanner/**`)

```mermaid
flowchart TD
  UI["Layer 4b: Studio & Scanner UI (src/ui/, src/ui/scanner/, src/App.tsx)"] --> PB["Layer 3: Headless Playback (src/playback/)"]
  UI --> SC["Layer 4a: 3D R3F Scene & ScannerCubePreview (src/scene/)"]
  UI --> SOL["Layer 2a: Dual Solvers Barrel/Types (src/solvers/{index,types}.ts)"]
  UI --> SCAN["Layer 2b: Scanner Barrel/Types (src/scanner/{index,types}.ts)"]
  SC --> PB
  SC --> CORE["Layer 1: Headless Cube Core (src/core/)"]
  PB --> CORE
  PB --> SOLT["src/solvers/types.ts"]
  SOL --> CORE
  SCAN --> SCANPURE["Layer 2b Pure Zone: colorMath, orientation, sampler, hungarian, classifier, parityFixer, palette, stability"]
  SCAN --> SCANRT["Layer 2b Runtime Zone: engine, scanner.worker, workerClient, cameraSession"]
  SCANPURE --> CORE
  SCANRT --> CORE
```

| Source Zone | Files | Allowed Internal Imports | Forbidden Externals | Forbidden Globals |
| :--- | :--- | :--- | :--- | :--- |
| **`core`** | `src/core/**` | `src/core/**` only | `react`, `react-dom`, `three`, `@react-three/*` | `window`, `document`, `indexedDB`, `Worker`, `self.postMessage` |
| **`scanner-types`** | `src/scanner/types.ts` | `src/core/**`, `src/scanner/types.ts` | `react`, `react-dom`, `three`, `@react-three/*` | `window`, `document` |
| **`scanner-pure`** | `src/scanner/{colorMath,orientation,sampler,hungarian,classifier,parityFixer,palette,stability}.ts` | `src/core/**`, `src/scanner/types.ts`, `scanner-pure` only | `react`, `react-dom`, `three`, `@react-three/*` | `window`, `document`, `indexedDB`, `Worker`, `self.postMessage`, `navigator`, `MediaStream`, `OffscreenCanvas` |
| **`scanner-runtime`** | `src/scanner/{engine,scanner.worker,workerClient,cameraSession,index}.ts` | `src/core/**`, `src/scanner/**` (zero `solvers/**`, `playback/**`, `scene/**`, `ui/**`) | `react`, `react-dom`, `three`, `@react-three/*` | `document` *(UI injects optional fallback canvas factory callback into `cameraSession.ts`)* |
| **`solvers-*`** | `src/solvers/**` | Unchanged (`src/core/**`, `src/solvers/**` — zero `scanner/**`, zero `playback/**`) | Unchanged | Unchanged + anti-cheat `scrambleMoves`/`moveHistory` guard |
| **`playback`** | `src/playback/**` | Unchanged (`src/core/**`, `src/playback/**`, `src/solvers/types.ts`) | Unchanged | Unchanged |
| **`scene`** | `src/scene/**` (incl. `ScannerCubePreview.tsx`) | `src/core/**`, `src/playback/**`, `src/scene/**` (zero `scanner/**`, `solvers/**`, `ui/**`) | *(React, Three, R3F, Drei allowed)* | None |
| **`ui`** | `src/ui/**` (incl. `src/ui/scanner/**`), `src/{App,main}.tsx` | `src/core/**`, `src/solvers` barrel/types, `src/scanner` barrel/types, `src/playback/**`, `src/scene/**`, `src/ui/**` | `three`, `@react-three/*` | Forbids ALL deep `src/solvers/*/*` AND deep `src/scanner/*` imports outside barrel/types |

---

### 1.3 Exact Layer 1 & Layer 4a Core Contracts

#### A. Layer 1 Type Additions (`src/core/types.ts` & `src/core/index.ts`)
Pure type aliases only — zero runtime or dependency changes (`WCA_STICKER_COLORS` in `src/core/constants.ts` already satisfies `FaceColorPalette`):
```ts
export type FaceColorPalette = Readonly<Record<Face, string>>;
export type PaletteMode = 'wca' | 'scanned';
```

#### B. Zero-Leak Studio 3D Palette Sync & Follow-Along Camera/Slice Lock (`V2-09`)
- **`src/scene/materials.ts`:** Export `applyPaletteToResourceBundle(bundle: CubieResourceBundle, palette: FaceColorPalette): void`, mutating only `bundle.stickerMaterials[face].color.set(palette[face])` across the 6 shared `MeshStandardMaterial` instances (zero geometry rebuilds, zero material allocations, zero shader recompiles, zero `useFrame` heap allocations). Also export pure active-slice highlight plane/ring constants for Follow-Along mode.
- **`src/scene/viewportConfig.ts`:** Export `FOLLOW_ALONG_CAMERA_POSITION: Vec3Tuple = [3.4, 2.8, 5.4]` alongside `DEFAULT_CAMERA_POSITION`.
- **`src/scene/PivotAnimator.tsx`:** Extend `PivotAnimatorProps` with optional `readonly palette?: FaceColorPalette | undefined`, `readonly contextRestoreCount?: number | undefined`, and `readonly highlightedFace?: Face | null | undefined`. Subscribe to `defaultCubieResourcePool` via `useSyncExternalStore` (matching `CubieMesh.tsx` so lazy bundle creation never returns `null`), apply palette in `useLayoutEffect([activeResources, palette, contextRestoreCount, invalidate])` + `invalidate()`, and render a zero-allocation active-slice highlight outline around `highlightedFace` when Follow-Along mode is active. Zero `setState` in `useFrame`.
- **`src/scene/CubeViewport.tsx`:** Extend `CubeViewportProps` with optional `readonly palette?: FaceColorPalette | undefined`, `readonly cameraLockMode?: 'free' | 'follow-along' | undefined`, and `readonly highlightedFace?: Face | null | undefined`. Forward `palette`, `contextRestoreCount`, and `highlightedFace` to `<PivotAnimator />`. When `cameraLockMode === 'follow-along'`, snap the camera to `FOLLOW_ALONG_CAMERA_POSITION` (`[3.4, 2.8, 5.4]`) looking at `DEFAULT_CAMERA_TARGET` (`[0, 0, 0]`) and set `enableRotate={false}` on `OrbitControls`, restoring free orbit cleanly when `cameraLockMode` returns to `'free'`. `CubieMesh.tsx` requires **zero changes**.

#### C. Isolated 3D Scanner Preview & Existing Scene Mock Parity (`V2-10`)
- **`src/scene/ScannerCubePreview.tsx` (exported via `src/scene/index.ts`, imported by `src/ui/scanner/**` strictly via `../../scene`):**
  - Accepts `facelets: readonly (Face | null)[]` (length 54 in `URFDLB` order; `null` renders a neutral recessed slot for Manual Painter / mid-edit invalid states — **never calls `fromFacelets()`**), `palette: FaceColorPalette`, `theme: StudioTheme`, `activeFace?: Face | null`, `highlightedIndices?: readonly number[]`, and `onSelectFace?: (face: Face) => void`.
  - Computes all 54 static 3D sticker positions/rotations via pure exported helper `buildScannerPreviewStickerSlots()` matching `docs/V2_SCANNER_CV_SPEC.md` §1.2.
  - Allocates and unconditionally disposes its **own isolated geometries and 8 `MeshStandardMaterial`s** (1 body + 6 face colors + 1 neutral unpainted slot) via `useMemo` + `useEffect` cleanup — **zero interaction with `defaultCubieResourcePool`** so edits or modal cancellation never affect the background Studio cube.
- **Existing `vi.mock('../src/scene')` Compatibility:** `V2-10` updates the manual `vi.mock('../src/scene')` factories in `tests/app-integration.test.tsx`, `tests/ui-a11y-layout.test.tsx`, and `tests/ui-mobile-focus.test.tsx` to also export a lightweight DOM mock `ScannerCubePreview` (`data-testid="mock-scanner-cube-preview"`) and accept optional V2 `CubeViewportProps` (`palette`, `cameraLockMode`, `highlightedFace`), guaranteeing zero regressions when `src/ui/scanner/**` imports `ScannerCubePreview` from `../../scene`.

---

### 1.4 Exact Mechanical Checker & `orchestrator.config.json` Updates

#### A. `scripts/check-layer-boundaries.mjs` Additions
1. Add `PURE_SCANNER_FILES` set covering the 8 pure-TS modules (`colorMath`, `orientation`, `sampler`, `hungarian`, `classifier`, `parityFixer`, `palette`, `stability`).
2. Add helpers `isScanner`, `isScannerBarrel` (`src/scanner` | `src/scanner/index`), `isScannerTypes` (`src/scanner/types`), and `isPureScanner`.
3. Extend `classifyZone(relFile)` with `'scanner-types'`, `'scanner-pure'`, and `'scanner-runtime'`.
4. Extend `ZONE_FORBIDDEN_EXTERNALS`, `ZONE_FORBIDDEN_GLOBALS`, and `isInternalAllowed` per §1.2.
5. Add explicit `forbidden-deep-scanner-import:ui` rule mirroring `forbidden-deep-solver-import:ui`.

#### B. Updated `orchestrator.config.json` (Full Proposed File for `V2-02`)
```json
{
  "version": 1,
  "project": "turn_twenty",
  "state_dir": ".orchestrator",
  "trailer_prefix": "Turn20",
  "commit_types": ["feat", "fix", "refactor", "test", "docs", "chore", "perf", "build", "ci"],
  "commit_scopes": [
    "core",
    "kociemba",
    "optimal",
    "solvers",
    "scanner",
    "playback",
    "scene",
    "ui",
    "evals",
    "tooling",
    "docs",
    "pages",
    "ci"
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
      "description": "Enforces the 4-layer DAG and strict headless isolation across src/core, src/solvers, src/scanner, src/playback, src/scene, and src/ui."
    }
  ],
  "path_policies": {
    "wait": [
      "src/core/**",
      "src/solvers/kociemba/{coords,tables,search}.ts",
      "src/solvers/types.ts",
      "src/scanner/types.ts",
      "src/scanner/{colorMath,orientation,sampler,hungarian,classifier,parityFixer,palette,stability}.ts"
    ],
    "proceed": [
      "src/solvers/kociemba/{kociemba.worker.ts,adapter.ts}",
      "src/solvers/optimal/**",
      "src/solvers/index.ts",
      "src/scanner/{engine,scanner.worker,workerClient,cameraSession,index}.ts",
      "src/playback/**",
      "src/scene/**",
      "vite.config.ts",
      "scripts/**",
      "evals/**",
      ".github/workflows/**",
      "public/coi-serviceworker.js",
      "src/main.tsx"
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
      "src/scanner/**",
      "src/playback/**",
      "public/wasm/cubeopt/**",
      "scripts/fetch-cubeopt-wasm.mjs",
      "public/coi-serviceworker.js"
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
    "public/wasm/cubeopt/SHA256SUMS.json",
    ".github/workflows/**",
    "eslint.config.js"
  ],
  "light_mode": {
    "allowed_globs": ["docs/**", "*.md"],
    "excluded_globs": ["AGENTS.md", ".agents/**"],
    "max_changed_lines": 50
  }
}
```

---

## 2. Milestone V2-M0 — Living Specs, Local Skill, DAG & Eval Registration FIRST

Per the harness-first invariant, **zero feature code** is written until Milestone `V2-M0` (`V2-01`–`V2-03`) lands all living specs, visual mocks, domain skill, governance rules, mechanical DAG checks, and progressive eval registration.

> **Status Note (`V2-01` Landed on `main`):** Commit `V2-01` (all V2 living specs, PNG mockups, `docs/EVALS.md`, and the machine-readable stack plan [`docs/v2-stack-plan.json`](v2-stack-plan.json)) is already committed directly on `main`. Consequently, [`docs/v2-stack-plan.json`](v2-stack-plan.json) begins at **`V2-02`** (`15` remaining commits across `V2-M0`–`V2-M4`, `V2-02`–`V2-16`) so any fresh clone can run `/stack-orchestrator` immediately without re-staging `V2-01`.

### Pre-Stack Staging (`pre_hook: "stage_v2_inputs"` on `V2-01`)
Before `V2-01`'s worker subagent runs, the parent coordinator stages the sanitized V2 living specs and metadata-stripped PNG mocks into gitignored **`.orchestrator/v2-inputs/`**:
- `.orchestrator/v2-inputs/V2_SCANNER_UI_SPEC.md`
- `.orchestrator/v2-inputs/V2_SCANNER_CV_SPEC.md`
- `.orchestrator/v2-inputs/V2_IMPLEMENTATION_PLAN.md`
- `.orchestrator/v2-inputs/v2_scanner_desktop_dark.png`
- `.orchestrator/v2-inputs/v2_scanner_desktop_light.png`
- `.orchestrator/v2-inputs/v2_scanner_mobile_portrait.png`

Because both `stack.mjs` and `gates.mjs` ignore `.orchestrator/**`, staging into `.orchestrator/v2-inputs/` guarantees 100% repo-relative paths and zero `DIRTY_TREE` / `DIRTY_BASELINE` / `BASELINE_OVERLAP` failures.

### Ordered `V2-M0` Commits (`<= 7` files each)

| Commit | Files (`<= 7`) | Purpose |
| :---: | :--- | :--- |
| **`V2-01`** | Create `docs/V2_SCANNER_UI_SPEC.md`, `docs/V2_SCANNER_CV_SPEC.md`, `docs/V2_IMPLEMENTATION_PLAN.md`, `docs/assets/v2_scanner_desktop_dark.png`, `docs/assets/v2_scanner_desktop_light.png`, `docs/assets/v2_scanner_mobile_portrait.png`; Modify `docs/EVALS.md` (**7 files**, `pre_hook: "stage_v2_inputs"`) | Copies sanitized, public-clean living V2 specifications and metadata-stripped PNG reference mockups from `.orchestrator/v2-inputs/` into `docs/` FIRST, and documents the 6th progressive eval suite (`v2-scanner`) in `docs/EVALS.md`. Lands before `V2-02` so every `docs/V2_*` link in `AGENTS.md` and the local skill already resolves on disk! |
| **`V2-02`** | Create `.agents/skills/turn20-camera-scanner/SKILL.md`; Modify `AGENTS.md`, `orchestrator.config.json`, `scripts/check-layer-boundaries.mjs`, `tests/layer-boundaries.test.ts` (**5 files**, `confirm_required: true`) | Installs the `turn20-camera-scanner` domain skill (`name === folderName`, `description <= 220` chars, body `<= 150` lines), updates `AGENTS.md` and `orchestrator.config.json` (adding `scanner` scope + `src/scanner/**` `wait`/`critical` policies), extends `scripts/check-layer-boundaries.mjs` for Layer 2b, and locks positive + negative scanner boundary tests + 5-skill frontmatter validation in `tests/layer-boundaries.test.ts`. |
| **`V2-03`** | Modify `evals/types.ts`, `evals/registry.ts`, `tests/eval-harness.test.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md` (**5 files**) | Registers `v2-scanner` (`milestone: 'V2'`, `MILESTONE_RANK.V2 = 6`) as `pending` in the Vite SSR eval harness, updates `tests/eval-harness.test.ts` to validate 6 canonical suites, and records the clean `V2-M0` baseline (`5 passed, 1 pending, 0 failed`, `IN_PROGRESS`). |

---

## 3. Progressive Eval & Synthetic Benchmark Spec (`evals/v2-scanner.eval.ts`)

### 3.1 Two-Stage Progressive 6/6 Eval Contract

- **`evals/types.ts`:** Extend `EvalMilestone` with `'V2'`, `EvalSuiteMilestone` with `'V2'`, and `EvalSuiteId` with `'v2-scanner'`.
- **`evals/registry.ts`:** Add `V2: 6` to `MILESTONE_RANK` and register `v2-scanner` as the **6th suite** in `EVAL_SUITES` with a consistent threshold contract across `V2-03` → `V2-08` → `V2-15`:
  ```ts
  {
    id: 'v2-scanner',
    milestone: 'V2',
    name: 'V2 Camera Scanner Color Science, Classification & Browser E2E',
    thresholds: {
      synthetic_trials: 628,
      clean_wca_accuracy_min: 0.99,
      harsh_glare_shadow_accuracy_min: 0.95,
      japanese_detection_accuracy_min: 1,
      invalid_color_counts_max: 0,
      roi_extract_p50_ms_max: 1.5,
      roi_extract_p95_ms_max: 3,
      hungarian_p50_ms_max: 0.4,
      parity_fixer_max_ms: 5,
      classify_parity_p95_ms_max: 10,
      browser_e2e_stage_target: 'verified',
    },
    run: runV2ScannerEval, // omitted in V2-03 (pending), Stage 1 in V2-08, Stage 2 in V2-15
  }
  ```
- **Stage 1 (`V2-08`, `V2-M1`):** `runV2ScannerEval` executes the full deterministic 628-trial synthetic-lighting CV suite (`status: 'pass'` when all 10 CV/latency scenarios pass), explicitly recording `metrics.browser_e2e_stage = 'pending_v2_m4'` (mirroring V1's `m3-optimal-wasm` progression from `verified_in_m5_browser` → `passed`; final V2 release readiness requires Stage 2 in `V2-15`).
- **Stage 2 (`V2-15`, `V2-M4`):** `runV2ScannerEval` is upgraded to **require and validate** `evals/v2-e2e-results.json` and all 4 committed metadata-stripped V2 proof screenshots alongside the 628-trial CV suite, recording `metrics.browser_e2e_stage = 'verified'` and sealing full **6/6 `PASS`** at milestone `V2`.

### 3.2 Deterministic 628-Trial Synthetic-Lighting Suite (`V2-08`)

Runs 100% deterministically in Node with a seeded Mulberry32 PRNG (zero webcam, zero DOM, zero network). Synthesizes 6 full `216×216` RGBA frames per random-state cube (`generateRandomStateCube(rng)`) through inverse Bradford CCT shifts, directional shadow ramps (`0.62..1.05`), `±12%` cross-face exposure jitter, `15%–25%` saturated specular glare spots, `12%–18%` black center logo masks, `10 px` `#181A1F` bevel seams, Gaussian sensor noise (`σ = 3.5 / 255`), and `±4 px` hand offset, feeding directly into `PureTsScannerEngine.extractFaceFromRgba()` → `classifyCube()` → `validateFacelets()`:

| Scenario ID | Trials | Conditions Simulated | Pass Gate |
| :--- | :---: | :--- | :--- |
| `clean-daylight-wca` | 100 | D65 `6500K`, mild sensor noise, bevel seams | **`>= 99%`** exact 54/54 match (`100%` valid) |
| `warm-tungsten-2700k` | 100 | `2700K` tungsten + `±10%` cross-face exposure | **`>= 98%`** exact 54/54 match (`isStandardWca === true >= 98%`) |
| `cool-led-8000k` | 100 | `8000K` cool LED + `±10%` cross-face exposure | **`>= 98%`** exact 54/54 match (`isStandardWca === true >= 98%`) |
| `harsh-shadow-glare` | 100 | Directional shadow (`0.65..1.0`) + `15–25%` glare hotspots + Stage 1/2 parity recovery | **`>= 95%`** exact 54/54 match |
| `matte-and-center-logo` | 50 | `0.72×` chroma matte stickerless + `15%` black center logo on `U` | **`>= 98%`** exact 54/54 match |
| `japanese-scheme` | 50 | Japanese topology across `2700K`/`6500K`/`8000K` | **`>= 98%`** exact 54/54 match; **`100%`** `isStandardWca === false` & `'Japanese Scheme'` |
| `pastel-and-custom-schemes` | 50 | 25 Pastel + 25 Random arbitrary 6-color (incl. no-white cubes) | **`>= 96%`** exact 54/54 match; **`100%`** `isStandardWca === false` & studio palette pairwise `ΔE2000 >= 14` |
| `wca-arbitrary-24-orientations` | 48 | All 24 WCA `SO(3)` orientations × 2 lighting presets | **`100%`** `isStandardWca === true` & canonicalized `toFacelets` + `scannedPalette` equivalence |
| `accidental-ud-rotation-recovery` | 30 | Random cubes with `U` or `D` accidentally rotated `90°/180°/270°` | **`>= 96%`** Stage 0 auto-recovery |
| `invariants-and-latency` | All 628 | Global invariants & latency across all 628 trials | **`0`** `INVALID_COLOR_COUNTS`; ROI p50 `< 1.5 ms` / p95 `< 3 ms`; Hungarian p50 `< 0.4 ms`; parity fixer max `< 5 ms`; `classifyCube` + `parityFixer` p95 `< 10 ms` |

### 3.3 Browser E2E Synthetic Canvas-Backed `MediaStream` Suite (`V2-15` `pre_hook: "browser_e2e"`)

Executed by the parent coordinator before spawning `V2-15` via the built-in browser subagent. The parent writes raw E2E evidence and all 4 metadata-stripped proof screenshots into gitignored **`.orchestrator/pre-hooks/V2-15/`** (passing `--artifact .orchestrator/pre-hooks/V2-15/v2-e2e-results.json` to `stack.mjs mark-pre-hook`), so `S0` preflight and `S4a` scopeGate never see untracked repo files; `V2-15`'s `S3` builder copies those staged files into `evals/v2-e2e-results.json` and `docs/eval-results/screenshots/v2-*.png`. Injects a deterministic `HTMLCanvasElement.captureStream()` mock over `navigator.mediaDevices.getUserMedia` (zero physical webcam needed):

1. **Desktop (`1440×900`, Dark & Light) — WCA Full 6-Face Scan → Tap-to-Fix → Apply & Solve → Follow-Along:**
   - Opens Scanner via `Scan Cube`; verifies `Mirror ON` defaults (`scaleX(-1)`, `→` Coach arrow, mirrored edge bars) and toggling `Mirror OFF` switches atomically (`scaleX(1)`, `←`).
   - Drives 6 synthetic WCA faces through auto-capture; verifies camera tracks stop immediately on State 3 entry, isolated `ScannerCubePreview` renders WebGL cleanly, Master-Detail 2D Net has physical `>= 48px` targets (`>= 64px` face buttons, `52px` cell buttons), Colorblind AAA micro-pill toggle persists, and `Standard WCA` badge + `'wca'` toggle default cleanly.
   - Performs a tap-to-fix edit + revert, clicks `Apply & Solve`, verifies Studio 3D cube solves via Fast solver, enters `Follow Along` mode (verifying front-isometric camera lock `[3.4, 2.8, 5.4]` & active-slice highlight), and steps forward/replay/back to solved.
2. **Desktop (`1440×900`, Light) — Japanese Scheme Full 6-Face Scan & Palette Toggle:**
   - Drives 6 synthetic Japanese-scheme faces (`R U'`); verifies tertiary `Japanese Scheme` chip, auto-selected `Scanned` toggle, `1.5px --color-outline` White swatch border, and Studio handoff syncing `CubieMesh` + `ManualTurningPad` + 1-click `Scanned | Standard WCA` toggle.
3. **Mobile Portrait (`390×844` & Narrow `360×740`, Dark) — Rear-Camera Unmirrored Scan, State 3 `2D Editor | 3D Preview` Switch & Manual Painter Fallback:**
   - Verifies full-bleed `100dvh` rear-camera layout (`mirrorPreview: false`, `←` Coach arrow), zero horizontal overflow at both `390px` and `360px` widths, `>= 48px` touch targets, State 3 `2D Editor | 3D Preview` segmented switch, and `NotAllowedError` permission-denied recovery into **Manual 6-Face Color Painter** painting a valid 6-move cube and solving in Studio.
4. **Mobile Landscape (`844×390`, `max-height: 500px`, Dark) — Short-Landscape Rail & Follow-Along:**
   - Verifies 60%/40% viewfinder + Turn-Coach rail, reticle `min(62dvh, 260px)`, `--header-safe-top: 64px`, State 3 56%/44% 2-column layout, zero vertical clipping, and Follow-Along overlay framing.
5. **Production Subpath Preview (`VITE_BASE_PATH=/turn_twenty/ pnpm build && pnpm preview`):**
   - Confirms `0` console errors, `0` page errors, `0` WebGL errors, `crossOriginIsolated === true`, and Scanner + Manual Painter operational under `/turn_twenty/`.

---

## 4. Complete Atomic Commit Stack (`V2-01`–`V2-16` across `V2-M0`..`V2-M4`)

> **Abstract Tier Policy (Derived Deterministically via `resolve-model.mjs`):**
> - **`S1` Plan (readonly):** `deep` tier.
> - **`S2` Locked Tests (`mode_b_tdd`, write):** `deep` tier when `work_class === "wait"` or `review_class === "critical"`; `balanced` tier when `standard`.
> - **`S3` Implement (write):** `balanced` tier (`fast` tier permitted only on `proceed_economy` + `standard` under `--tier economy`).
> - **`S4b` Independent Review (readonly, independent line):** `deep` tier.
> - **Locked-Test (`S2`) Hygiene (Mandatory across every TDD commit):** Zero `.skip`/`.only`/`.todo`/`skipIf`; zero `any` or unsafe casts; deterministic seeded PRNGs & injected clocks; normalize `-0` before `toEqual`; never use `.not.toBe` or deep-diff matchers on multi-MB `TypedArray`s; **never** mount a WebGL `<Canvas>` in `jsdom`; test real behavior rather than trivial mock pass-throughs; pass `eslint . --max-warnings 0`.
> - **Acyclic DAG Guarantee:** Every commit below imports ONLY from files created in the same commit or earlier commits (zero forward imports) and passes `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`.

---

### Milestone `V2-M0` — Living Specs, Local Skill, DAG & Eval Registration (`V2-01`–`V2-03`)

#### `V2-01` — `docs(docs): add v2 camera scanner specs mocks and eval docs`
- **Milestone:** `V2-M0` | **Mode:** `orchestrated` (`mode_a`) | **`pre_hook`:** `"stage_v2_inputs"` | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed_economy` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S3`: `balanced` (`fast` with `--tier economy`) · `S4b`: `deep`
- **Skills Applied:** *(pre-skill docs staging)*
- **Files (7 total — `<= 10`):**
  - Create: `docs/V2_SCANNER_UI_SPEC.md`, `docs/V2_SCANNER_CV_SPEC.md`, `docs/V2_IMPLEMENTATION_PLAN.md`, `docs/assets/v2_scanner_desktop_dark.png`, `docs/assets/v2_scanner_desktop_light.png`, `docs/assets/v2_scanner_mobile_portrait.png`
  - Modify: `docs/EVALS.md`
- **Acceptance Criteria:**
  - Copies all 6 sanitized spec/PNG inputs from gitignored `.orchestrator/v2-inputs/` into `docs/` and documents the 6th progressive eval suite (`v2-scanner`) in `docs/EVALS.md`.
  - All 3 living specs and 3 PNG mocks contain zero private paths, zero private URLs, zero internal model codenames, and zero PNG text/EXIF metadata chunks; all relative links resolve cleanly.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-02` — `chore(tooling): add v2 scanner skill dag rules and config`
- **Milestone:** `V2-M0` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `true` (`AGENTS.md`, `.agents/skills/**`, `orchestrator.config.json`)
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`
- **Files (5 total — `<= 10`):**
  - Create: `.agents/skills/turn20-camera-scanner/SKILL.md`
  - Modify: `AGENTS.md`, `orchestrator.config.json`, `scripts/check-layer-boundaries.mjs`, `tests/layer-boundaries.test.ts`
- **Locked TDD (`S2` — `tests/layer-boundaries.test.ts`):**
  - Validates all 5 repo-local skills (adding `turn20-camera-scanner`: `name === folderName`, `description <= 220`, body `<= 150` lines), verifies all `docs/V2_*` links referenced by `AGENTS.md` exist on disk, and validates updated `orchestrator.config.json` (`scanner` scope, `src/scanner/**` policies).
  - Fixture tests for `scripts/check-layer-boundaries.mjs`: (1) allows valid `scanner-pure`, `scanner-runtime`, and `ui -> src/scanner` barrel/types imports, (2) rejects `scanner-pure` referencing `window`, `document`, `Worker`, `navigator`, `MediaStream`, `OffscreenCanvas`, or `src/scanner/cameraSession`, (3) rejects `scanner-runtime` referencing `document`, `react`, `three`, `src/solvers/**`, `src/playback/**`, `src/scene/**`, `src/ui/**`, (4) rejects `src/ui/**` deep-importing `src/scanner/colorMath` (`forbidden-deep-scanner-import:ui`), (5) rejects `src/scene/**` or `src/solvers/**` importing `src/scanner/**`.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-03` — `feat(evals): register pending v2 scanner suite in eval harness`
- **Milestone:** `V2-M0` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `vite`, `turn20-camera-scanner`
- **Files (5 total — `<= 10`):**
  - Modify: `evals/types.ts`, `evals/registry.ts`, `tests/eval-harness.test.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Locked TDD (`S2` — `tests/eval-harness.test.ts`):**
  - Asserts `EVAL_SUITES` has length 6 with `v2-scanner` (`milestone: 'V2'`, exact thresholds from §3.1), `computeMilestone` ranks `V2` above `M5`, and `pnpm run eval` writes valid 6-suite scorecards (`5 passed, 1 pending, 0 failed`, `overall_status: "IN_PROGRESS"`, exit code `0`).
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`

---

### Milestone `V2-M1` — Pure-TS CV Engine, Color Science, Balanced Assignment, Palette, Parity & Synthetic Eval (`V2-04`–`V2-08`, `checkpoint: true`)

#### `V2-04` — `feat(scanner): add palette core types scanner contracts and color math`
- **Milestone:** `V2-M1` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `wait` | `review_class`: `critical`
- **Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `turn20-cube-core`, `turn20-camera-scanner`
- **Files (5 total — `<= 10`):**
  - Modify: `src/core/types.ts`, `src/core/index.ts`
  - Create: `src/scanner/types.ts`, `src/scanner/colorMath.ts`, `tests/scanner-color-math.test.ts`
- **Locked TDD (`S2` — `tests/scanner-color-math.test.ts`):**
  - Defines all 24 canonical `docs/V2_SCANNER_CV_SPEC.md` §3.2 contract symbols in `src/scanner/types.ts` (`SCANNER_THRESHOLDS`, `SCAN_ORDER`, `ScanFace`, `NineTuple`, `ScannerEngineKind`, `QuarterTurnRotation`, `NormalizedPoint`, `DetectedQuad`, `LabColor`, `XyzColor`, `CellSample`, `FrameExtractionResult`, `ScannerEngine`, `DuplicateFaceWarning`, `LiveScanFrameFeedback`, `LockedFaceSample`, `ScannerWarningCode`, `ScannerWarning`, `WcaOrientationRotation`, `PaletteAnalysis`, `ClassificationResult`, `ScannerStudioHandoff`, `ScannerWorkerRequest`, `ScannerWorkerResponse`) **plus** canonical `CameraErrorCode`.
  - Verifies `SCAN_ORDER`, `SCANNER_THRESHOLDS` exact constants, `WCA_STICKER_COLORS` conforms to `FaceColorPalette`.
  - Verifies `colorMath.ts`: sRGB↔Linear↔XYZ↔CIELAB roundtrips (`< 1e-4`), `SRGB_TO_LINEAR_LUT` exactness vs. IEC 61966-2-1 formula, >= 10 Sharma-Wu-Dalal (2005) Table 1 CIEDE2000 reference pairs within `1e-4` (including `C1' = 0` achromatic and `180°` hue-wrap pairs with zero `NaN`), `k_L = 1.5` shadow weighting behavior, `adaptXyzBradford` identity on `W_D65 -> W_D65` and tungsten `2700K` white recovery, and `estimateSceneWhitePoint` Planckian envelope clamp for both white-present and all-chromatic cubes.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-05` — `feat(scanner): implement orientation geometry roi sampler and stability`
- **Milestone:** `V2-M1` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `wait` | `review_class`: `critical`
- **Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `turn20-cube-core`, `turn20-camera-scanner`
- **Files (5 total — `<= 10`):**
  - Create: `src/scanner/orientation.ts`, `src/scanner/sampler.ts`, `src/scanner/stability.ts`, `tests/scanner-orientation.test.ts`, `tests/scanner-sampler-stability.test.ts`
- **Locked TDD (`S2`):**
  - `tests/scanner-orientation.test.ts`: proves `mapReticleCellToFaceletIndex` matches `FACE_OFFSET`, `CORNER_FACELETS`, and `EDGE_FACELETS` for all 6 faces at `reticleRotationCW = 0` and proves exact inverse-rotation recovery for `U` tilted from `L` (`reticleRotationCW = 3`) and `D` flipped from `U` (`reticleRotationCW = 1`); verifies `getFaceNeighborHints(face, mirrored)` returns exact Top/Bottom/Left/Right neighbor faces (swapping Left/Right when `mirrored === true`); proves all 24 `SO(3)` rotations preserve solvability via `validateFacelets`, `flipFaceletsHorizontally` / `unflipMirroredFaces` behaves deterministically, and `buildScannerStudioHandoff` rotates **both** `facelets` and `scannedPalette` together while preserving `userPaletteMode` verbatim.
  - `tests/scanner-sampler-stability.test.ts`: tests `sampler.ts` on synthetic `216×216` RGBA buffers proving `INNER_ROI_RATIO = 0.44` ignores `#181A1F` bevel seams, adaptive glare mask flags saturated spots on chromatic stickers without falsely masking clean White stickers, inner-60% trimmed mean ignores a `20%` dark center logo on White, and `meanLStar` distinguishes normal Blue (`L* ≈ 37`) from low light (`< 22`). Tests `stability.ts` with deterministic injected timestamps proving 350 ms / `>= 4` frames lock, temporal XYZ averaging, glare-pause reset, `900 ms` / motion cooldown debounce, and `DUPLICATE_CENTER_DELTA_E = 10.0` warning.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-06` — `feat(scanner): implement hungarian palette detector and parity fixer`
- **Milestone:** `V2-M1` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `wait` | `review_class`: `critical`
- **Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `turn20-cube-core`, `turn20-camera-scanner`
- **Files (6 total — `<= 10`):**
  - Create: `src/scanner/hungarian.ts`, `src/scanner/palette.ts`, `src/scanner/parityFixer.ts`, `src/scanner/classifier.ts`, `tests/scanner-hungarian-palette.test.ts`, `tests/scanner-classifier-parity.test.ts`
- **Locked TDD (`S2`):**
  - `tests/scanner-hungarian-palette.test.ts`: verifies exact global optimality of `solveLinearAssignment` on $6 \times 6$ and $48 \times 48$ matrices (vs. brute-force on small $N$ and complementary slackness / dual feasibility on $N = 48$), deterministic tie-breaking, and `< 5 ms` execution; verifies 3-Gate WCA detector (`detectColorScheme`) and Manual Painter helper (`analyzeManualPalette`) separate Standard WCA across all 24 `SO(3)` orientations (`isStandardWca: true`, `'wca'`), Japanese scheme (`isStandardWca: false`, `'scanned'`, `'Japanese Scheme'`), pastel/arbitrary custom cubes (`'Custom Palette'`), and mirrored chirality (`det = -1` rejected); verifies studio-normalized `scannedPalette` satisfies pairwise `ΔE2000 >= 14` and valid `#RRGGBB` hexes.
  - `tests/scanner-classifier-parity.test.ts`: proves `classifyCube` NEVER emits `INVALID_COLOR_COUNTS` even under extreme noise; proves Stage 0 recovers single- and two-face `U`/`D` rotations including OLL/Superflip parity cases AND refuses ambiguous symmetric ties (e.g., Checkerboard); proves Stage 1 recovers minimum-cost 2-swaps (`ΔC <= 45`) and Stage 2 recovers 3-cycles & disjoint double 2-swaps (`ΔC <= 55`, `< 5 ms`); proves `mirroredStreamSuspected` triggers on horizontally mirrored raw inputs; verifies `perStickerConfidence`, `perStickerMargin`, `lowConfidenceIndices`, and `parityAdjustedIndices`.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-07` — `feat(scanner): add pure-ts engine worker client and camera session`
- **Milestone:** `V2-M1` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `critical`
- **Tiers:** `S1`: `deep` · `S2`: `deep` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `turn20-camera-scanner`
- **Files (6 total — `<= 10`):**
  - Create: `src/scanner/engine.ts`, `src/scanner/scanner.worker.ts`, `src/scanner/workerClient.ts`, `src/scanner/cameraSession.ts`, `src/scanner/index.ts`, `tests/scanner-runtime.test.ts`
- **Exact `src/scanner/index.ts` Barrel Export Surface:**
  - **Runtime classes:** `PureTsScannerEngine`, `ScannerWorkerClient`, `CameraSession`.
  - **Constants & Types:** `SCAN_ORDER`, `SCANNER_THRESHOLDS`, `CameraErrorCode`, plus all 24 canonical types from `src/scanner/types.ts`.
  - **Pure Helpers Required by UI & Evals:** `mapReticleCellToFaceletIndex`, `getFaceNeighborHints`, `canonicalizeWcaFacelets`, `rotatePalette`, `buildScannerStudioHandoff`, `flipFaceletsHorizontally`, `unflipLockedFacesHorizontally`, `classifyCube`, `detectColorScheme`, `analyzeManualPalette`.
- **Locked TDD (`S2` — `tests/scanner-runtime.test.ts`):**
  - Locks an explicit barrel-export contract test asserting every listed runtime export is defined on `src/scanner/index.ts`.
  - Tests `PureTsScannerEngine` end-to-end RGBA extraction matching `ScannerEngine` contract.
  - Tests `ScannerWorkerClient` with a deterministic mock `Worker` verifying `INIT`, zero-copy transferable `ANALYZE_FRAME`, `LOCK_FACE`, `RESET_STABILITY`, `CLASSIFY_CUBE`, `DISPOSE`, stale-request suppression, and clean `terminate()` on dispose.
  - Tests `CameraSession` with injected mock `mediaDevices` & canvas factory (zero `document` global): verifies `isSecureContext` rejection (`INSECURE_CONTEXT`), `NotAllowedError` → `PERMISSION_DENIED`, `NotFoundError` → `NO_CAMERA`, `NotReadableError` → `CAMERA_IN_USE`, `OverconstrainedError` silent fallback retry `{ video: true, audio: false }`, post-grant `enumerateDevices()`, defensive `getCapabilities().torch` probing + `applyConstraints` error isolation, `track.onended` → `TRACK_ENDED`, and unconditional `track.stop()` on stop/dispose.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-08` — `feat(evals): add 628-trial synthetic lighting v2 scanner eval suite`
- **Milestone:** `V2-M1` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `turn20-camera-scanner`
- **Files (5 total — `<= 10`):**
  - Create: `evals/v2-scanner.eval.ts`, `tests/eval-v2-scanner.test.ts`
  - Modify: `evals/registry.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Locked TDD (`S2` — `tests/eval-v2-scanner.test.ts`):**
  - Runs Stage 1 `runV2ScannerEval` deterministically and verifies all 10 scenarios (628 trials total) meet §3.2 thresholds (`>= 99%` clean WCA, `>= 98%` 2700K/8000K/matte/Japanese, `>= 95%` harsh glare/shadow, `>= 96%` pastel/custom & Stage 0 `U/D` rotation, `100%` 24-orientation WCA canonicalization, `0` `INVALID_COLOR_COUNTS`, latency budgets met), records `metrics.browser_e2e_stage === 'pending_v2_m4'`, and verifies repeatability across two runs with the fixed seed.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
- **Milestone `V2-M1` Exit Checkpoint (`S6a` + Blind `S6b`):** Cumulative audit across `V2-04`–`V2-08` before starting `V2-M2`.

---

### Milestone `V2-M2` — Zero-Leak 3D Palette Sync, Follow-Along Camera Lock, Isolated `ScannerCubePreview` & Studio State Wiring (`V2-09`–`V2-11`, `checkpoint: true`)

#### `V2-09` — `feat(scene): add zero-leak palette sync and follow-along camera lock`
- **Milestone:** `V2-M2` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `r3f-threejs`, `react-best-practices`, `typescript-strict`, `vitest-4`, `turn20-r3f-cube-playback`, `turn20-camera-scanner`
- **Files (6 total — `<= 10`):**
  - Modify: `src/scene/materials.ts`, `src/scene/viewportConfig.ts`, `src/scene/PivotAnimator.tsx`, `src/scene/CubeViewport.tsx`, `src/scene/index.ts`
  - Create: `tests/scene-palette-follow-along.test.ts`
- **Locked TDD (`S2` — `tests/scene-palette-follow-along.test.ts`, Node environment — zero WebGL `<Canvas>` in `jsdom`):**
  - Verifies `applyPaletteToResourceBundle` updates all 6 `stickerMaterials[face].color` uniforms in place without allocating new materials or touching `bodyMaterial` / geometries.
  - Verifies `FOLLOW_ALONG_CAMERA_POSITION` equals `[3.4, 2.8, 5.4]` and active-slice highlight placement helper maps all 6 faces (`U/R/F/D/L/B`) onto exact outward face planes with zero `defaultCubieResourcePool` leaks.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-10` — `feat(scene): add isolated scanner 3d preview and update scene mocks`
- **Milestone:** `V2-M2` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `r3f-threejs`, `react-best-practices`, `typescript-strict`, `vitest-4`, `turn20-r3f-cube-playback`, `turn20-camera-scanner`
- **Files (6 total — `<= 10`):**
  - Create: `src/scene/ScannerCubePreview.tsx`, `tests/scene-scanner-preview.test.ts`
  - Modify: `src/scene/index.ts`, `tests/app-integration.test.tsx`, `tests/ui-a11y-layout.test.tsx`, `tests/ui-mobile-focus.test.tsx`
- **Locked TDD (`S2` — `tests/scene-scanner-preview.test.ts`, Node environment — zero WebGL `<Canvas>` in `jsdom`):**
  - Verifies `buildScannerPreviewStickerSlots()` generates exact 54 slots matching `FACE_OFFSET` and `CORNER_FACELETS`/`EDGE_FACELETS` positions & normals for every `(row, col)` across all 6 faces, handles `null` facelets via neutral material key without calling `fromFacelets()`, maps face clicks cleanly to `onSelectFace`, and isolated preview bundle creation/disposal leaves `getDefaultCubieResourcePool().getRefCount()` and `getDisposalCount()` completely untouched.
  - Updates the `vi.mock('../src/scene')` factories in `tests/app-integration.test.tsx`, `tests/ui-a11y-layout.test.tsx`, and `tests/ui-mobile-focus.test.tsx` to also export a lightweight DOM mock `ScannerCubePreview` (`data-testid="mock-scanner-cube-preview"`) and accept optional V2 `CubeViewportProps`, preserving 100% of existing V1 assertions.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-11` — `feat(ui): add scanner tokens palette state handoff and swatch sync`
- **Milestone:** `V2-M2` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed_economy` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` (`fast` with `--tier economy`) · `S4b`: `deep`
- **Skills Applied:** `tailwind-v4`, `react-best-practices`, `web-design-guidelines`, `typescript-strict`, `vitest-4`, `turn20-studio-ui-verification`, `turn20-camera-scanner`
- **Files (8 total — `<= 10`):**
  - Modify: `src/index.css`, `src/ui/useStudioState.ts`, `src/ui/ManualTurningPad.tsx`, `src/ui/ControlDock.tsx`, `src/ui/ScrambleSplitButton.tsx`, `src/ui/StageActionBar.tsx`, `src/ui/index.ts`
  - Create: `tests/ui-scanner-studio-state.test.tsx`
- **Exact `StudioState` V2 Contract & Non-Breaking Optional Prop Rules:**
  - `useStudioState.ts` exposes: `paletteMode`, `scannedPalette`, `isStandardWcaCube`, `activePalette`, `isPhysicalScanLoaded` (set `true` on `applyScannedCube`, cleared `false` on `scrambleRandom`, `scrambleEasy`, `loadClassicPreset`, `applyCustomInput`, `resetToSolved`), `scannerOpen`, `setScannerOpen`, `followAlongOpen`, `setFollowAlongOpen`, `applyScannedCube(handoff: ScannerStudioHandoff)`, `setPaletteMode`, `togglePaletteMode`.
  - Sets `modalOpen: customDialogOpen || scannerOpen || followAlongOpen` in `keyboardContextRef` AND handles `scannerOpen` / `followAlongOpen` at the **top** of `useStudioState`'s `case 'escape':` branch before `customDialogOpen`/`tourOpen`.
  - **Strictly Optional V2 Props (Zero V1 Regression):** All new V2 props on `ManualTurningPadProps`, `ControlDockProps`, `ScrambleSplitButtonProps`, and `StageActionBarProps` MUST be optional (`?: ... | undefined`) and MUST render their new CTA / `menuitem` / palette toggle ONLY when provided — specifically, `ScrambleSplitButton` renders `"Scan Physical Cube…"` ONLY when `onOpenScanner !== undefined` (preserving `tests/ui-stage-actions.test.tsx`'s `toHaveLength(6)`!).
- **Locked TDD (`S2` — `tests/ui-scanner-studio-state.test.tsx`, `// @vitest-environment jsdom`):**
  - Verifies `src/index.css` declares all 6 minimal scanner overlay/reticle/colorblind tokens (`--color-video-scrim`, `--color-video-on-scrim`, `--color-reticle-outer`, `--color-reticle-inner`, `--color-label-pill-bg`, `--color-label-pill-fg`).
  - Verifies `useStudioState` reactive palette slice, `isPhysicalScanLoaded` lifecycle (set on `applyScannedCube`, cleared on every scramble/preset/custom/reset), `applyScannedCube` validation + `setScramble` + verbatim `paletteMode` preservation + `autoSolve` trigger, top-priority `Escape` closing `scannerOpen`/`followAlongOpen`, and global keyboard shortcut suppression when either is open.
  - Verifies `ManualTurningPad` renders custom `palette` swatches, `ControlDock` renders `Scan Cube` & `Scanned | Standard WCA` toggle when props are supplied, `ScrambleSplitButton` omits vs. renders `"Scan Physical Cube…"` based on `onOpenScanner`, and `StageActionBar` omits vs. renders tonal `Scan Cube` capsule (`>= 48px`) based on `onOpenScanner`.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`
- **Milestone `V2-M2` Exit Checkpoint (`S6a` + Blind `S6b`):** Cumulative audit across `V2-09`–`V2-11` before starting `V2-M3`.

---

### Milestone `V2-M3` — Complete 5-State Scanner UI, Master-Detail 2D Net, Manual Painter & Follow-Along Mode (`V2-12`–`V2-14`, `checkpoint: true`)

#### `V2-12` — `feat(ui): build scanner viewfinder reticle and orientation coach`
- **Milestone:** `V2-M3` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed_economy` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` (`fast` with `--tier economy`) · `S4b`: `deep`
- **Skills Applied:** `tailwind-v4`, `react-best-practices`, `web-design-guidelines`, `typescript-strict`, `vitest-4`, `turn20-studio-ui-verification`, `turn20-camera-scanner`
- **Files (6 total — `<= 10`):**
  - Create: `src/ui/scanner/types.ts` (re-exports `CameraErrorCode` from `../../scanner/types`, defines `ScannerStage` & `STORAGE_KEY_COLORBLIND_LABELS`), `src/ui/scanner/ScannerPermissionsView.tsx`, `src/ui/scanner/ScannerReticleOverlay.tsx`, `src/ui/scanner/OrientationCoachCard.tsx`, `src/ui/scanner/ScannerGuidedView.tsx`, `tests/ui-scanner-guided.test.tsx`
- **Locked TDD (`S2` — `tests/ui-scanner-guided.test.tsx`, `// @vitest-environment jsdom`):**
  - Tests all 6 `CameraErrorCode` fallback views (`PERMISSION_DENIED`, `NO_CAMERA`, `CAMERA_IN_USE`, `OVERCONSTRAINED`, `INSECURE_CONTEXT`, `TRACK_ENDED` preserving captured face count), State 1 `M` shortcut to Manual Painter, and Plain-English vs. Dev Mode telemetry in States 1–2 (`DOMException.name`, resolution/FPS, `stabilityProgress`, `maxCellGlareRatio`, `meanLStar`, facelet range, duplicate-center `deltaE`).
  - Tests `<video>` renders `playsInline`, `muted`, `autoPlay`, and `scaleX(-1)` strictly when `mirrorPreview === true`.
  - Tests `ScannerReticleOverlay` mirrors preview dots (`displayCol = 2 - rawCol`) and swaps Left/Right edge-neighbor hint bars when `mirrorPreview === true` while keeping unmirrored mapping when `false`; renders glare (`> 0.20`), severe glare (`> 0.45`), low-light (`meanLStar < 22`), and duplicate-center warning pills without overlapping the top bar; applies `prefers-reduced-motion` stepped stability ring / flash suppression.
  - Tests `OrientationCoachCard` renders `→` + `"left-hand side"` copy when `mirrorPreview === true` and `←` + `"Rotate cube 90° left"` when `false`; hides Torch button when `torchSupported === false`; supports `Space`/`Enter`/`Backspace`/`C`/`M`/`F` shortcuts; includes Desktop, Tablet, Mobile Portrait (`390px`/`360px`), and Mobile Landscape (`max-height: 500px`, 60%/40% rail, reticle `min(62dvh, 260px)`) responsive layout classes.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-13` — `feat(ui): build master-detail 2d net manual painter and verify editor`
- **Milestone:** `V2-M3` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed_economy` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` (`fast` with `--tier economy`) · `S4b`: `deep`
- **Skills Applied:** `tailwind-v4`, `react-best-practices`, `web-design-guidelines`, `typescript-strict`, `vitest-4`, `turn20-studio-ui-verification`, `turn20-camera-scanner`
- **Files (4 total — `<= 10`):**
  - Create: `src/ui/scanner/MasterDetailNetEditor.tsx`, `src/ui/scanner/ScannerManualPainterView.tsx`, `src/ui/scanner/ScannerVerifyView.tsx`, `tests/ui-scanner-verify.test.tsx`
- **Locked TDD (`S2` — `tests/ui-scanner-verify.test.tsx`, `// @vitest-environment jsdom` — mocks `../src/scene` exporting `ScannerCubePreview`, never mounting WebGL `<Canvas>`):**
  - Verifies Master Overview renders 6 whole-face buttons (`>= 64px` classes) and Detail Editor renders 9 sticker buttons (`52px×52px`, zero `.hit-target-48` sibling overlap) with locked center anchor hint, dashed `"Check"` callouts for `lowConfidenceIndices`, double-ring `"Auto-checked"` badges for `parityAdjustedIndices`, and WCAG AAA micro-pill Colorblind Labels persisted in `turn20_colorblind_labels`.
  - Verifies `ScannerManualPainterView` starts with 6 centers + 48 unpainted slots, supports WCA / Japanese / Custom center presets, updates live remaining-count chips (`9/9 ✓`, over-count error), wires `Clear Unpainted`, `Fill Solved`, and `Switch to Camera`, and advances to Verify when all 54 stickers are filled.
  - Verifies `ScannerVerifyView` renders `Standard WCA` / `Japanese Scheme` / `Custom Palette` tertiary badge, initializes `Scanned | Standard WCA` from `defaultPaletteMode`, displays all 8 `ValidationResult.code` plain-English + Dev Mode recovery banners, wires `"Rescan Face"` jumping to the chosen face in State 2, surfaces `mirroredStreamSuspected` 1-tap unflip action using `unflipLockedFacesHorizontally` from `src/scanner`, exposes the mobile `2D Editor | 3D Preview` segmented switch + responsive Tablet / Mobile Landscape 56%/44% layout, supports all State 3/4 keyboard shortcuts (`U/R/F/D/L/B` select face, Arrow keys navigate 9 cells, `1–6` assign swatch, `C` colorblind labels, `P` toggle Scanned/WCA, `Enter` Apply & Solve, State 4 `Escape` returning focus to first invalid sticker), and calls `buildScannerStudioHandoff` preserving user palette toggle.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`

#### `V2-14` — `feat(ui): wire scanner modal follow-along mode and app integration`
- **Milestone:** `V2-M3` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed_economy` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` (`fast` with `--tier economy`) · `S4b`: `deep`
- **Skills Applied:** `tailwind-v4`, `react-best-practices`, `web-design-guidelines`, `typescript-strict`, `vitest-4`, `turn20-studio-ui-verification`, `turn20-camera-scanner`
- **Files (8 total — `<= 10`):**
  - Create: `src/ui/scanner/CameraScannerModal.tsx`, `src/ui/scanner/FollowAlongOverlay.tsx`, `src/ui/scanner/index.ts`, `tests/ui-scanner-modal-follow-along.test.tsx`
  - Modify: `src/ui/SimulationToolbar.tsx`, `src/ui/StatusBanner.tsx`, `src/ui/index.ts`, `src/App.tsx`
- **Non-Breaking Optional Prop & Integration Rules:**
  - `StatusBannerProps` adds optional `readonly onFollowAlong?: (() => void) | undefined`; renders the `"Follow Along"` button on `solution-ready` ONLY when `onFollowAlong !== undefined` (preserving `tests/ui-header-banner.test.tsx`'s `toHaveLength(2)`!).
  - `SimulationToolbarProps` adds optional `readonly onFollowAlong?: (() => void) | undefined`; renders `"Follow Along"` **outside** `role="group" aria-label="Playback transport"`, ONLY when `onFollowAlong !== undefined`, with `min-h-12` and `disabled={isSolving}` (preserving `tests/ui-playback-bar.test.tsx`'s `T9`!).
  - `App.tsx` passes `palette={studio.activePalette}`, `cameraLockMode={studio.followAlongOpen ? 'follow-along' : 'free'}`, and `highlightedFace={followAlongActiveFace}` to `<CubeViewport />`; forwards `studio.scannerOpen || studio.followAlongOpen` into the `overlayOpen` tap-to-focus guard; wires `onOpenScanner` to `<StageActionBar />` & `<ControlDock />`; wires `onFollowAlong` to `<SimulationToolbar />` & `<StatusBanner />`; mounts `<CameraScannerModal />` and `<FollowAlongOverlay />`.
- **Locked TDD (`S2` — `tests/ui-scanner-modal-follow-along.test.tsx`, `// @vitest-environment jsdom` — mocks `../src/scene` exporting `CubeViewport` & `ScannerCubePreview`):**
  - Tests `CameraScannerModal` `role="dialog" aria-modal="true"` focus trap + trigger focus restoration, immediate `track.stop()` on entering State 3 / Manual Painter / close / `Escape` / unmount / `visibilitychange === 'hidden'` (+ `"Resume Camera"` prompt), `"Rescan Face"` jump to chosen face in State 2, and end-to-end State 1→2→3→4 handoff into `App` Studio state.
  - Tests `FollowAlongOverlay` holding-orientation Front/Top swatch lock banner matching `activePalette`, `Next Move →` / `← Back` / `Replay` synced to `PlaybackController`, `Auto-Pace` (`2.5 s / 4 s / 6 s`) with fake timers, opt-in `Voice` hidden when `speechSynthesis` is absent, `Space`/`ArrowRight`/`ArrowLeft`/`R`/`A`/`V`/`Escape` shortcuts, and `CubeViewport` receiving `cameraLockMode="follow-along"` + active `highlightedFace`.
  - Tests `App.tsx` opens Scanner from `StageActionBar` & `ControlDock`, opens Follow-Along from `SimulationToolbar` & `StatusBanner`, and suppresses both global cube keys and tap-to-focus while either overlay is open.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers`
- **Milestone `V2-M3` Exit Checkpoint (`S6a` + Blind `S6b`):** Cumulative audit across `V2-12`–`V2-14` before starting `V2-M4`.

---

### Milestone `V2-M4` — Live Browser Synthetic-Stream E2E Verification, Scorecard & Release Docs (`V2-15`–`V2-16`, `checkpoint: true`)

#### `V2-15` — `feat(evals): add browser e2e synthetic media stream scanner verification`
- **Milestone:** `V2-M4` | **Mode:** `orchestrated` (`mode_b_tdd`) | **`pre_hook`:** `"browser_e2e"` | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S2`: `balanced` · `S3`: `balanced` · `S4b`: `deep`
- **Skills Applied:** `typescript-strict`, `vitest-4`, `turn20-studio-ui-verification`, `turn20-camera-scanner`
- **Files (9 total — `<= 10`):**
  - Create: `evals/v2-e2e-results.json`, `docs/eval-results/screenshots/v2-scanner-desktop-dark.png`, `docs/eval-results/screenshots/v2-scanner-desktop-light-japanese.png`, `docs/eval-results/screenshots/v2-scanner-mobile-portrait-dark.png`, `docs/eval-results/screenshots/v2-scanner-mobile-landscape-follow-along.png`
  - Modify: `evals/v2-scanner.eval.ts`, `tests/eval-v2-scanner.test.ts`, `docs/eval-results/latest.json`, `docs/eval-results/EVAL_REPORT.md`
- **Pre-Hook Staging Contract:** Parent `pre_hook: "browser_e2e"` writes all raw evidence and metadata-stripped screenshots into gitignored `.orchestrator/pre-hooks/V2-15/`; `V2-15`'s `S3` builder copies them into `evals/v2-e2e-results.json` and `docs/eval-results/screenshots/v2-*.png` so `S0` preflight and `S4a` scopeGate stay 100% clean.
- **Locked TDD (`S2` — `tests/eval-v2-scanner.test.ts`):**
  - Upgrades `runV2ScannerEval` to Stage 2: requires and validates `evals/v2-e2e-results.json` schema, host-verified origins, `0` console/page/WebGL errors, valid PNG headers on all 4 committed V2 screenshots, Desktop `1440×900` + Mobile Portrait `390×844` + Narrow `360×740` + Mobile Landscape `844×390` geometry & `>= 48px` targets, State 3 mobile `2D Editor | 3D Preview` switch, WCA + Japanese + Manual Painter + Follow-Along camera-lock + mirror-safe + subpath `/turn_twenty/` checks, records `metrics.browser_e2e_stage === 'verified'`, and includes negative tamper tests (missing screenshot, non-zero console error, failed Japanese toggle) failing cleanly.
  - Running `pnpm run eval` seals **6/6 Eval Suites `PASS`** at milestone `V2`.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`

#### `V2-16` — `docs(docs): finalize v2 camera scanner release docs and scorecard`
- **Milestone:** `V2-M4` | **Mode:** `orchestrated` (`mode_a`) | **`confirm_required`:** `false`
- **Policy (`policy.mjs`):** `work_class`: `proceed_economy` | `review_class`: `standard`
- **Tiers:** `S1`: `deep` · `S3`: `balanced` (`fast` with `--tier economy`) · `S4b`: `deep`
- **Skills Applied:** `turn20-camera-scanner`
- **Files (4 total — `<= 10`):**
  - Modify: `README.md`, `docs/EVALS.md`, `docs/V2_IMPLEMENTATION_PLAN.md`, `docs/HLD.md`
- **Acceptance Criteria:**
  - `README.md`, `docs/EVALS.md`, `docs/HLD.md`, and `docs/V2_IMPLEMENTATION_PLAN.md` accurately reflect the completed V2 Camera Scanner, 6/6 passing eval scorecard, custom/Japanese scheme support, Manual Painter fallback, and Follow-Along mode with zero broken relative links.
- **Verification:** `pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval`
- **Milestone `V2-M4` Final Exit Checkpoint (`S6a` + Blind `S6b` + Public-Release Gate §6):** Final cumulative audit and pre-release hygiene gate before `ready_to_push`.

---

## 5. Machine-Readable `/stack-orchestrator` Stack Plan JSON (`docs/v2-stack-plan.json`)

> **Status Note & Mandatory Branch Setup Before `stack.mjs init`:**
> Commit `V2-01` is already committed on `main`, so the ready-to-execute stack plan at [`docs/v2-stack-plan.json`](v2-stack-plan.json) starts directly at **`V2-02`** through **`V2-16`** (`5` milestones `V2-M0`–`V2-M4`, `15` remaining commits). The full 16-commit reference blueprint (`V2-01`–`V2-16`) is preserved below for provenance.
> Leave V1's existing local `dev-history` branch completely untouched. Create a dedicated local-only V2 audit branch directly off `main` before initializing stack state:
> ```bash
> git switch -c v2-dev-history main
> node <stack-orchestrator>/scripts/stack.mjs init --plan-json docs/v2-stack-plan.json --repo <repo_dir>
> ```
> Execute the remaining 15 commits (`V2-02`–`V2-16`) and `S6a`/`S6b` checkpoints on `v2-dev-history`, seal local completion with `stack.mjs mark-pushed --local-only`, and then squash-merge cleanly onto `main` per §6.

```json
{
  "name": "turn_twenty_v2_camera_scanner",
  "description": "Turn20 V2 100% client-side Camera Rubik's Cube Scanner: pure-TS CV/color engine, custom & Japanese schemes, zero-leak 3D palette sync + Follow-Along camera lock, isolated ScannerCubePreview, 5-state M3 Expressive UI, Manual Painter, 628-trial synthetic eval, and synthetic-stream browser E2E.",
  "metadata": {
    "target_eval_suites": 6,
    "max_files_per_commit": 10,
    "engine": "pure-ts-reticle",
    "audit_branch": "v2-dev-history"
  },
  "milestones": [
    {
      "id": "V2-M0",
      "title": "Living Specs, Local Skill, DAG & Eval Registration",
      "description": "Land sanitized V2 living specs & PNG mocks first, then install turn20-camera-scanner skill, Layer 2b DAG checker rules, updated orchestrator.config.json, and pending v2-scanner eval registration before any feature code.",
      "checkpoint": false
    },
    {
      "id": "V2-M1",
      "title": "Pure-TS CV Engine, Color Science, Balanced Assignment, Palette, Parity & Synthetic Eval",
      "description": "Build src/core palette types, complete Layer 2b src/scanner pure math + runtime/worker shell, and Stage 1 628-trial synthetic-lighting eval suite.",
      "checkpoint": true
    },
    {
      "id": "V2-M2",
      "title": "Zero-Leak 3D Palette Sync, Follow-Along Camera Lock, Isolated ScannerCubePreview & Studio State Wiring",
      "description": "Add in-place CubieResourceBundle palette sync, Follow-Along camera lock & slice highlight, isolated ScannerCubePreview + existing scene mock updates, minimal CSS overlay tokens, and Studio state/entry-point integration.",
      "checkpoint": true
    },
    {
      "id": "V2-M3",
      "title": "Complete 5-State Scanner UI, Master-Detail 2D Net, Manual Painter & Follow-Along Mode",
      "description": "Build all 5 scanner UX states across desktop/tablet/mobile portrait/mobile landscape, mirror-aware coaching, Master-Detail 2D Net, Manual 6-Face Painter, Follow-Along physical solve coach, and App.tsx wiring.",
      "checkpoint": true
    },
    {
      "id": "V2-M4",
      "title": "Browser Synthetic-Stream E2E Verification, 6/6 Scorecard & Release Docs",
      "description": "Run parent-level synthetic MediaStream browser E2E staged in .orchestrator/pre-hooks/V2-15/ across desktop, mobile portrait/narrow/landscape, WCA, Japanese, Manual Painter, Follow-Along, and subpath preview; seal 6/6 scorecard and release docs.",
      "checkpoint": true
    }
  ],
  "commits": [
    {
      "id": "V2-01",
      "milestone": "V2-M0",
      "mode": "orchestrated",
      "pre_hook": "stage_v2_inputs",
      "confirm_required": false,
      "title": "Commit public-clean V2 living specs, reference PNG mocks, and EVALS doc update",
      "summary": "Copy sanitized V2 specs and metadata-stripped PNG mocks from .orchestrator/v2-inputs/ into docs/ and docs/assets/, and document the 6th eval suite in docs/EVALS.md.",
      "subject": "docs(docs): add v2 camera scanner specs mocks and eval docs",
      "prompt": "Execute commit V2-01 per docs/V2_IMPLEMENTATION_PLAN.md §2 and §4 using staged files in .orchestrator/v2-inputs/. Copy .orchestrator/v2-inputs/{V2_SCANNER_UI_SPEC.md,V2_SCANNER_CV_SPEC.md,V2_IMPLEMENTATION_PLAN.md} into docs/ and .orchestrator/v2-inputs/v2_scanner_{desktop_dark,desktop_light,mobile_portrait}.png into docs/assets/ (verifying 100% repo-relative links, zero private paths/URLs/codenames, zero PNG metadata chunks); update docs/EVALS.md to document the 6th progressive eval suite (v2-scanner).",
      "flags": [],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed_economy",
        "review_class": "standard",
        "file_count": 7,
        "files": [
          "docs/V2_SCANNER_UI_SPEC.md",
          "docs/V2_SCANNER_CV_SPEC.md",
          "docs/V2_IMPLEMENTATION_PLAN.md",
          "docs/assets/v2_scanner_desktop_dark.png",
          "docs/assets/v2_scanner_desktop_light.png",
          "docs/assets/v2_scanner_mobile_portrait.png",
          "docs/EVALS.md"
        ]
      }
    },
    {
      "id": "V2-02",
      "milestone": "V2-M0",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": true,
      "title": "Install V2 scanner skill, Layer 2b DAG checker rules, and orchestrator config",
      "summary": "Create .agents/skills/turn20-camera-scanner/SKILL.md, update AGENTS.md and orchestrator.config.json for src/scanner/**, extend scripts/check-layer-boundaries.mjs with scanner-types/scanner-pure/scanner-runtime zones, and lock boundary/skill tests in tests/layer-boundaries.test.ts.",
      "subject": "chore(tooling): add v2 scanner skill dag rules and config",
      "prompt": "Execute commit V2-02 per docs/V2_IMPLEMENTATION_PLAN.md §1.2, §1.4, §2, and §4. Create .agents/skills/turn20-camera-scanner/SKILL.md (<= 150 body lines, description <= 220 chars), update AGENTS.md (linking already-landed docs/V2_* specs) and orchestrator.config.json (adding scanner scope and src/scanner/** wait/critical policies), extend scripts/check-layer-boundaries.mjs for Layer 2b scanner zones and forbidden-deep-scanner-import:ui, and lock positive/negative scanner boundary + 5-skill tests in tests/layer-boundaries.test.ts.",
      "flags": ["--tdd", "--confirm"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "standard",
        "file_count": 5,
        "files": [
          ".agents/skills/turn20-camera-scanner/SKILL.md",
          "AGENTS.md",
          "orchestrator.config.json",
          "scripts/check-layer-boundaries.mjs",
          "tests/layer-boundaries.test.ts"
        ]
      }
    },
    {
      "id": "V2-03",
      "milestone": "V2-M0",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Register pending v2-scanner suite in progressive eval harness",
      "summary": "Extend evals/types.ts and evals/registry.ts with milestone V2 and pending v2-scanner suite, update tests/eval-harness.test.ts for 6 suites, and refresh docs/eval-results/{latest.json,EVAL_REPORT.md}.",
      "subject": "feat(evals): register pending v2 scanner suite in eval harness",
      "prompt": "Execute commit V2-03 per docs/V2_IMPLEMENTATION_PLAN.md §3.1 and §4. Add 'V2' to EvalMilestone/EvalSuiteMilestone and 'v2-scanner' to EvalSuiteId in evals/types.ts; register pending v2-scanner with MILESTONE_RANK.V2 = 6 and exact thresholds in evals/registry.ts; update tests/eval-harness.test.ts for 6 canonical suites; run pnpm run eval to update docs/eval-results/latest.json and docs/eval-results/EVAL_REPORT.md.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "standard",
        "file_count": 5,
        "files": [
          "evals/types.ts",
          "evals/registry.ts",
          "tests/eval-harness.test.ts",
          "docs/eval-results/latest.json",
          "docs/eval-results/EVAL_REPORT.md"
        ]
      }
    },
    {
      "id": "V2-04",
      "milestone": "V2-M1",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Add FaceColorPalette/PaletteMode core types, canonical scanner contracts, and exact color math",
      "summary": "Export FaceColorPalette and PaletteMode from src/core, create canonical src/scanner/types.ts (all 24 CV spec symbols + CameraErrorCode), and implement sRGB/XYZ/CIELAB, Sharma 2005 CIEDE2000, and Planckian-clamped Bradford CAT in src/scanner/colorMath.ts.",
      "subject": "feat(scanner): add palette core types scanner contracts and color math",
      "prompt": "Execute commit V2-04 per docs/V2_SCANNER_CV_SPEC.md §3.2, §4.1-4.3 and docs/V2_IMPLEMENTATION_PLAN.md §4. Add FaceColorPalette and PaletteMode to src/core/types.ts and src/core/index.ts; create src/scanner/types.ts verbatim to the canonical 24-symbol contract (incl. FrameExtractionResult, ScannerEngine, SCANNER_THRESHOLDS) plus CameraErrorCode; implement src/scanner/colorMath.ts with SRGB_TO_LINEAR_LUT, exact CIEDE2000 with zero-chroma guards, Bradford CAT, and Planckian-clamped white-point estimation; lock Sharma 2005 Table 1 and adaptation tests in tests/scanner-color-math.test.ts.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "wait",
        "review_class": "critical",
        "file_count": 5,
        "files": [
          "src/core/types.ts",
          "src/core/index.ts",
          "src/scanner/types.ts",
          "src/scanner/colorMath.ts",
          "tests/scanner-color-math.test.ts"
        ]
      }
    },
    {
      "id": "V2-05",
      "milestone": "V2-M1",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Implement 6-face orientation geometry, glare-safe ROI sampler, and 350 ms stability tracker",
      "summary": "Create pure-TS src/scanner/orientation.ts (SO(3) rotations, neighbor hints, mirror-unflip & buildScannerStudioHandoff), src/scanner/sampler.ts (44% inner ROI, glare/logo rejection, trimmed-mean Lab/XYZ), and src/scanner/stability.ts (350 ms temporal average, 900 ms cooldown, duplicate-center guard).",
      "subject": "feat(scanner): implement orientation geometry roi sampler and stability",
      "prompt": "Execute commit V2-05 per docs/V2_SCANNER_CV_SPEC.md §1-2, §5.3 and docs/V2_IMPLEMENTATION_PLAN.md §4. Implement src/scanner/orientation.ts (incl. mapReticleCellToFaceletIndex, getFaceNeighborHints, flipFaceletsHorizontally, unflipLockedFacesHorizontally, buildScannerStudioHandoff), src/scanner/sampler.ts, and src/scanner/stability.ts strictly inside the scanner-pure zone (zero DOM/Worker/browser globals) with locked TDD tests in tests/scanner-orientation.test.ts and tests/scanner-sampler-stability.test.ts.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "wait",
        "review_class": "critical",
        "file_count": 5,
        "files": [
          "src/scanner/orientation.ts",
          "src/scanner/sampler.ts",
          "src/scanner/stability.ts",
          "tests/scanner-orientation.test.ts",
          "tests/scanner-sampler-stability.test.ts"
        ]
      }
    },
    {
      "id": "V2-06",
      "milestone": "V2-M1",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Implement exact Hungarian solver, 3-gate WCA/custom palette detector, and Stage 0/1/2 parity fixer",
      "summary": "Create src/scanner/hungarian.ts (6x6 & 48x48 linear assignment), src/scanner/palette.ts (3-gate WCA vs Japanese vs Custom + analyzeManualPalette + studio gamut polish), src/scanner/parityFixer.ts (Stage 0 U/D rotation + Stage 1/2 swaps < 5 ms + mirrored-stream diagnostic), and src/scanner/classifier.ts.",
      "subject": "feat(scanner): implement hungarian palette detector and parity fixer",
      "prompt": "Execute commit V2-06 per docs/V2_SCANNER_CV_SPEC.md §4.4-6.2 and docs/V2_IMPLEMENTATION_PLAN.md §4. Implement src/scanner/hungarian.ts, src/scanner/palette.ts (incl. detectColorScheme and analyzeManualPalette), src/scanner/parityFixer.ts, and src/scanner/classifier.ts in the scanner-pure zone with locked TDD suites in tests/scanner-hungarian-palette.test.ts and tests/scanner-classifier-parity.test.ts.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "wait",
        "review_class": "critical",
        "file_count": 6,
        "files": [
          "src/scanner/hungarian.ts",
          "src/scanner/palette.ts",
          "src/scanner/parityFixer.ts",
          "src/scanner/classifier.ts",
          "tests/scanner-hungarian-palette.test.ts",
          "tests/scanner-classifier-parity.test.ts"
        ]
      }
    },
    {
      "id": "V2-07",
      "milestone": "V2-M1",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Add PureTsScannerEngine, Web Worker client, CameraSession, and complete src/scanner barrel",
      "summary": "Create src/scanner/engine.ts, src/scanner/scanner.worker.ts, src/scanner/workerClient.ts, src/scanner/cameraSession.ts (zero document global, all 6 error codes, defensive torch, track teardown), complete src/scanner/index.ts barrel, and tests/scanner-runtime.test.ts.",
      "subject": "feat(scanner): add pure-ts engine worker client and camera session",
      "prompt": "Execute commit V2-07 per docs/V2_SCANNER_CV_SPEC.md §3, §7, docs/V2_SCANNER_UI_SPEC.md §3.1, §3.3, and docs/V2_IMPLEMENTATION_PLAN.md §4. Implement src/scanner/{engine,scanner.worker,workerClient,cameraSession,index}.ts obeying scanner-runtime DAG rules (zero document/React/Three). Export the full documented barrel surface (PureTsScannerEngine, ScannerWorkerClient, CameraSession, SCAN_ORDER, SCANNER_THRESHOLDS, CameraErrorCode, all 24 types, mapReticleCellToFaceletIndex, getFaceNeighborHints, canonicalizeWcaFacelets, rotatePalette, buildScannerStudioHandoff, flipFaceletsHorizontally, unflipLockedFacesHorizontally, classifyCube, detectColorScheme, analyzeManualPalette) and lock barrel + runtime TDD tests in tests/scanner-runtime.test.ts.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "critical",
        "file_count": 6,
        "files": [
          "src/scanner/engine.ts",
          "src/scanner/scanner.worker.ts",
          "src/scanner/workerClient.ts",
          "src/scanner/cameraSession.ts",
          "src/scanner/index.ts",
          "tests/scanner-runtime.test.ts"
        ]
      }
    },
    {
      "id": "V2-08",
      "milestone": "V2-M1",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Implement Stage 1 deterministic 628-trial synthetic-lighting V2 scanner eval suite",
      "summary": "Create evals/v2-scanner.eval.ts covering all 10 synthetic lighting/glare/Japanese/custom/orientation/rotation scenarios (628 trials) with browser_e2e_stage='pending_v2_m4', wire into evals/registry.ts, lock tests/eval-v2-scanner.test.ts, and record eval scorecard.",
      "subject": "feat(evals): add 628-trial synthetic lighting v2 scanner eval suite",
      "prompt": "Execute commit V2-08 per docs/V2_SCANNER_CV_SPEC.md §8 and docs/V2_IMPLEMENTATION_PLAN.md §3.1-3.2, §4. Implement Stage 1 seeded Mulberry32 physics-based 216x216 RGBA frame synthesis and all 10 scenarios (628 trials, recording metrics.browser_e2e_stage='pending_v2_m4') in evals/v2-scanner.eval.ts, wire runV2ScannerEval into evals/registry.ts, lock tests/eval-v2-scanner.test.ts, and run pnpm run eval to update docs/eval-results/{latest.json,EVAL_REPORT.md}.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "standard",
        "file_count": 5,
        "files": [
          "evals/v2-scanner.eval.ts",
          "tests/eval-v2-scanner.test.ts",
          "evals/registry.ts",
          "docs/eval-results/latest.json",
          "docs/eval-results/EVAL_REPORT.md"
        ]
      }
    },
    {
      "id": "V2-09",
      "milestone": "V2-M2",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Add zero-leak 3D palette sync and Follow-Along camera lock & slice highlight",
      "summary": "Add applyPaletteToResourceBundle in src/scene/materials.ts, FOLLOW_ALONG_CAMERA_POSITION [3.4, 2.8, 5.4] in viewportConfig.ts, wire palette/contextRestoreCount/highlightedFace/cameraLockMode in PivotAnimator.tsx and CubeViewport.tsx, export in src/scene/index.ts, and lock Node tests.",
      "subject": "feat(scene): add zero-leak palette sync and follow-along camera lock",
      "prompt": "Execute commit V2-09 per docs/V2_SCANNER_CV_SPEC.md §5.4, docs/V2_SCANNER_UI_SPEC.md §2.5, and docs/V2_IMPLEMENTATION_PLAN.md §1.3, §4. Implement applyPaletteToResourceBundle in src/scene/materials.ts, FOLLOW_ALONG_CAMERA_POSITION=[3.4,2.8,5.4] in src/scene/viewportConfig.ts, subscribe to defaultCubieResourcePool via useSyncExternalStore + active-slice highlight in PivotAnimator.tsx, add optional palette/cameraLockMode/highlightedFace in CubeViewport.tsx (disabling orbit rotation when locked), export in src/scene/index.ts, and lock Node tests in tests/scene-palette-follow-along.test.ts.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "standard",
        "file_count": 6,
        "files": [
          "src/scene/materials.ts",
          "src/scene/viewportConfig.ts",
          "src/scene/PivotAnimator.tsx",
          "src/scene/CubeViewport.tsx",
          "src/scene/index.ts",
          "tests/scene-palette-follow-along.test.ts"
        ]
      }
    },
    {
      "id": "V2-10",
      "milestone": "V2-M2",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Add isolated ScannerCubePreview in Layer 4a and update existing scene test mocks",
      "summary": "Create isolated zero-leak src/scene/ScannerCubePreview.tsx (handling null slots without fromFacelets()), export via src/scene/index.ts, lock Node geometry/disposal tests, and update vi.mock('../src/scene') in 3 existing integration/a11y/mobile tests to export ScannerCubePreview.",
      "subject": "feat(scene): add isolated scanner 3d preview and update scene mocks",
      "prompt": "Execute commit V2-10 per docs/V2_SCANNER_CV_SPEC.md §5.4 and docs/V2_IMPLEMENTATION_PLAN.md §1.3, §4. Create isolated src/scene/ScannerCubePreview.tsx with buildScannerPreviewStickerSlots() and own disposable GPU resources (never touching defaultCubieResourcePool or calling fromFacelets()), export in src/scene/index.ts, lock Node tests in tests/scene-scanner-preview.test.ts, and update vi.mock('../src/scene') factories in tests/app-integration.test.tsx, tests/ui-a11y-layout.test.tsx, and tests/ui-mobile-focus.test.tsx to also export a DOM mock ScannerCubePreview and accept optional V2 CubeViewport props.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "standard",
        "file_count": 6,
        "files": [
          "src/scene/ScannerCubePreview.tsx",
          "src/scene/index.ts",
          "tests/scene-scanner-preview.test.ts",
          "tests/app-integration.test.tsx",
          "tests/ui-a11y-layout.test.tsx",
          "tests/ui-mobile-focus.test.tsx"
        ]
      }
    },
    {
      "id": "V2-11",
      "milestone": "V2-M2",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Add scanner CSS overlay tokens, Studio palette & modal state handoff, and optional entry points",
      "summary": "Add 6 WCAG-verified video/reticle/colorblind tokens in src/index.css, extend useStudioState with full V2 palette/scannerOpen/followAlongOpen/isPhysicalScanLoaded slice & top-priority Escape handling, add strictly optional V2 props to ManualTurningPad/ControlDock/ScrambleSplitButton/StageActionBar, and lock jsdom tests.",
      "subject": "feat(ui): add scanner tokens palette state handoff and swatch sync",
      "prompt": "Execute commit V2-11 per docs/V2_SCANNER_UI_SPEC.md §1.4, §4.1, docs/V2_SCANNER_CV_SPEC.md §5.4, and docs/V2_IMPLEMENTATION_PLAN.md §4. Update src/index.css, src/ui/useStudioState.ts (exposing paletteMode, scannedPalette, isStandardWcaCube, activePalette, isPhysicalScanLoaded, scannerOpen, setScannerOpen, followAlongOpen, setFollowAlongOpen, applyScannedCube, setPaletteMode, togglePaletteMode; top-priority Escape handling & modalOpen shortcut guard), and add strictly optional conditionally-rendered V2 props to ManualTurningPad, ControlDock, ScrambleSplitButton (render 'Scan Physical Cube…' ONLY when onOpenScanner !== undefined), StageActionBar, and src/ui/index.ts; lock jsdom tests in tests/ui-scanner-studio-state.test.tsx.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed_economy",
        "review_class": "standard",
        "file_count": 8,
        "files": [
          "src/index.css",
          "src/ui/useStudioState.ts",
          "src/ui/ManualTurningPad.tsx",
          "src/ui/ControlDock.tsx",
          "src/ui/ScrambleSplitButton.tsx",
          "src/ui/StageActionBar.tsx",
          "src/ui/index.ts",
          "tests/ui-scanner-studio-state.test.tsx"
        ]
      }
    },
    {
      "id": "V2-12",
      "milestone": "V2-M3",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Build Scanner States 1-2: permissions, guided viewfinder, reticle overlay, and mirror-aware coach",
      "summary": "Create src/ui/scanner/{types,ScannerPermissionsView,ScannerReticleOverlay,OrientationCoachCard,ScannerGuidedView}.ts(x) with iOS Safari WebKit video guards, mirror-aware dot/neighbor-bar/arrow alignment, prefers-reduced-motion ring, responsive desktop/tablet/mobile portrait & landscape layouts, and jsdom tests.",
      "subject": "feat(ui): build scanner viewfinder reticle and orientation coach",
      "prompt": "Execute commit V2-12 per docs/V2_SCANNER_UI_SPEC.md §2.1-2.2, §3.1, §3.3-3.5, §4 and docs/V2_IMPLEMENTATION_PLAN.md §4. Create src/ui/scanner/{types.ts (re-exporting CameraErrorCode from ../../scanner/types),ScannerPermissionsView.tsx (incl. M shortcut & Dev Mode error details),ScannerReticleOverlay.tsx (incl. prefers-reduced-motion stepped ring),OrientationCoachCard.tsx,ScannerGuidedView.tsx (desktop, tablet, mobile portrait 390/360, mobile landscape 60%/40% rail)} importing scanner APIs strictly through src/scanner barrel/types, with locked jsdom tests in tests/ui-scanner-guided.test.tsx.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed_economy",
        "review_class": "standard",
        "file_count": 6,
        "files": [
          "src/ui/scanner/types.ts",
          "src/ui/scanner/ScannerPermissionsView.tsx",
          "src/ui/scanner/ScannerReticleOverlay.tsx",
          "src/ui/scanner/OrientationCoachCard.tsx",
          "src/ui/scanner/ScannerGuidedView.tsx",
          "tests/ui-scanner-guided.test.tsx"
        ]
      }
    },
    {
      "id": "V2-13",
      "milestone": "V2-M3",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Build Master-Detail 2D Net, Manual 6-Face Painter, and Verify & Fix editor (States 3-4)",
      "summary": "Create src/ui/scanner/{MasterDetailNetEditor,ScannerManualPainterView,ScannerVerifyView}.tsx with >= 64px master face buttons, 52px sticker buttons, mobile 2D/3D switch, WCAG AAA micro-pill colorblind badges, full keyboard navigation, Clear/Fill/Camera painter controls, Rescan Face, 8-code validation recovery, and custom/Japanese palette toggle.",
      "subject": "feat(ui): build master-detail 2d net manual painter and verify editor",
      "prompt": "Execute commit V2-13 per docs/V2_SCANNER_UI_SPEC.md §2.3-2.4, §3.2, §4 and docs/V2_IMPLEMENTATION_PLAN.md §4. Create src/ui/scanner/{MasterDetailNetEditor,ScannerManualPainterView,ScannerVerifyView}.tsx importing ScannerCubePreview strictly from ../../scene (incl. mobile 2D Editor | 3D Preview switch, mobile landscape 56%/44% layout, Clear Unpainted/Fill Solved/Switch to Camera, Rescan Face jump, and full U/R/F/D/L/B/Arrow/1-6/C/P/Enter/State-4-Escape keyboard shortcuts), with locked jsdom tests (mocking ../src/scene, never mounting WebGL Canvas) in tests/ui-scanner-verify.test.tsx.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed_economy",
        "review_class": "standard",
        "file_count": 4,
        "files": [
          "src/ui/scanner/MasterDetailNetEditor.tsx",
          "src/ui/scanner/ScannerManualPainterView.tsx",
          "src/ui/scanner/ScannerVerifyView.tsx",
          "tests/ui-scanner-verify.test.tsx"
        ]
      }
    },
    {
      "id": "V2-14",
      "milestone": "V2-M3",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Wire CameraScannerModal, Follow-Along Physical Solve mode (State 5), and App.tsx integration",
      "summary": "Create CameraScannerModal.tsx (focus trap + track teardown), FollowAlongOverlay.tsx (orientation lock, auto-pace, voice), src/ui/scanner/index.ts, wire strictly optional Follow Along CTAs in SimulationToolbar & StatusBanner, wire App.tsx (palette, cameraLockMode, highlightedFace, overlayOpen guard), and lock jsdom tests.",
      "subject": "feat(ui): wire scanner modal follow-along mode and app integration",
      "prompt": "Execute commit V2-14 per docs/V2_SCANNER_UI_SPEC.md §1.4, §2.5, §3.3, §4.2 and docs/V2_IMPLEMENTATION_PLAN.md §4. Create src/ui/scanner/{CameraScannerModal.tsx,FollowAlongOverlay.tsx,index.ts}; add strictly optional onFollowAlong to StatusBanner (render ONLY when provided) and SimulationToolbar (render OUTSIDE Playback transport group ONLY when provided, min-h-12, disabled while isSolving); wire src/ui/index.ts and src/App.tsx (forwarding activePalette, cameraLockMode, highlightedFace to CubeViewport and guarding tap-to-focus with scannerOpen/followAlongOpen); lock jsdom tests in tests/ui-scanner-modal-follow-along.test.tsx.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers"
      ],
      "metadata": {
        "work_class": "proceed_economy",
        "review_class": "standard",
        "file_count": 8,
        "files": [
          "src/ui/scanner/CameraScannerModal.tsx",
          "src/ui/scanner/FollowAlongOverlay.tsx",
          "src/ui/scanner/index.ts",
          "src/ui/SimulationToolbar.tsx",
          "src/ui/StatusBanner.tsx",
          "src/ui/index.ts",
          "src/App.tsx",
          "tests/ui-scanner-modal-follow-along.test.tsx"
        ]
      }
    },
    {
      "id": "V2-15",
      "milestone": "V2-M4",
      "mode": "orchestrated",
      "pre_hook": "browser_e2e",
      "confirm_required": false,
      "title": "Add browser E2E synthetic MediaStream verification evidence, screenshots, and Stage 2 6/6 eval pass",
      "summary": "Copy staged host-verified E2E evidence and 4 metadata-stripped V2 proof screenshots from .orchestrator/pre-hooks/V2-15/, upgrade evals/v2-scanner.eval.ts to Stage 2 (browser_e2e_stage='verified') with negative tamper tests, and seal 6/6 PASS scorecard.",
      "subject": "feat(evals): add browser e2e synthetic media stream scanner verification",
      "prompt": "Execute commit V2-15 per docs/V2_IMPLEMENTATION_PLAN.md §3.1, §3.3 and §4 using parent pre_hook artifacts staged in .orchestrator/pre-hooks/V2-15/. Copy .orchestrator/pre-hooks/V2-15/v2-e2e-results.json to evals/v2-e2e-results.json and the 4 metadata-stripped proof PNGs to docs/eval-results/screenshots/v2-*.png; upgrade evals/v2-scanner.eval.ts to Stage 2 validating all E2E gates (desktop 1440x900, mobile portrait 390x844 & 360x740, mobile landscape 844x390, 2D/3D switch, WCA, Japanese, Manual Painter, Follow-Along camera lock, subpath /turn_twenty/) and recording metrics.browser_e2e_stage='verified'; add positive/negative tamper tests in tests/eval-v2-scanner.test.ts; run pnpm run eval to seal 6/6 PASS in docs/eval-results/{latest.json,EVAL_REPORT.md}.",
      "flags": ["--tdd"],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval"
      ],
      "metadata": {
        "work_class": "proceed",
        "review_class": "standard",
        "file_count": 9,
        "files": [
          "evals/v2-e2e-results.json",
          "docs/eval-results/screenshots/v2-scanner-desktop-dark.png",
          "docs/eval-results/screenshots/v2-scanner-desktop-light-japanese.png",
          "docs/eval-results/screenshots/v2-scanner-mobile-portrait-dark.png",
          "docs/eval-results/screenshots/v2-scanner-mobile-landscape-follow-along.png",
          "evals/v2-scanner.eval.ts",
          "tests/eval-v2-scanner.test.ts",
          "docs/eval-results/latest.json",
          "docs/eval-results/EVAL_REPORT.md"
        ]
      }
    },
    {
      "id": "V2-16",
      "milestone": "V2-M4",
      "mode": "orchestrated",
      "pre_hook": null,
      "confirm_required": false,
      "title": "Finalize V2 Camera Scanner release documentation, HLD cross-reference, and completion ledger",
      "summary": "Update README.md, docs/EVALS.md, docs/V2_IMPLEMENTATION_PLAN.md, and docs/HLD.md to document the completed V2 Camera Scanner and 6/6 passing eval scorecard.",
      "subject": "docs(docs): finalize v2 camera scanner release docs and scorecard",
      "prompt": "Execute commit V2-16 per docs/V2_IMPLEMENTATION_PLAN.md §4 and §6. Update README.md, docs/EVALS.md, docs/V2_IMPLEMENTATION_PLAN.md, and docs/HLD.md with final V2 scanner capabilities, 6/6 eval metrics, and verified repo-relative links with zero private paths or internal codenames.",
      "flags": [],
      "verify_commands": [
        "pnpm typecheck && pnpm lint && pnpm build && pnpm test && pnpm run check:layers && pnpm run eval"
      ],
      "metadata": {
        "work_class": "proceed_economy",
        "review_class": "standard",
        "file_count": 4,
        "files": [
          "README.md",
          "docs/EVALS.md",
          "docs/V2_IMPLEMENTATION_PLAN.md",
          "docs/HLD.md"
        ]
      }
    }
  ]
}
```

---

## 6. Public-Release Privacy, CI Zero-Warning & Live GitHub Pages Verification Checklist

Before pushing any V2 release commit to public `main` (and after passing final `V2-M4` `S6a`/`S6b` checkpoints):

1. **Public Git History, Branch Separation & Trailer Hygiene:**
   - Leave V1's existing local `dev-history` branch **100% untouched** (never rebase, overwrite, or push `dev-history`).
   - Run the entire V2 `/stack-orchestrator` pipeline on a dedicated local-only audit branch branched directly off `main` (`git switch -c v2-dev-history main`), and seal local completion with `stack.mjs mark-pushed --local-only` (never push `v2-dev-history`).
   - Land a clean public release commit onto `main` via `git switch main && git merge --squash v2-dev-history` using a valid Conventional Commit subject with **zero internal model-codename or vendor-slug trailers** and zero `Co-Authored-By:` lines.
2. **Zero-Leak Static Privacy & Metadata Scan:**
   - Confirm **`0`** secrets, tokens, or credentials across the tracked tree and staged commit.
   - Confirm **`0`** absolute local home paths, local file-scheme URIs, private document URLs, or internal model/vendor codenames across `src/`, `docs/`, `evals/`, `tests/`, `scripts/`, `.agents/`, and `README.md`.
   - Confirm **`0`** stray PNG text/EXIF metadata chunks on all committed images under `docs/assets/` and `docs/eval-results/screenshots/`.
   - Confirm root `LICENSE` remains intact and all repo-relative markdown links resolve cleanly.
3. **Deterministic Local & Subpath Production Gates:**
   - `pnpm typecheck && pnpm lint && pnpm test && pnpm run check:layers && pnpm run eval` → **0 errors, 0 ESLint warnings (`--max-warnings 0`), 0 DAG violations, 6/6 Eval Suites `PASS` (`browser_e2e_stage: "verified"`)**.
   - `VITE_BASE_PATH=/turn_twenty/ pnpm build && pnpm preview` → confirm `200` on all subpath assets, `crossOriginIsolated === true`, `0` console/page/WebGL errors, and clean desktop (`1440×900`), mobile portrait (`390×844`, `360×740`), and mobile landscape (`844×390`) framing.
4. **GitHub Actions CI & Live GitHub Pages Verification:**
   - Confirm `.github/workflows/deploy-pages.yml` completes with **`0` warnings** and zero deprecated action or Node runtime notices.
   - Verify live `https://tirthamouli.github.io/turn_twenty/` over HTTPS:
     - `crossOriginIsolated === true` (COI service worker active), `0` console/page/WebGL errors.
     - Camera permission denial cleanly transitions to **Manual 6-Face Color Painter**, paints a valid cube, and solves in Studio.
     - Synthetic canvas-backed `MediaStream` scan executes full 6-face capture → State 3 Verify → `Apply & Solve` → `Follow Along` cleanly across desktop and mobile viewports.
