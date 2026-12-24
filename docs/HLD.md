# Turn20 — High-Level Design (HLD v2)

> [!NOTE]
> This document is the authoritative High-Level Design specification for Turn20, capturing the aligned architecture decisions:
> - **Fast Mode:** Custom pure-TypeScript Kociemba Two-Phase IDA\* solver built from scratch in a Web Worker.
> - **Optimal Mode:** **Option A — Browser WASM (`cubeopt-wasm`)** in a dedicated Web Worker (100% client-side).
> - **Tooling:** `pnpm` in WSL 2 (native WSL 2 Linux filesystem repository root) with TypeScript strict mode (`strict: true`, `noUncheckedIndexedAccess: true`).

---

## 1. Executive Summary & Benchmark Objectives

- **Project Goal:** Build **Turn20**, an interactive, browser-based 3D Rubik's Cube application featuring a decoupled deterministic cube engine, a dual-mode solver (toggleable between a **custom Fast / Near-Optimal** Kociemba Two-Phase solver and a **Provably Optimal** WASM IDA\* solver), and a variable-speed solve simulation timeline with full playback controls.
- **Agent-First Benchmark Purpose:** Designed as an end-to-end validation benchmark for developing in **Google Antigravity App connected to Windows Subsystem for Linux (WSL 2)**. It intentionally tests four areas where coding agents frequently struggle:
  - **Spatial Math vs. Logical State Separation:** Preventing 3D rendering transforms and quaternion drift from corrupting logical cube state.
  - **Algorithmic Rigor (No Shortcuts):** Enforcing genuine state-based solving from a 54-facelet representation—including implementing Kociemba's Two-Phase coordinate/pruning-table IDA\* search from first principles rather than relying on external packages or reversing scramble history.
  - **Async Concurrency & Cancellation:** Managing long-running Web Workers / WebAssembly pruning tables, live search depth telemetry, and clean cancellation.
  - **WSL-to-Windows Full-Loop Verification:** Running the Vite dev server and test suite natively in WSL while verifying live WebGL rendering, console health, and UI interactions through the Antigravity browser agent.

---

## 2. Requirements

### 2.1 Functional Requirements

- **Interactive 3D Cube:** Render a 3×3×3 cube with `OrbitControls` camera manipulation, face rotations via keyboard shortcuts (standard Singmaster notation: `U`, `D`, `L`, `R`, `F`, `B` plus prime `'` and double `2` modifiers), and on-screen move controls.
- **Scrambling & State Reset:** Generate mathematically valid random-state scrambles (or move-based scrambles stripped of history before solving), plus one-click **Reset to Solved** and **Reset to Scramble**.
- **Dual-Mode Solver Toggle:**
  - **Fast (Near-Optimal — Custom Kociemba):** Uses our own pure-TypeScript Kociemba Two-Phase IDA\* solver in a Web Worker to produce ~18–21 HTM solutions in ~10–80 ms.
  - **Optimal (Shortest Path — Browser WASM):** Uses `cubeopt-wasm` (`cube48opt`) in a Web Worker to find a provably minimal Half-Turn Metric (HTM) solution (≤ 20 moves), streaming search depth progress and supporting mid-search cancellation.
- **Same-Scramble Comparison:** Cache the starting scrambled 54-facelet snapshot so users can solve the exact same scramble in Fast mode, switch to Optimal mode, compare move counts and solve times side-by-side, and replay either solution.
- **Variable-Speed Solve Simulation:**
  - Speed presets (`0.25x`, `1x`, `2x`, `5x`, `10x`, `Instant`) plus a continuous speed slider that updates playback pace smoothly mid-solve without aborting or misaligning an active rotation.
  - Full transport controls: Play, Pause, Step Forward, Step Backward (inverse move), Reset to Scramble, and clickable move pills in the notation bar to scrub directly to any step index.
- **Solvability Validation:** Validate any arbitrary 54-facelet state before solving (length, valid alphabet, piece counts, fixed centers, corner orientation sum $\equiv 0 \pmod 3$, edge orientation sum $\equiv 0 \pmod 2$, and corner/edge permutation parity match).

### 2.2 Non-Functional Requirements

- **Rendering Performance:** Smooth 60 FPS WebGL rendering with zero main-thread blocking during pruning table initialization or solver search.
- **Zero Cumulative Drift:** Guaranteed geometric accuracy after hundreds of consecutive turns, rapid scrubbing, or 10x playback.
- **Strict Decoupling:** Headless domain logic (`src/core/`), custom Fast solver math (`src/solvers/kociemba/`), and timeline logic (`src/playback/`) must have zero imports from React, Three.js, or DOM APIs so they run cleanly in Node/Vitest inside WSL.
- **100% Client-Side Execution:** No backend server required; all solving runs in browser Web Workers (with IndexedDB/OPFS caching for pruning tables).
- **WSL 2 Ergonomics:** Repository lives natively inside the Linux filesystem (WSL 2 Linux filesystem repository root), managed with `pnpm`, with fast Vite HMR and localhost access over WSL mirrored networking.

---

## 3. System Architecture

The system follows a strict four-layer unidirectional architecture:

```mermaid
flowchart TD
  UI["4. 3D Scene & UI Presentation (src/scene, src/ui)"] --> PB["3. Playback & Timeline Controller (src/playback)"]
  PB --> CORE["1. Headless Cube Core (src/core)"]
  PB --> ORCH["2. Solver Orchestration (src/solvers)"]
  ORCH -->|"FaceletString only"| FAST["Fast Worker: Custom TS Kociemba Two-Phase"]
  ORCH -->|"FaceletString only"| OPT["Optimal Worker: cubeopt-wasm (H48 IDA*)"]
  FAST -.->|"Shared cubie math types"| CORE
```

| Layer | Directory | Responsibility | Allowed Dependencies |
| :--- | :--- | :--- | :--- |
| **1. Headless Cube Core** | `src/core/` | Deterministic 3×3×3 cubie & facelet model, Singmaster notation parser/inverter, 18 HTM move operators, 54-facelet serializer, solvability/parity validator, 3D cubie transform projector | None (Pure TypeScript) |
| **2. Solver Orchestration** | `src/solvers/` | Unified async `SolverAdapter` interface, Web Worker lifecycle, cancellation, progress telemetry, custom Kociemba Two-Phase solver, and `cubeopt-wasm` Optimal adapter | `src/core/` types & cubie helpers, Web Workers / WASM / IndexedDB |
| **3. Playback & Timeline Controller** | `src/playback/` | Pure-TS finite state machine managing cached scramble snapshot, solution move list, cursor index, serialized animation queue, speed-to-duration mapping, deterministic scrubbing, and comparison cache | `src/core/`, `src/solvers/` |
| **4. 3D Scene & UI Presentation** | `src/scene/` & `src/ui/` | Three.js / React Three Fiber 27-cubie mesh renderer, temporary pivot-group rotation animation, snap-to-grid finalizer, HUD controls, comparison card, and notation bar | React, Three.js, R3F, Drei, Tailwind CSS, `src/playback/` |

### 3.1 Data Flow Summary

1. **User Action / Scramble:** UI dispatches a move or scramble request to the Playback Controller / Headless Core, producing a canonical 54-character `FaceletString` (`URFDLB` order) and updating `scrambleSnapshot`.
2. **Solve Request:** User selects **Fast** or **Optimal** mode and triggers Solve. The Solver Orchestrator sends **only** the 54-character `FaceletString` (never move history) to the active adapter running off the main thread.
3. **Progress & Result:** The worker streams live `SolveProgress` events (table init, current IDA\* depth, nodes explored, elapsed ms) and resolves with a validated `Move[]` sequence, elapsed milliseconds, and `isProvablyOptimal` flag.
4. **Simulation & Scrubbing:** The Playback Controller drives the 3D Scene via an ordered animation queue. Each completed move commits to the logical state and snaps all 9 affected cubies to integer grid coordinates and exact 90° orthogonal quaternions.

---

## 4. Detailed Component Design

### 4.1 Headless Cube Core (`src/core/`)

- **Canonical Coordinate Convention (WCA + Three.js Right-Handed):**
  Aligning Core axes with Three.js right-handed space eliminates any translation layer between logical state and 3D rendering:
  - `+Y` = **U** (Up — White) | `-Y` = **D** (Down — Yellow)
  - `+X` = **R** (Right — Red) | `-X` = **L** (Left — Orange)
  - `+Z` = **F** (Front — Green) | `-Z` = **B** (Back — Blue)
- **Dual State Representation:**
  - **Cubie Coordinate Representation (Internal Canonical):**
    - `cp: Uint8Array` (length 8 — corner permutation `0..7`: `URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB`)
    - `co: Uint8Array` (length 8 — corner orientation `0..2`, mod 3 relative to U/D axis)
    - `ep: Uint8Array` (length 12 — edge permutation `0..11`: `UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR`)
    - `eo: Uint8Array` (length 12 — edge orientation `0..1`, mod 2)
    - Why cubie-primary: move composition, parity checks, 3D cubie transform projection, and Kociemba coordinate extraction all operate directly on `cp`/`co`/`ep`/`eo` with zero glue code.
  - **54-Char `FaceletString` (Universal Boundary Contract):**
    - Standard Kociemba `URFDLB` ordering (`U1..U9`, `R1..R9`, `F1..F9`, `D1..D9`, `L1..L9`, `B1..B9`) with deterministic bidirectional `toFacelets()` / `fromFacelets()` conversion.
- **Anti-Cheat Contract:** The solver boundary accepts strictly a `FaceletString`. Automated tests verify that freshly constructed random-state facelets with zero move history—and distinct move sequences reaching the same state—produce valid solutions bringing `CubeState.isSolved()` to `true`.

### 4.2 Dual-Mode Solver Engine (`src/solvers/`)

| Attribute | Fast Mode (Custom Kociemba Two-Phase) | Optimal Mode — Option A (Browser WASM) |
| :--- | :--- | :--- |
| **Algorithm** | Custom Kociemba Two-Phase IDA\* | IDA\* with 48-way symmetry H48 pruning tables |
| **Implementation** | Built from scratch in pure TypeScript (`src/solvers/kociemba/`) running in a dedicated Web Worker | [`cubeopt-wasm`](https://github.com/cs0x7f/cubeopt-wasm) (`cube48opt` tier) in a dedicated Web Worker |
| **Memory / Table Footprint** | ~5–6 MB flat TypedArrays | ~30–486 MB browser RAM (configurable tier; default ~243 MB `opt3` or browser-safe tier) |
| **Init Time** | ~150–300 ms one-time BFS table build (optional IndexedDB cache) | Lazy-loaded on first Optimal toggle + IndexedDB / OPFS table caching |
| **Typical Solve Latency** | ~10–80 ms | ~5–10 s (longer on rare 19–20 move scrambles) |
| **Optimality Guarantee** | Near-optimal (~18–21 HTM) | Provably optimal (≤ 20 HTM) |
| **Telemetry & Cancellation** | Native `currentDepth`, `nodesExplored`, Phase 1/2 updates, cooperative `AbortSignal` + worker cancel | Live depth/elapsed telemetry; hard cancellation via `worker.terminate()` + lazy respawn |

#### Custom Fast Solver Architecture (`src/solvers/kociemba/`)

- **Phase 1 ($G_0 \to G_1$):** Reduces any valid cube into $G_1 = \langle U, D, R^2, L^2, F^2, B^2 \rangle$ using three coordinates:
  - Corner orientation (`twist`: $0..2186$, $3^7 = 2{,}187$)
  - Edge orientation (`flip`: $0..2047$, $2^{11} = 2{,}048$)
  - UD-slice edge combination (`slice`: $0..494$, $\binom{12}{4} = 495$)
  - Move tables: `twistMove` ($2187 \times 18$), `flipMove` ($2048 \times 18$), `sliceMove` ($495 \times 18$)
  - Pruning tables (BFS-populated `Uint8Array`): `sliceTwistPrune` ($495 \times 2187 \approx 1.08\text{ MB}$) and `sliceFlipPrune` ($495 \times 2048 \approx 1.01\text{ MB}$)
- **Phase 1 → Phase 2 Transition:** At each Phase 1 goal node, apply the $\le 12$ Phase 1 moves directly to lightweight `cp`/`ep` byte arrays to extract exact Phase 2 coordinates cleanly (eliminating fragile `urToUl`/`ubToDf` merge tables while costing nanoseconds per leaf).
- **Phase 2 ($G_1 \to I$):** Solves inside $G_1$ using only the 10 subgroup moves $\{U, U', U^2, D, D', D^2, R^2, L^2, F^2, B^2\}$:
  - Corner permutation (`cp`: $0..40319$, $8! = 40{,}320$)
  - UD-edge permutation (`udep`: $0..40319$, $8! = 40{,}320$)
  - UD-slice edge permutation (`sp`: $0..23$, $4! = 24$)
  - Move tables: `cpMove` ($40320 \times 10$), `udepMove` ($40320 \times 10$), `spMove` ($24 \times 10$)
  - Pruning tables: `sliceCpPrune` ($24 \times 40320 \approx 968\text{ KB}$) and `sliceUdepPrune` ($24 \times 40320 \approx 968\text{ KB}$)
- **Anytime Tightening:** Returns immediately if a solution $\le 20$ moves is found; otherwise continues tightening up to a short time budget (e.g., 50–100 ms) to consistently deliver ~18–21 HTM solutions.
- **Transport-Agnostic Extension Point:** `SolverAdapter` remains transport-agnostic so an optional local WSL native bridge (Option B: `nissy-core` / `twsearch`) could still be plugged in later without touching Playback, Scene, or UI.

#### Browser WASM Optimal Solver (`src/solvers/optimal/`)

- Runs `cubeopt-wasm` strictly off the main thread in a dedicated Web Worker.
- Vite dev & preview servers configure cross-origin isolation headers (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`) so `SharedArrayBuffer` / multi-threaded WASM works cleanly if supported by the chosen module build.
- Tables are lazy-initialized only when the user selects Optimal mode and cached in IndexedDB / OPFS across reloads.
- Because synchronous IDA\* search inside WASM cannot always yield mid-branch, cancelling calls `worker.terminate()` and lazily respawns the worker on the next request.

### 4.3 Playback & Timeline Controller (`src/playback/`)

- **Serialized Animation Queue:** Serializes all moves (manual turns, animated scrambles, step actions, and solver playback) so overlapping slice rotations are structurally impossible.
- **Speed Mapping:**
  - Maps `speedMultiplier` (`0.25x` to `10x`) to quarter-turn duration: `1x = 300 ms`, `0.25x = 1200 ms`, `2x = 150 ms`, `5x = 60 ms`, `10x = 30 ms`, `Instant (Infinity) = 0 ms` (direct state snap).
  - Double turns (`R2`, `U2`, etc.) use `1.35×` quarter-turn duration rather than `2.0×` to mimic natural physical momentum.
  - Adjusting the speed slider mid-solve smoothly updates remaining and upcoming turn durations without cancelling or snapping an in-flight rotation.
- **Deterministic Scrubbing:** Clicking step index $k$ in the notation bar cancels any active tween, recomputes `applyMoves(scrambleSnapshot, solution.slice(0, k))` in `src/core/`, and rehydrates all 27 cubie transforms directly from Core.

### 4.4 3D Visualization Layer (`src/scene/`)

- **27-Cubie Mesh Architecture:** 26 visible outer cubies (beveled dark body + high-contrast WCA sticker planes) + 1 inner core block.
- **Pivot-Group Animation Pattern:**
  1. When a move starts (e.g., `R`), select the 9 cubie meshes whose integer grid coordinate satisfies `x === 1`.
  2. Attach those 9 meshes to a temporary `THREE.Group` pivot at `(0, 0, 0)` via `pivot.attach(cubie)`.
  3. Interpolate pivot rotation along the move axis over the computed duration with ease-in-out easing (switching to linear easing above `5x` for crisp speedcuber motion).
  4. On completion, re-attach all 9 cubies back to the cube root group.
  5. **Snap-to-Grid Guarantee:** Snap each cubie's `(x, y, z)` position to exact integers `(-1, 0, 1)` and snap its quaternion to the nearest exact 90° orthogonal rotation matrix (verified against Core state).

---

## 5. Key Data Contracts (TypeScript Interfaces)

```ts
// Canonical 54-character facelet string in URFDLB order
export type FaceletString = string;

export type Face = 'U' | 'D' | 'L' | 'R' | 'F' | 'B';
export type Modifier = '' | "'" | '2';
export type Move = `${Face}${Modifier}`;

export type SolverMode = 'fast' | 'optimal';

export interface ValidationResult {
  valid: boolean;
  error?: string;
  code?:
    | 'INVALID_LENGTH'
    | 'INVALID_CHAR'
    | 'INVALID_CENTERS'
    | 'INVALID_COLOR_COUNTS'
    | 'INVALID_CUBIE'
    | 'CORNER_TWIST_PARITY'
    | 'EDGE_FLIP_PARITY'
    | 'PERMUTATION_PARITY';
}

export interface SolveProgress {
  phase: 'initializing' | 'searching' | 'done' | 'cancelled' | 'error';
  subPhase?: 'phase1' | 'phase2';
  currentDepth?: number;
  nodesExplored?: number;
  bestMoveCount?: number;
  elapsedMs: number;
  message?: string;
}

export interface SolveResult {
  mode: SolverMode;
  moves: Move[];
  moveCount: number;
  solveTimeMs: number;
  isProvablyOptimal: boolean;
}

export interface SolverAdapter {
  readonly mode: SolverMode;
  init(onProgress?: (p: SolveProgress) => void): Promise<void>;
  solve(
    facelets: FaceletString,
    options: { signal: AbortSignal; onProgress?: (p: SolveProgress) => void }
  ): Promise<SolveResult>;
  dispose(): void;
}

export interface PlaybackState {
  scrambleSnapshot: FaceletString;
  solution: Move[];
  cursorIndex: number; // 0 = at scramble, solution.length = solved
  status: 'idle' | 'playing' | 'paused';
  speedMultiplier: number; // 0.25 to 10, or Infinity for Instant
  comparisonCache: Partial<Record<SolverMode, SolveResult>>;
}
```

---

## 6. UI Layout & User Experience

- **Primary Viewport (Center):** Full-bleed interactive 3D WebGL canvas with soft studio lighting, beveled cubie geometry, high-contrast standard WCA sticker colors, and `OrbitControls`.
- **Control Panel (Right Side / Dock):**
  - **Cube Actions:** Scramble, Reset to Solved, Manual Move Pad (`U`/`D`/`L`/`R`/`F`/`B` + Shift/toggle for prime `'` and double `2`) + keyboard shortcut legend.
  - **Solver Controls:** Segmented toggle (**Fast — Custom Kociemba** vs. **Optimal — Shortest Path WASM**), Solve / Cancel button, live phase/depth/nodes & elapsed timer indicator.
  - **Comparison Card:** Displays Fast vs. Optimal metrics side-by-side for the current scramble (e.g., *"Fast: 19 moves in 24 ms"* vs. *"Optimal: 17 moves in 5.8 s"*) with one-click buttons to load either path into the simulator.
- **Simulation & Notation Bar (Bottom):**
  - Transport controls: Reset to Scramble, Step Back, Play/Pause, Step Forward.
  - Continuous speed slider + quick preset chips (`0.25x`, `1x`, `2x`, `5x`, `10x`, `Instant`).
  - Interactive move pill strip highlighting completed, active, and upcoming moves—clicking any pill scrubs directly to that step.

---

## 7. Tech Stack & Repository Layout

### 7.1 Tech Stack

- **Runtime & Build:** Node.js v24 (NVM in WSL 2), `pnpm`, Vite, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`)
- **UI & 3D:** React, Three.js, `@react-three/fiber`, `@react-three/drei`, Tailwind CSS
- **Solvers:** Custom pure-TypeScript Kociemba Two-Phase Web Worker (Fast) + `cubeopt-wasm` Web Worker (Optimal)
- **Testing & Verification:** Vitest (headless core, playback, and solver unit/property tests), Antigravity Built-In Browser Agent (visual & WebGL E2E verification)

### 7.2 Planned Directory Structure

```text
turn_twenty/
├── src/
│   ├── core/                # Pure TS cubie/facelet model, notation, moves, parity validator
│   │   ├── types.ts
│   │   ├── constants.ts     # WCA axes, facelet indices, base move permutations
│   │   ├── notation.ts      # Singmaster parse/format/invert
│   │   ├── cube.ts          # CubeState, applyMove(s), facelet<->cubie, random-state scramble
│   │   ├── validator.ts     # 54-facelet & parity validator
│   │   └── index.ts
│   ├── solvers/             # SolverAdapter contract + worker orchestration
│   │   ├── types.ts
│   │   ├── kociemba/        # Custom pure-TS Two-Phase solver (coords, tables, IDA*, worker)
│   │   │   ├── coords.ts
│   │   │   ├── tables.ts
│   │   │   ├── search.ts
│   │   │   ├── kociemba.worker.ts
│   │   │   └── adapter.ts
│   │   ├── optimal/         # Browser WASM optimal solver (cubeopt-wasm worker + cache)
│   │   │   ├── optimal.worker.ts
│   │   │   └── adapter.ts
│   │   └── index.ts
│   ├── playback/            # Timeline FSM, animation queue, speed mapper, scrubbing
│   ├── scene/               # R3F 3D cube, cubie geometry, pivot animator, snap-to-grid
│   ├── ui/                  # Control dock, comparison card, transport & notation bar
│   └── App.tsx
├── tests/
│   ├── core.test.ts         # Group-theory invariants, 18-move facelet maps, parity tests
│   ├── kociemba.test.ts     # Coordinate bijection, pruning table bounds, random-state solves
│   ├── solvers.test.ts      # History-stripped solving, optimality checks, AbortSignal cancel
│   └── playback.test.ts     # Queue serialization, speed mapping, deterministic scrubbing
├── vite.config.ts           # WSL server config + COOP/COEP headers for WASM threads
└── package.json
```

---

## 8. Phased Implementation Plan & Verification Gates

| Phase | Deliverables | Exit Criteria / Verification Gate |
| :--- | :--- | :--- |
| **Phase 1: Scaffold & Headless Core** | `pnpm` + git init, Vite/React/TS/Tailwind/R3F/Vitest setup; `src/core/` (cubie model, Singmaster parser/inverter, 54-facelet serializer, parity validator, 3D cubie transform projector) | `tsc --noEmit` clean; `vitest run` passes 100%: identity invariants ($X^4 = I$, $(R U R' U')^6 = I$, $(R U)^{105} = I$), all 18 single-move facelet maps verified, move inversion & facelet↔cubie round-trips, all invalid parity/sticker rejections, zero React/Three/DOM imports |
| **Phase 2: 3D Renderer & Queue** | 27-cubie Three.js/R3F scene, `OrbitControls`, manual move controls + keyboard shortcuts, pivot-group animator, snap-to-grid finalizer, serialized animation queue | 100 rapid random moves produce zero visual misalignment; logical Core facelets match visual 3D face colors |
| **Phase 3: Custom Fast & WASM Optimal Solvers** | Custom pure-TS Kociemba Two-Phase solver + Web Worker (`src/solvers/kociemba/`); Browser WASM Optimal adapter (`cubeopt-wasm` worker + IndexedDB cache); live progress telemetry & cancellation UI | Solving 50+ freshly generated random-state 54-facelet cubes (zero move history) via Fast solver produces verified ≤ 22 HTM solutions in < 100 ms; Optimal solver finds provably minimal HTM solutions and `Cancel` cleanly terminates mid-search |
| **Phase 4: Simulation Timeline & Comparison** | Variable-speed slider (`0.25x`–`10x` + `Instant`), Play/Pause/Step/Reset/Scrub, interactive move pills, same-scramble Fast vs. Optimal comparison card | Mid-solve speed changes never stall or misalign slices; scrubbing to arbitrary move indices matches exact Core state; both Fast and Optimal paths replay cleanly from cached `scrambleSnapshot` |
| **Phase 5: WSL + Antigravity E2E Benchmark** | Live Vite server in WSL, Antigravity browser agent visual & interactive verification, console/WebGL health audit | Zero browser console or WebGL errors; end-to-end Scramble → Fast Solve → Optimal Solve → Variable-Speed Playback & Scrub verified via live browser screenshots |

---

## 9. Key Technical Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Floating-Point / Quaternion Drift** | Cubies slowly misalign or wrong slices rotate after repeated turns | Enforce integer coordinate snapping (`-1, 0, 1`) and exact 90° orthogonal quaternion snapping at the end of every move; keep `src/core/` as single source of truth |
| **Custom Kociemba Table / Coordinate Bugs** | Wrong pruning bounds (non-admissible heuristic) or invalid Phase 1→2 transition causing missed or wrong solutions | Unit-test every coordinate encoder/decoder bijection, verify pruning table admissibility on known-depth cubes, and property-test 100+ random states verifying `applyMoves(solution).isSolved() === true` |
| **WASM Optimal Solver RAM / COOP-COEP Setup** | `SharedArrayBuffer` unavailable or browser tab memory pressure on large pruning tables | Configure COOP/COEP headers in `vite.config.ts`; lazy-load WASM tables only on Optimal toggle; select browser-safe tier with IndexedDB/OPFS caching; keep `SolverAdapter` swappable |
| **Unresponsive Optimal Search on Hard Scrambles** | Search hangs on rare 19–20 move scrambles | Run strictly in a dedicated Web Worker with live depth/elapsed telemetry, soft timeout indicator, and instant hard cancellation via `worker.terminate()` |
| **Agent "Reverse Scramble" Shortcut** | Invalid benchmark; solver fails on arbitrary states | Enforce `FaceletString`-only `SolverAdapter` signature and test exclusively with freshly constructed random-state facelets carrying zero move history |
| **Overlapping Input Race Conditions** | Clicking moves or scrubbing mid-animation breaks pivot reparenting | Route all mutations through a single serialized Playback Animation Queue; scrubbing cancels/snaps cleanly and rehydrates transforms directly from Core state |
