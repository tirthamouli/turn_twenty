---
name: turn20-cube-core
description: "Headless 3x3x3 Rubik's Cube core invariants: WCA right-handed axes, cubie/facelet bijection, Singmaster notation, 8-code parity validation, random-state scrambler, and 27-cubie 3D projection."
---

# Turn20 — Layer 1 Headless Cube Core (`src/core/`)

Use this skill whenever authoring, testing, or reviewing `src/core/**` (`types.ts`, `constants.ts`, `notation.ts`, `cube.ts`, `validator.ts`, `transforms.ts`, `index.ts`) or `evals/m1-core.eval.ts`.

## 1. Strict Isolation & Module Boundary

- `src/core/**` may import **only** from `src/core/**`.
- **Zero** imports or references to `react`, `react-dom`, `three`, `@react-three/*`, `window`, `document`, `indexedDB`, `Worker`, `self.postMessage`, or upper layers (`src/solvers`, `src/playback`, `src/scene`, `src/ui`).
- Export pure shared solver data contracts (`SolverMode`, `SolveProgress`, `SolveResult`) from `src/core/types.ts` alongside `Face`, `Modifier`, `Move`, `FaceletString`, `CubieState`, `ValidationResult`, and `CubieTransform` so Layer 3 (`src/playback/`) never requires forward imports.
- Inject deterministic PRNG (`() => number`) into scramblers; never call `Date.now()` or unseeded `Math.random()` inside pure deterministic logic when a seed/RNG can be injected.

## 2. Canonical WCA Right-Handed Coordinate System

Core axes match Three.js right-handed coordinates 1:1 (zero coordinate translation layer):

- `+Y = U` (Up — White `#F6F7F9`) | `-Y = D` (Down — Yellow `#FFD500`)
- `+X = R` (Right — Red `#C41E3A`) | `-X = L` (Left — Orange `#FF5800`)
- `+Z = F` (Front — Green `#009E60`) | `-Z = B` (Back — Blue `#0051BA`)

Clockwise quarter turns (`U`, `D`, `L`, `R`, `F`, `B`) follow standard Singmaster / WCA right-hand rule looking straight at the named face from outside the cube (e.g., `R` rotates `-90°` around `+X`; `L` rotates `+90°` around `-X` = `+90°` around `+X`? Verify sign: looking from `-X` toward origin, CW around `-X` is `+90°` around `+X`! Always verify all 6 faces with hardcoded 54-char facelet fixtures).

## 3. Canonical Cubie ↔ 54-Char `URFDLB` Facelet Representation

- **Internal Canonical Cubie Arrays (`Uint8Array`):**
  - `cp` (len 8): `0..7` = `URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB`
  - `co` (len 8): `0..2` (mod 3 relative to U/D axis; 0 = U/D sticker on U/D face, 1 = CW twist, 2 = CCW twist)
  - `ep` (len 12): `0..11` = `UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR`
  - `eo` (len 12): `0..1` (mod 2; U/D moves preserve `eo`, R/L preserve `eo`, F/B flip their 4 edges in standard Kociemba convention)
- **54-Char `FaceletString` (`URFDLB` order):** `U1..U9` (0..8), `R1..R9` (9..17), `F1..F9` (18..26), `D1..D9` (27..35), `L1..L9` (36..44), `B1..B9` (45..53). Centers sit at indices `4 (U), 13 (R), 22 (F), 31 (D), 40 (L), 49 (B)`.
- **Bijection Invariant:** `fromFacelets(toFacelets(state))` MUST equal `state` identically for solved, all 18 single moves, and arbitrary valid states.

## 4. Singmaster Notation & Presets (`src/core/notation.ts`, `src/core/cube.ts`)

- Valid 18 HTM moves: `{U, D, L, R, F, B} × {'', "'", '2'}`. Reject unknown tokens (`X`, `R3`, lowercase `r`) with a typed domain error.
- `invertMove(invertMove(m)) === m`; `invertMoves([R, U, F2])` → `[F2, U', R']`.
- `normalizeMoves` merges consecutive same-face moves (`[R, R] → [R2]`, `[R, R'] → []`, `[R2, R] → [R']`) and simplifies opposite-face commuting pairs cleanly.
- `plainEnglishMoveLabel(m)` maps all 18 moves to friendly labels (e.g., `F2 → "Front 180° (F2)"`, `U' → "Top Counter-Clockwise (U')"`).
- **Scramblers & Classic Presets:**
  - `generateRandomStateCube(rng)`: uniform valid random cubie state (even total permutation parity, zero twist/flip sum) with **zero** move history.
  - `generateEasyScramble(length = 7, rng)`: 6–8 non-canceling moves from solved (no consecutive same-face or redundant opposite-face cancellations; non-solved result).
  - Classic presets: `Checkerboard` (`R2 L2 U2 D2 F2 B2`), `Superflip` (20 HTM: all 12 `eo[i] === 1`, identity permutations, `co[i] === 0`), `Cube-in-a-Cube` (`F L F U' R U F2 L2 U' L' B D' B' L2 U`).

## 5. Eight-Code Solvability Validator (`src/core/validator.ts`)

Check in deterministic order and return `{ valid: false, code, error }` on failure:
1. `INVALID_LENGTH` (length ≠ 54)
2. `INVALID_CHAR` (chars outside `[URFDLB]`)
3. `INVALID_CENTERS` (indices `4,13,22,31,40,49` ≠ `U,R,F,D,L,B`)
4. `INVALID_COLOR_COUNTS` (each of `U,R,F,D,L,B` must appear exactly 9 times)
5. `INVALID_CUBIE` (impossible corner/edge color sticker combination or duplicate cubie)
6. `CORNER_TWIST_PARITY` ($\sum co \not\equiv 0 \pmod 3$)
7. `EDGE_FLIP_PARITY` ($\sum eo \not\equiv 0 \pmod 2$)
8. `PERMUTATION_PARITY` (corner permutation parity ≠ edge permutation parity)

## 6. 27-Cubie 3D Transform Projector (`src/core/transforms.ts`)

- `projectCubieTransforms(cube)` returns exact 27 cubie records (26 outer + 1 inner core at `(0,0,0)`) with integer `(x, y, z) ∈ {-1, 0, 1}` and exact 90° orthogonal unit quaternions `(qx, qy, qz, qw)`.
- **Parity Proof:** Rotating every cubie's home sticker normals by its projected quaternion MUST reproduce all 54 characters of `toFacelets(cube)` bit-for-bit across all 18 single moves and random scrambles.

## 7. Mandatory Mathematical Verification Checks

- Group laws: $X^4 = I$ (all 6 faces), $(R U R' U')^6 = I$, $(R U)^{105} = I$, $M \cdot M^{-1} = I$ (all 18 moves).
- All 18 single moves from solved verified against explicit hardcoded 54-char `URFDLB` strings.
- Bounds safety under `noUncheckedIndexedAccess`: validate `Uint8Array` / table indices explicitly; never use `!` or `as number`.
