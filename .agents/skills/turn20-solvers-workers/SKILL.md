---
name: turn20-solvers-workers
description: "Turn20 dual-solver architecture: FaceletString-only anti-cheat contract, pure-TS Kociemba Two-Phase IDA* tables/search, and cubeopt-wasm H48 Optimal worker with COOP/COEP, IDB cache, and <100ms hard cancel."
---

# Turn20 — Layer 2 Dual-Solver Engine & Workers (`src/solvers/`)

Use this skill whenever authoring, testing, or reviewing `src/solvers/**`, `public/wasm/cubeopt/**`, `scripts/fetch-cubeopt-wasm.mjs`, or `evals/m3-solvers.eval.ts`.

## 1. Anti-Cheat Boundary & Layer Rules

- **FaceletString-Only Contract:** `SolverAdapter.solve(facelets: FaceletString, options: { signal: AbortSignal; onProgress?: (p: SolveProgress) => void })` accepts **strictly** a 54-char `FaceletString`.
- `src/solvers/**` MUST NEVER import `src/playback/**`, `src/scene/**`, `src/ui/**`, `react`, `three`, `@react-three/*`, or `document`, and MUST NEVER reference `scrambleMoves` or `moveHistory`.
- **Pure-TS Kociemba Sub-Layer:** `src/solvers/kociemba/{coords,tables,search}.ts` may import ONLY `src/core/**`, `src/solvers/types.ts`, and sibling pure Kociemba files — zero `window`, `document`, `indexedDB`, `Worker`, `self.postMessage`, or `src/solvers/optimal/**`.
- Always validate `facelets` via `validateFacelets(facelets)` at entry; return `moves: [], moveCount: 0` immediately for solved cubes.

## 2. Custom Pure-TS Kociemba Two-Phase Solver (`src/solvers/kociemba/`)

- **Phase 1 ($G_0 \to G_1$):** Reduces to $G_1 = \langle U, D, R^2, L^2, F^2, B^2 \rangle$ using:
  - `twist` (`0..2186`, $3^7$), `flip` (`0..2047`, $2^{11}$), `slice` (`0..494`, $\binom{12}{4}$).
  - Move tables: `twistMove` (`2187×18`), `flipMove` (`2048×18`), `sliceMove` (`495×18`).
  - BFS `Uint8Array` pruning tables: `sliceTwistPrune` (`495×2187` ≈ 1.08 MB), `sliceFlipPrune` (`495×2048` ≈ 1.01 MB).
- **Direct Phase 1 → Phase 2 Transition:** At each Phase 1 goal node, apply the $\le 12$ Phase 1 moves directly to lightweight `cp`/`ep` byte arrays to extract exact Phase 2 coordinates cleanly (never build fragile `urToUl`/`ubToDf` merge tables).
- **Phase 2 ($G_1 \to I$):** Uses only the 10 $G_1$ moves `{U, U', U2, D, D', D2, R2, L2, F2, B2}`:
  - `cp` (`0..40319`, $8!$), `udep` (`0..40319`, $8!$), `sp` (`0..23`, $4!$).
  - Move tables: `cpMove` (`40320×10`), `udepMove` (`40320×10`), `spMove` (`24×10`).
  - BFS `Uint8Array` pruning tables: `sliceCpPrune` (`24×40320` ≈ 968 KB), `sliceUdepPrune` (`24×40320` ≈ 968 KB).
- **Invariants & Budgets:**
  - Total flat TypedArray footprint ~5–6 MB; table build `< 1000ms` (target 150–300 ms); zero unvisited `0xFF` entries.
  - Admissibility: `max(sliceTwistPrune, sliceFlipPrune) <= trueDepth` and `max(sliceCpPrune, sliceUdepPrune) <= trueG1Depth`.
  - Redundant-axis pruning: skip same-face repeats and canonicalize opposite-face ordering (`U` before `D`, `R` before `L`, `F` before `B`).
  - Anytime tightening: return immediately once `totalLen <= 20`; otherwise tighten within a short budget (~50–100 ms) targeting median `< 80ms` and `max <= 22 HTM`.
  - Support cooperative `AbortSignal` / cancel callback throwing `AbortError`.

## 3. Browser WASM Optimal Solver (`src/solvers/optimal/`)

- **Pinned Vendored Assets (`public/wasm/cubeopt/`):** `cs0x7f/cubeopt-wasm@1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41` (MIT): `cube48opt1.{mjs,wasm}` (30.4 MB RAM), `cube48opt3.{mjs,wasm}` (243 MB RAM), `LICENSE`, and `SHA256SUMS.json` (~631 KB total; offline-verifiable via `node scripts/fetch-cubeopt-wasm.mjs --verify-only`).
- **RAM-Aware Default Tier:** `selectDefaultWasmTier()` picks `cube48opt3` on `>= 8 GB` desktop and `cube48opt1` on `<= 4 GB` or explicit `opt1` override.
- **COOP/COEP Capability Guard:** `checkOptimalCapabilities()` checks `globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === 'function'`. When unavailable, return `{ supported: false, reason: 'CROSS_ORIGIN_ISOLATION_REQUIRED' }` while keeping Fast Kociemba 100% functional. For static hosts without custom HTTP headers, serve COOP/COEP via `public/coi-serviceworker.js` registered from `src/main.tsx` (locked by `tests/coi-serviceworker.test.ts`).
- **Subpath-Safe Vite Worker Import:** Never hardcode root-relative `/wasm/cubeopt/...` URLs (they 404 under non-root `VITE_BASE_PATH` deployments). Load public WASM modules via:
  ```ts
  const moduleUrl = resolveOptimalModuleUrl(tier, self.location.origin, import.meta.env.BASE_URL);
  const createModule = await import(/* @vite-ignore */ moduleUrl);
  ```
  Pass `locateFile: createOptimalLocateFile(self.location.origin, import.meta.env.BASE_URL)`.
- **`cube48opt1` vs `cube48opt3` Init ABI & Pinned Checksums:**
  - `init(mode, nThreads)`: `-1` (`CUBE48OPT_INIT_MODE_STATUS`), `0` (`CUBE48OPT_INIT_MODE_LOAD`, warm load from `_get_mem_ptr()` — fails fast in ~83 ms with `rc = 1` on corrupt `cube48opt3` cache without triggering regeneration), `1` (`CUBE48OPT_INIT_MODE_FULL`, cold generation).
  - `cube48opt1` (`h48prun01.dat`, `30_401_280` bytes): BFS cold start + warm load both emit `Avg: 9.605, 117567450 entry, checksum=0x780e1cba ok` (`emitsColdStartChecksum: true`).
  - `cube48opt3` (`h48prun31h3.dat`, `243_210_240` bytes, desktop default): hash-table cold start emits `use hash table`, `small table init end, depth=6, size=0`, and `handled X%, node_cnt=Y` (may stop before `100%` under multi-threading) with **NO** `Avg:` or `checksum=` (`emitsColdStartChecksum: false`). Warm load via `init(0, threads)` emits `Avg: 10.422, 940539600 entry, checksum=0x8185c3b4 ok` (SLEB128-embedded in `cube48opt3.wasm` at offset `26738`).
- **Cold-Start Health Gate & Progress Streaming:**
  - Require **all four** conditions before calling `tableCache.persistFrom(...)`: (1) `mod.init(1, threads) === 0`, (2) `status.hashTableInit && status.progressObserved`, (3) `mod.init(-1, 1) === 0`, and (4) `hasNonZeroTableBytes(mod.HEAPU8, persistPtr, tableSize)`.
  - Stream incremental `{ phase: 'initializing', nodesExplored, elapsedMs, message }` progress updates parsed from `handled X%` (`table-progress`) stdout lines during first-time builds.
- **Zero-Cheat `FaceletString` Bridge:** Inside `optimal.worker.ts`, validate `facelets`, run in-worker pure-TS Kociemba `search.ts` to get solution `S`, compute `canonicalScramble = formatMoves(invertMoves(S))`, invoke `cur_solver.solve_scramble(canonicalScramble, nThreads, 1, 1)`, parse Emscripten `print` lines via `parseCube48OptOutputLine`, and verify `isSolved(applyMoves(fromFacelets(facelets), optMoves)) === true` before resolving `isProvablyOptimal: true`.
- **Lazy Init & Chunked IndexedDB Cache (`tableCache.ts`):** Never spawn `optimal.worker.ts` until Optimal mode is requested. Persist/restore 64 MB `Uint8Array` chunks in `turn20_cubeopt_tables_v1` keyed by `table_name` + exact byte length; swallow quota/IDB errors non-fatally.
- **Hard Cancel `< 100ms`:** Bind `options.signal` abort directly to `worker.terminate()`, reject immediately with `DOMException('Aborted', 'AbortError')`, null the worker handle, and lazily respawn on next request.
- **Mandatory Multi-Tier Verification:** Any change to `src/solvers/optimal/**` MUST verify **both** `cube48opt1` AND `cube48opt3` (cold start, IndexedDB warm restore, corrupt-cache fast fail, and optimal solve).

## 4. Unified Orchestrator (`src/solvers/index.ts`)

- UI (`src/ui/**`, `src/App.tsx`) MUST import solvers **only** via `src/solvers` barrel or `src/solvers/types.ts` (never deep `src/solvers/*/*`).
- `SolverOrchestrator` enforces single-flight active-solve cancellation (starting a new solve aborts any prior active solve), lazy Optimal init, capability reporting, and clean `dispose()`.
