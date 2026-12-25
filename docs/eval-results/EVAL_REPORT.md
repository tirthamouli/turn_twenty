# Turn20 — Automated Evaluation Scorecard

- **Commit:** `4d6d987ea4f879a330c4010b14cdd2b179b974de`
- **Milestone:** `M5`
- **Status:** `PASS`
- **Generated:** `2026-12-25T01:29:05.890Z`
- **Runtime:** `v24.15.0`
- **Summary:** 5 passed, 0 failed, 0 pending (5 total)

| Suite ID | Milestone | Status | Duration | Key Recorded Metrics |
| :--- | :---: | :---: | ---: | :--- |
| `m1-core` | M1 | PASS | 187.92 ms | facelet_cubie_roundtrips=1000, group_laws_verified=true, parity_error_codes_verified=8, projection_parity_cases=100, random_walk_steps=10000, singmaster_roundtrips=100 |
| `m2-playback-drift` | M2 | PASS | 157.98 ms | consecutive_moves=500, deterministic_scrubs=100, max_center_normal_error=0, max_octahedral_snap_error=2.220446049250313e-16, max_position_drift=0, max_quaternion_dot_error=1.1102230246251565e-16, speed_curve_verified=true, sticker_parity_pass_rate=1 |
| `m3-fast-kociemba` | M3 | PASS | 3824.21 ms | avg_htm_moves=19.96, max_htm_moves=22, max_solve_ms=80.13, min_htm_moves=17, p50_solve_ms=21.38, p95_solve_ms=80.06, pass_rate=1, sample_size=100, table_init_ms=442.44, table_total_bytes=5815005, verified_solved=100 |
| `m3-optimal-wasm` | M3 | PASS | 461.55 ms | benchmark_scrambles_optimal_in_m5=true, coop_coep_fallback_verified=true, hard_cancel_latency_ms=0.31, hard_cancel_trials=5, live_wasm_optimality=passed, output_parser_cases_verified=14, output_parser_verified=true, sha256_assets_verified=true, sha256_files_verified=5, wasm_assets_total_bytes=632591, wasm_binary_checksum_pins_verified=true, zero_cheat_bridge_cases=14, zero_cheat_bridge_verified=true |
| `m5-browser-e2e` | M5 | PASS | 2.22 ms | browser_cancel_verified=true, console_errors=0, cross_origin_isolated=true, dev_validator_qa_nondestructive_verified=true, indexeddb_cached_observed=true, live_telemetry_ticker_verified=true, m3_expressive_wavy_progress_verified=true, min_touch_target_px=48, mobile_focus_mode_verified=true, mobile_portrait_cube_unclipped=true, mobile_unobstructed_focus_pct=85.55, non_overlapping_banners=true, optimal_benchmarks_verified=3, optimal_tiers_verified=2, page_errors=0, production_subpath_preview_verified=true, scramble_split_menu_items=6, screenshots_verified=6, wcag_aa_contrast_pass=true, webgl_errors=0, webgl_rendered=true, zero_native_scrollbars=true |

## Suite Details & Check Ledger

### `m1-core` — Core Mathematical & Group-Theory Invariants

- **Milestone:** M1 · **Status:** PASS · **Duration:** 187.92 ms
- **Thresholds:** `facelet_cubie_roundtrips=1000`, `parity_error_codes_verified=8`, `projection_parity_cases=100`, `random_walk_steps=10000`
- [PASS] **10,000-step random walk legality & exact inverse** (`random-walk-10k`): 10000 valid states and exact inverse return verified
- [PASS] **Group laws & classic preset invariants** (`group-laws`): X^4=I (6 faces), M*M^-1=I (18 moves), (RUR'U')^6=I, (RU)^105=I, and 3 presets verified
- [PASS] **1,000 random-state cubie↔facelet bijection roundtrips** (`facelet-cubie-roundtrips`): 1000 exact cubie↔facelet bijections verified
- [PASS] **All 8 solvability ValidationErrorCode negative fixtures** (`parity-error-codes`): 8/8 ValidationErrorCode fixtures verified
- [PASS] **Singmaster parse/format/invert/normalize & NotationError checks** (`singmaster-roundtrips`): 18 single moves, 100 random sequences (len 1..30), and 3 invalid tokens verified
- [PASS] **100-case 27-cubie 3D projection & 54-sticker parity** (`projection-3d-parity`): 100 states verified (27 cubies, exact integer coords, orthogonal SO(3) quats, 54/54 sticker parity)

### `m2-playback-drift` — 3D Pivot Snap-to-Grid & Playback Zero-Drift Stress

- **Milestone:** M2 · **Status:** PASS · **Duration:** 157.98 ms
- **Thresholds:** `consecutive_moves=500`, `deterministic_scrubs=100`, `max_position_drift=0`, `max_quaternion_dot_error=1e-12`
- [PASS] **500 consecutive pivot moves with zero drift & mid-turn speed changes** (`consecutive-pivot-moves-500`): 500 moves, 10 mid-turn speed changes, maxPosDrift=0, maxQuatDotErr=1.1102230246251565e-16
- [PASS] **100 deterministic random-index scrubs & mid-turn cancellation** (`deterministic-scrubs-100`): 100 scrubs (incl. 0, 40, and 25 mid-turn cancellations) verified
- [PASS] **Speed curve, easing, reduced-motion & 24-octahedral snap invariants** (`speed-and-snap-invariants`): 6 speed presets, 1.35x double turns, reducedMotion=0ms, and 24x2 octahedral snaps verified
- [PASS] **100% 54-sticker 3D-to-URFDLB parity across moves & scrubs** (`sticker-parity-100pct`): 1100/1100 reconstructions exact (expected 1100)

### `m3-fast-kociemba` — Custom Kociemba Two-Phase Fast Solver (100 Random States)

- **Milestone:** M3 · **Status:** PASS · **Duration:** 3824.21 ms
- **Thresholds:** `max_htm_moves=22`, `p50_solve_ms_max=80`, `p95_solve_ms_max=200`, `pass_rate=1`, `sample_size=100`
- [PASS] **Flat TypedArray build byte-length & zero-0xFF completeness** (`kociemba-table-init`): init=442.44ms, bytes=5815005/5815005, unvisited=0
- [PASS] **100/100 history-stripped random-state Core verification** (`kociemba-100-random-verification`): 100/100 random states solved and verified via src/core
- [PASS] **Solution move counts within HTM upper bound (<= 22)** (`kociemba-htm-bounds`): min=17, avg=19.96, max=22 HTM (limit <= 22)
- [PASS] **Solve latency gates (p50 <= 80ms, p95 <= 200ms)** (`kociemba-latency-gates`): p50=21.38ms (<= 80ms), p95=80.06ms (<= 200ms), max=80.13ms

### `m3-optimal-wasm` — Browser WASM Optimal Solver (cubeopt-wasm) Integrity & Cancel

- **Milestone:** M3 · **Status:** PASS · **Duration:** 461.55 ms
- **Thresholds:** `benchmark_scrambles_optimal_in_m5=true`, `coop_coep_fallback_verified=true`, `hard_cancel_latency_ms_max=100`, `live_wasm_optimality=verified_in_m5_browser_then_passed`, `sha256_assets_verified=true`
- [PASS] **Offline SHA-256 & manifest verification of vendored cubeopt-wasm assets** (`wasm-sha256-integrity`): 5/5 assets verified (632591 bytes < 716800), pinned cs0x7f/cubeopt-wasm@1733d1f
- [PASS] **Offline SLEB128 binary checksum pin check in cube48opt3.wasm** (`wasm-binary-checksum-pins`): Verified i32.const 0x8185c3b4 (SLEB128 b487978c78) at byte offset 26738 in cube48opt3.wasm
- [PASS] **COOP/COEP capability guard, RAM tier selection & Fast fallback** (`coop-coep-fallback`): 8 capability matrix checks + SolverOrchestrator OPTIMAL_UNSUPPORTED rejection verified
- [PASS] **Hard cancel via worker.terminate() (< 100ms) & lazy respawn** (`hard-cancel-latency`): 5 trials terminated cleanly (max=0.31ms < 100ms), lazy respawn verified
- [PASS] **Zero-Cheat Kociemba -> invert -> solve_scramble bridge (cube48opt1 & cube48opt3)** (`zero-cheat-facelet-bridge`): 14 states + cube48opt1 (cold/warm) + cube48opt3 (hash-table cold, progress, init(-1), warm init(0), corrupt-cache recovery) verified
- [PASS] **Emscripten cube48opt stdout/stderr line parser across all 7 kinds** (`emscripten-output-parser`): 14 parser cases verified across searching/solution/finished/unsolved/table-progress/table-status/ignored
- [PASS] **Live browser WASM optimality probe (evals/m5-e2e-results.json)** (`live-wasm-optimality`): Auto-upgraded from M5 browser evidence (cube48opt1 & cube48opt3 verified, 3 benchmarks optimal)

### `m5-browser-e2e` — Antigravity Browser E2E Visual, WebGL & A11y Scorecard

- **Milestone:** M5 · **Status:** PASS · **Duration:** 2.22 ms
- **Thresholds:** `console_errors=0`, `min_touch_target_px=48`, `non_overlapping_banners=true`, `wcag_aa_contrast_pass=true`, `webgl_errors=0`, `zero_native_scrollbars=true`
- [PASS] **Evidence JSON schema_version, timestamp, origin & BROWSER_HOST_FACTS verification** (`e2e-schema-and-host-facts`): schema_version=1, verified_at=2026-12-25T01:21:00.000Z, origin=http://localhost:5173
- [PASS] **Cross-origin isolation, COOP/COEP headers & SharedArrayBuffer** (`e2e-coop-coep-isolation`): COOP=same-origin, COEP=require-corp, crossOriginIsolated=true, SharedArrayBuffer=true
- [PASS] **Zero console, page, and WebGL runtime errors** (`e2e-zero-runtime-errors`): console_errors=0, page_errors=0, webgl_errors=0
- [PASS] **Live WebGL canvas rendered with positive desktop viewport dimensions** (`e2e-webgl-canvas`): rendered=true, viewport=1440x900
- [PASS] **All UX upgrades, M3E progress, Focus Mode, WCAG AA contrast, 48px targets & zero scrollbars** (`e2e-ux-and-a11y`): 18/18 UX/a11y flags true, menu_items=6, min_touch_target_px=48, mobile_unobstructed_focus_pct=85.55
- [PASS] **Desktop (1440x900) non-overlapping banner & action-bar geometry** (`e2e-desktop-geometry`): header_bottom=64 < banner_top=100, action_bottom=740 < toolbar_top=752
- [PASS] **Mobile (390x844) dock-closed, safe-zone & 76dvh drawer geometry** (`e2e-mobile-geometry`): dock_closed=true, header_bottom=60 < banner_top=72, drawer=641/646px
- [PASS] **Live Chromium dual-tier Optimal WASM benchmarks, IDB cache & cancel verification** (`e2e-optimal-wasm-benchmarks`): 2/2 tiers (cube48opt1 & cube48opt3), 3/3 optimal benchmarks (Core-verified), IDB cache & cancel verified
- [PASS] **Production subpath preview (/turn_twenty/), COI & WASM loading verification** (`e2e-production-subpath-preview`): base_path=/turn_twenty/, cross_origin_isolated=true, wasm_assets_loaded_under_subpath=true, coi_active=true, console_errors=0
- [PASS] **All 6 proof screenshots exist, are non-empty, and pass PNG magic-byte validation** (`e2e-proof-screenshots`): 6/6 PNG screenshots verified
- **Artifacts:** [docs/eval-results/screenshots/desktop-dark-plain.png](screenshots/desktop-dark-plain.png), [docs/eval-results/screenshots/desktop-light-dev.png](screenshots/desktop-light-dev.png), [docs/eval-results/screenshots/comparison-playback.png](screenshots/comparison-playback.png), [docs/eval-results/screenshots/mobile-dark-drawer.png](screenshots/mobile-dark-drawer.png), [docs/eval-results/screenshots/desktop-m3-wavy-telemetry.png](screenshots/desktop-m3-wavy-telemetry.png), [docs/eval-results/screenshots/mobile-focus-playing.png](screenshots/mobile-focus-playing.png)
