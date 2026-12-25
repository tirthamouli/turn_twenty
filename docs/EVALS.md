# Turn20 — Automated Evaluation Specification

Turn20 runs a progressive, deterministic evaluation suite (`pnpm run eval`) that records permanent git-tracked scorecards at every milestone (`M0` through `M5`, extended to `V2` for the V2 Camera Scanner).

## 1. Runner Architecture (`scripts/run-evals.mjs`)

- **Command:** `pnpm run eval` → `node scripts/run-evals.mjs`
- **Module Loader:** Uses **Vite's built-in SSR module runner** (`createServer({ server: { middlewareMode: true }, appType: 'custom' })` → `await server.ssrLoadModule('/evals/registry.ts')` → `await server.close()` in `finally`).
- **Zero Extra Dependencies:** Requires nothing beyond `vite` (Node 24 ESM) and resolves extensionless `"moduleResolution": "bundler"` imports and directory barrels (`src/core`, `src/playback`, `src/solvers`, and `src/scanner` once landed in V2) identically to application builds.
- **Progressive Status Semantics:**
  - Unlanded milestone suites report `"status": "pending"` with zero false failures.
  - Overall status is `"IN_PROGRESS"` while any suite is `pending` and zero suites fail (exit code `0`).
  - Overall status is `"PASS"` when all registered suites pass (exit code `0`; 5/5 in V1, 6/6 in V2 once `v2-scanner` lands).
  - Overall status is `"FAIL"` if **any** active suite fails (exits non-zero `1`).

## 2. Permanent Git-Tracked Scorecard Artifacts

Every run deterministically overwrites two checked-in files:

1. **`docs/eval-results/latest.json`** — Machine-readable `schema_version: 1` scorecard capturing `project: "turn_twenty"`, `generated_at`, `git_sha`, `node_version`, `milestone`, `summary` (`total_suites`, `passed`, `failed`, `pending`, `overall_status`), and per-suite `id`, `milestone`, `name`, `status`, `duration_ms`, `thresholds`, `metrics`, and `checks`.
2. **`docs/eval-results/EVAL_REPORT.md`** — Human-readable Markdown summary table + per-suite check ledger and browser E2E screenshot links.

## 3. Six Progressive Evaluation Suites & Exact Pass Thresholds

| Suite ID | Milestone | Suite Name | Exact Pass Thresholds |
| :--- | :---: | :--- | :--- |
| **`m1-core`** | M1 (`C07`) | Core Mathematical & Group-Theory Invariants | `random_walk_steps: 10000` (100% legal), `parity_error_codes_verified: 8` (all 8 `ValidationResult.code` cases), `facelet_cubie_roundtrips: 1000` (100% exact bijection), `projection_parity_cases: 100` (54-sticker 3D projection parity) |
| **`m2-playback-drift`** | M2 (`C11`) | 3D Pivot Snap-to-Grid & Playback Zero-Drift Stress | `consecutive_moves: 500`, `deterministic_scrubs: 100`, `max_position_drift: 0` (exact integer `{-1, 0, 1}`), `max_quaternion_dot_error: 1e-12`, 100% sticker parity with `src/core` |
| **`m3-fast-kociemba`** | M3 (`C17`) | Custom Kociemba Two-Phase Fast Solver (100 Random States) | `sample_size: 100` freshly generated history-stripped 54-facelet states, `pass_rate: 1.0` (`isSolved` verified via `src/core`), `max_htm_moves: 22`, `p50_solve_ms_max: 80`, `p95_solve_ms_max: 200` |
| **`m3-optimal-wasm`** | M3 (`C17`) → M5 (`C24`) | Browser WASM Optimal Solver (`cubeopt-wasm`) Integrity & Cancel | `sha256_assets_verified: true` (all vendored `cube48opt1`/`cube48opt3`/`LICENSE` assets offline-verified), SLEB128 binary checksum pin verification (`0x8185c3b4` embedded in `cube48opt3.wasm`), `hard_cancel_latency_ms_max: 100` (via `worker.terminate()`), `coop_coep_fallback_verified: true`, dual-tier Zero-Cheat `FaceletString` bridge (`cube48opt1` BFS + `cube48opt3` hash-table cold start, `init(0)` warm load, and corrupt-cache recovery), 7-kind output parser (including `table-progress`), and M5 multi-tier optimality upgrade (`cube48opt3` default desktop cold+warm with `init_progress_observed: true` + `cube48opt1`, plus `benchmark_scrambles_optimal_in_m5: true`: `R U R' U'` = 4 HTM, `Checkerboard` = 6 HTM, Easy 6-move ≤ 6 HTM) |
| **`m5-browser-e2e`** | M5 (`C24`) | Antigravity Browser E2E Visual, WebGL & A11y Scorecard | `console_errors: 0`, `webgl_errors: 0`, `min_touch_target_px: 48`, `wcag_aa_contrast_pass: true`, `zero_native_scrollbars: true`, `non_overlapping_banners: true`, Desktop (`1440×900`) & Mobile (`390×844`), Dark & Light, Plain & Dev verified with committed proof screenshots under `docs/eval-results/screenshots/`, live `VITE_BASE_PATH=/turn_twenty/` production build + `vite preview` verification (COOP/COEP / COI SW + subpath WASM loading, `console_errors: 0`), both `cube48opt3` (cold+warm) and `cube48opt1` optimal proofs, and zero ESLint warnings (`--max-warnings 0`) |
| **`v2-scanner`** | V2 (`V2-03` → `V2-08` → `V2-15`) | V2 Camera Scanner Color Science, Classification & Browser E2E | **Stage 1 (`V2-08`, Node synthetic lighting):** `synthetic_trials: 628` across 10 deterministic scenarios (`clean_wca_accuracy_min: 0.99`, `warm-tungsten-2700k` / `cool-led-8000k` / `matte-and-center-logo` / `japanese-scheme` `>= 0.98`, `harsh_glare_shadow_accuracy_min: 0.95`, `pastel-and-custom-schemes` / `accidental-ud-rotation-recovery` `>= 0.96`, `japanese_detection_accuracy_min: 1`, `wca-arbitrary-24-orientations: 1.0`, `invalid_color_counts_max: 0`, `roi_extract_p50_ms_max: 1.5`, `roi_extract_p95_ms_max: 3`, `hungarian_p50_ms_max: 0.4`, `parity_fixer_max_ms: 5`, `classify_parity_p95_ms_max: 10`), recording `browser_e2e_stage: "pending_v2_m4"`. **Stage 2 (`V2-15`, synthetic `MediaStream` browser E2E):** validates `evals/v2-e2e-results.json` + 4 metadata-stripped proof screenshots (`docs/eval-results/screenshots/v2-*.png`) across Desktop (`1440×900`, Dark/Light, WCA & Japanese), Mobile Portrait (`390×844` & `360×740`, rear camera, 2D/3D switch, Manual Painter), Mobile Landscape (`844×390`, 60%/40% rail & Follow-Along camera lock), and `/turn_twenty/` subpath preview (`0` console/page/WebGL errors, `crossOriginIsolated: true`), sealing `browser_e2e_stage_target: "verified"`. See [V2 Implementation Plan](V2_IMPLEMENTATION_PLAN.md) §3. |

## 4. Milestone Cadence

- **M0 (`C03`):** Harness installed; V1's 5 suites registered as `pending` (`IN_PROGRESS`).
- **M1 (`C07`):** `m1-core` active → `PASS`.
- **M2 (`C11`):** `m2-playback-drift` active → `PASS`.
- **M3 (`C17`):** `m3-fast-kociemba` & `m3-optimal-wasm` active → `PASS` (Node gates + `verified_in_m5_browser`).
- **M5 (`C24`):** `m5-browser-e2e` active + `m3-optimal-wasm` upgraded to `live_wasm_optimality: "passed"` → **5/5 `PASS`**.
- **V2-M0 (`V2-03`):** `v2-scanner` (`milestone: 'V2'`, `MILESTONE_RANK.V2 = 6`) registered as `pending` (`5 passed, 1 pending, 0 failed`, `IN_PROGRESS`).
- **V2-M1 (`V2-08`):** `v2-scanner` Stage 1 active (628-trial synthetic lighting & latency suite, `browser_e2e_stage: "pending_v2_m4"`).
- **V2-M4 (`V2-15`):** `v2-scanner` Stage 2 active (synthetic canvas-backed `MediaStream` browser E2E + 4 proof screenshots, `browser_e2e_stage: "verified"`) → **6/6 `PASS`**.
