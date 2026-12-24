---
name: turn20-r3f-cube-playback
description: "Turn20 headless Playback FSM and R3F 3D scene rules: serialized animation queue, speed presets, deterministic scrubbing, pivot.attach() slice rotation, integer + 90-deg quaternion snap-to-grid, and ref discipline."
---

# Turn20 — Layer 3 Playback & Layer 4a 3D R3F Scene (`src/playback/`, `src/scene/`)

Use this skill whenever authoring, testing, or reviewing `src/playback/**`, `src/scene/**`, or `evals/m2-playback-drift.eval.ts`.

## 1. Strict Layer Boundaries

- **`src/playback/**` (Layer 3 — Headless Pure TS):**
  - Allowed imports: `src/core/**`, `src/playback/**`, and optionally `src/solvers/types.ts`.
  - Forbidden: `react`, `react-dom`, `three`, `@react-three/*`, `window`, `document`, `Worker`, `indexedDB`, `src/scene/**`, `src/ui/**`, `src/solvers/kociemba/**`, `src/solvers/optimal/**`.
- **`src/scene/**` (Layer 4a — 3D Visualization):**
  - Allowed imports: `src/core/**`, `src/playback/**`, `src/scene/**`, React, Three.js, `@react-three/fiber`, `@react-three/drei`.
  - Forbidden: `src/solvers/**`, `src/ui/**`.

## 2. Headless Playback FSM & Speed Mapping (`src/playback/`)

- **Serialized Animation Queue:** All mutations (manual turns, animated scrambles, step forward/backward, solver playback) flow through one ordered queue with at most **one** `activeAnimation` in flight — overlapping slice rotations are structurally impossible.
- **Exact Speed-to-Duration Curve (`src/playback/speed.ts`):**
  - Quarter turn (`90°`): `300ms / speed` → `0.25x = 1200ms`, `1x = 300ms`, `2x = 150ms`, `5x = 60ms`, `10x = 30ms`, `Infinity (Instant) = 0ms`.
  - Double turns (`U2, D2, L2, R2, F2, B2`): `1.35 × quarterTurnDurationMs` (never `2.0×`).
  - Easing: smooth ease-in-out for `speed <= 5`; crisp linear (`isLinearEasing(speed) === true`) strictly for `speed > 5`.
  - `reducedMotion === true` snaps every move duration to `0ms`.
- **Smooth Mid-Turn Speed Adjustment:** Updating `speedMultiplier` while an animation is active recalculates remaining turn duration proportionally from current progress without aborting or snapping the in-flight rotation.
- **Deterministic Scrubbing (`scrubTo(k)`):** Cancels any active tween, sets `cursorIndex = k`, and recomputes `applyMoves(fromFacelets(scrambleSnapshot), solution.slice(0, k))` from `src/core`.
- **Same-Scramble Comparison Cache:** `comparisonCache: Partial<Record<SolverMode, SolveResult>>` caches both `fast` and `optimal` results for the active `scrambleSnapshot`, switches between them cleanly, and clears stale entries on any new scramble or manual edit.

## 3. 27-Cubie Geometry, Studio Materials & Lighting (`src/scene/`)

- **Studio-Calibrated WCA Palette (`src/scene/materials.ts`):**
  - `U: #F6F7F9` (`roughness: 0.28, metalness: 0.02`)
  - `D: #FFD500`, `R: #C41E3A`, `L: #FF5800`, `F: #009E60`, `B: #0051BA` (`roughness: 0.26, metalness: 0.02`)
  - `Body: #181A1F` beveled dark ABS (`roughness: 0.42, metalness: 0.08`)
- **27 Cubies = 54 Outward Stickers:** 8 corners (3 stickers), 12 edges (2 stickers), 6 centers (1 sticker), 1 core at `(0,0,0)` (0 stickers).
- **Shared Resource Hygiene:** Share geometries and materials across cubies (`dispose={null}` on shared resources) and dispose owned resources cleanly under React 19 `StrictMode` double-mount.
- **Theme-Adaptive Studio Environment (`StudioEnvironment.tsx`):**
  - Use `shadows="percentage"` (Three.js r188 compliant; avoid deprecated soft shadow props).
  - Light mode uses cool-mineral backdrop (`#F3F6FB → #D7DFEC`) so `#F6F7F9` white stickers pop cleanly; Dark mode uses `#111318` + `#232939` radial bloom with cool upper-left rim light.

## 4. Pivot-Group Animation & Zero-Drift Snap-to-Grid (`src/scene/pivotMath.ts`, `PivotAnimator.tsx`)

1. Select the exact 9 cubie meshes matching the face slice (`U: y===1`, `D: y===-1`, `R: x===1`, `L: x===-1`, `F: z===1`, `B: z===-1`).
2. Attach all 9 cubies to a temporary `THREE.Group` pivot at `(0, 0, 0)` using **`pivot.attach(cubie)`** (NEVER `pivot.add`, which breaks world transforms).
3. Interpolate pivot rotation inside `useFrame` using `delta` (NEVER `clock.getElapsedTime()`).
4. **Ref & Allocation Discipline:** Pre-allocate scratch `THREE.Vector3` / `THREE.Quaternion` at module scope; zero `new THREE.*()` allocations and zero React `setState` calls inside `useFrame`.
5. On completion: re-attach all 9 cubies back to the cube root group via `root.attach(cubie)`, reset pivot rotation to identity, commit the move in `PlaybackController`, and run **`finalizeCubieSnap`**:
   - Snap `(x, y, z)` to exact integers `Math.round(coord)` ∈ `{-1, 0, 1}` (normalize `-0` → `0`).
   - Snap quaternion to the exact nearest 90° orthogonal rotation (`max_position_drift === 0`, `max_quaternion_dot_error < 1e-12`).
6. On `scrubTo`, `Instant`, or `prefers-reduced-motion`, instantly rehydrate all 27 cubie transforms from `projectCubieTransforms(coreState)`.

## 5. Viewport & Testing Rules

- `CubeViewport.tsx` exposes camera reset ref, damped `OrbitControls`, `<canvas role="img" aria-label=...>`, and `webglcontextlost` / `webglcontextrestored` listeners.
- **Fast Refresh Component-Only Export Rule:** `CubeViewport.tsx` exports **only** the `CubeViewport` component and TypeScript-only interfaces (`CubeViewportHandle`, `CubeViewportProps`). Keep non-primitive constants (`DEFAULT_CAMERA_POSITION`, `DEFAULT_CAMERA_TARGET`, etc.) in `src/scene/viewportConfig.ts`, re-exported via `src/scene/index.ts`.
- **Zero-Warning Lint Gate:** All `src/scene/**` edits must pass `pnpm lint` (`eslint . --max-warnings 0`) with 0 errors and 0 warnings.
- **Never mount `<Canvas>` in `jsdom`:** test `playback`, `materials`, and `pivotMath` in Vitest `environment: 'node'`; verify live WebGL in Phase 5 Chromium E2E.
