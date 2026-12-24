import { Group } from 'three';
import {
  ALL_MOVES,
  applyMove,
  applyMoves,
  createSolvedCube,
  FACE_NORMALS,
  FACE_OFFSET,
  FACES,
  fromFacelets,
  invertMoves,
  isSolved,
  projectCubieTransforms,
  rotateVecByQuat,
  toFacelets,
} from '../src/core';
import type { CubieTransform, Face, Move, QuatTuple, Rng, Vec3Tuple } from '../src/core';
import {
  createPlaybackController,
  getMoveDurationMs,
  getQuarterTurnDurationMs,
  isLinearEasing,
  SPEED_PRESETS,
} from '../src/playback';
import { ALL_CUBIE_HOME_POSITIONS, getCubieStickers } from '../src/scene/materials';
import {
  finalizeCubieObjectSnap,
  finalizeCubieSnap,
  getMoveRotationSpec,
  measureCubieTransformDrift,
  OCTAHEDRAL_QUATERNIONS,
  quaternionDotError,
  selectSliceCubies,
  setPivotRotationAngle,
  simulatePivotMove,
  snapGridCoordinate,
} from '../src/scene/pivotMath';
import type { EvalCheckResult, EvalMetricValue, EvalSuiteRunOutput } from './types';

const CONSECUTIVE_MOVES_TARGET = 500;
const DETERMINISTIC_SCRUBS_TARGET = 100;
const SCRUB_SOLUTION_LENGTH = 40;
const MAX_QUATERNION_DOT_ERROR = 1e-12;
const NORMAL_EPSILON = 1e-12;
const MID_TURN_SPEED_CHANGE_INTERVAL = 50;
const SCRUB_CANCEL_INTERVAL = 4;

const SEED_CONSECUTIVE_MOVES = 0x2026_1224;
const SEED_SCRUB_STRESS = 0x5c20_b100;

const FINITE_SPEED_PRESETS: readonly number[] = [0.25, 1, 2, 5, 10];
const EXPECTED_QUARTER_TURN_MS: Readonly<Record<string, number>> = {
  '0.25x': 1200,
  '1x': 300,
  '2x': 150,
  '5x': 60,
  '10x': 30,
  Instant: 0,
};

interface HeadlessCubieNode {
  readonly id: string;
  readonly homePosition: Vec3Tuple;
  readonly object: Group;
}

interface HeadlessCubeGraph {
  readonly root: Group;
  readonly pivot: Group;
  readonly cubies: readonly HeadlessCubieNode[];
}

interface RunningDriftStats {
  maxPositionDrift: number;
  maxQuaternionDotError: number;
  maxCenterNormalError: number;
  maxOctahedralSnapError: number;
}

interface ParityStats {
  total: number;
  passed: number;
}

function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b_79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function hasNegativeZero(values: readonly number[]): boolean {
  for (const value of values) {
    if (Object.is(value, -0)) {
      return true;
    }
  }
  return false;
}

function isExactCubieCoord(value: number): boolean {
  return (value === -1 || value === 0 || value === 1) && !Object.is(value, -0);
}

function randomMoveSequence(rng: Rng, length: number): Move[] {
  const moves: Move[] = [];
  for (let i = 0; i < length; i += 1) {
    const idx = Math.floor(rng() * ALL_MOVES.length);
    const move = ALL_MOVES[idx];
    if (move === undefined) {
      throw new RangeError(`Random move index out of range: ${String(idx)}`);
    }
    moves.push(move);
  }
  return moves;
}

function createHeadlessCubeGraph(initialTransforms: readonly CubieTransform[]): HeadlessCubeGraph {
  const root = new Group();
  const pivot = new Group();
  root.add(pivot);

  const cubies: HeadlessCubieNode[] = initialTransforms.map((transform) => {
    const object = new Group();
    object.name = transform.id;
    object.position.set(transform.position[0], transform.position[1], transform.position[2]);
    object.quaternion.set(
      transform.quaternion[0],
      transform.quaternion[1],
      transform.quaternion[2],
      transform.quaternion[3],
    );
    root.add(object);
    return {
      id: transform.id,
      homePosition: transform.homePosition,
      object,
    };
  });

  root.updateMatrixWorld(true);
  return { root, pivot, cubies };
}

function detachAllPivotChildren(graph: HeadlessCubeGraph): void {
  const attached = [...graph.pivot.children];
  for (const child of attached) {
    graph.root.attach(child);
    finalizeCubieObjectSnap(child);
  }
  graph.pivot.rotation.set(0, 0, 0);
  graph.root.updateMatrixWorld(true);
}

function rehydrateGraphFromTransforms(
  graph: HeadlessCubeGraph,
  transforms: readonly CubieTransform[],
): void {
  if (graph.cubies.length !== transforms.length) {
    throw new RangeError(
      `Cubie graph size mismatch: ${String(graph.cubies.length)} vs ${String(transforms.length)}`,
    );
  }
  detachAllPivotChildren(graph);
  for (let i = 0; i < graph.cubies.length; i += 1) {
    const node = graph.cubies[i];
    const transform = transforms[i];
    if (node === undefined || transform === undefined) {
      throw new RangeError(`Missing cubie node or transform at index ${String(i)}`);
    }
    node.object.position.set(transform.position[0], transform.position[1], transform.position[2]);
    node.object.quaternion.set(
      transform.quaternion[0],
      transform.quaternion[1],
      transform.quaternion[2],
      transform.quaternion[3],
    );
  }
  graph.root.updateMatrixWorld(true);
}

function readLiveTransforms(graph: HeadlessCubeGraph): CubieTransform[] {
  return graph.cubies.map((node) => ({
    id: node.id,
    homePosition: node.homePosition,
    position: [node.object.position.x, node.object.position.y, node.object.position.z],
    quaternion: [
      node.object.quaternion.x,
      node.object.quaternion.y,
      node.object.quaternion.z,
      node.object.quaternion.w,
    ],
  }));
}

function foldDriftStats(
  target: RunningDriftStats,
  sample: {
    readonly maxPositionDrift: number;
    readonly maxQuaternionDotError: number;
    readonly maxCenterNormalError: number;
    readonly maxOctahedralSnapError: number;
  },
): void {
  if (sample.maxPositionDrift > target.maxPositionDrift) {
    target.maxPositionDrift = sample.maxPositionDrift;
  }
  if (sample.maxQuaternionDotError > target.maxQuaternionDotError) {
    target.maxQuaternionDotError = sample.maxQuaternionDotError;
  }
  if (sample.maxCenterNormalError > target.maxCenterNormalError) {
    target.maxCenterNormalError = sample.maxCenterNormalError;
  }
  if (sample.maxOctahedralSnapError > target.maxOctahedralSnapError) {
    target.maxOctahedralSnapError = sample.maxOctahedralSnapError;
  }
}

function snapNormalToFace(vec: Vec3Tuple): Face | null {
  const rx = normalizeZero(Math.round(vec[0]));
  const ry = normalizeZero(Math.round(vec[1]));
  const rz = normalizeZero(Math.round(vec[2]));
  if (
    Math.abs(vec[0] - rx) >= NORMAL_EPSILON ||
    Math.abs(vec[1] - ry) >= NORMAL_EPSILON ||
    Math.abs(vec[2] - rz) >= NORMAL_EPSILON
  ) {
    return null;
  }
  for (const face of FACES) {
    const normal = FACE_NORMALS[face];
    if (rx === normal[0] && ry === normal[1] && rz === normal[2]) {
      return face;
    }
  }
  return null;
}

function positionAndFaceToFaceletIndex(pos: Vec3Tuple, face: Face): number | null {
  const [x, y, z] = pos;
  switch (face) {
    case 'U':
      return y === 1 ? FACE_OFFSET.U + (z + 1) * 3 + (x + 1) : null;
    case 'R':
      return x === 1 ? FACE_OFFSET.R + (1 - y) * 3 + (1 - z) : null;
    case 'F':
      return z === 1 ? FACE_OFFSET.F + (1 - y) * 3 + (x + 1) : null;
    case 'D':
      return y === -1 ? FACE_OFFSET.D + (1 - z) * 3 + (x + 1) : null;
    case 'L':
      return x === -1 ? FACE_OFFSET.L + (1 - y) * 3 + (z + 1) : null;
    case 'B':
      return z === -1 ? FACE_OFFSET.B + (1 - y) * 3 + (1 - x) : null;
  }
}

function verifyStickerParity(
  transforms: readonly CubieTransform[],
  expectedFacelets: string,
  label: string,
): string | null {
  if (transforms.length !== ALL_CUBIE_HOME_POSITIONS.length) {
    return `${label}: expected ${String(ALL_CUBIE_HOME_POSITIONS.length)} cubies, got ${String(transforms.length)}`;
  }

  const stickers: (Face | null)[] = new Array<Face | null>(54).fill(null);

  for (const transform of transforms) {
    for (const sticker of getCubieStickers(transform.homePosition)) {
      const rotated = rotateVecByQuat(sticker.normal, transform.quaternion);
      const outwardFace = snapNormalToFace(rotated);
      if (outwardFace === null) {
        return `${label} (${transform.id}): rotated normal [${rotated.map(String).join(', ')}] is not cardinal`;
      }
      const index = positionAndFaceToFaceletIndex(transform.position, outwardFace);
      if (index === null || index < 0 || index >= 54) {
        return `${label} (${transform.id}): invalid sticker mapping for face ${outwardFace} at [${transform.position.map(String).join(', ')}]`;
      }
      if (stickers[index] !== null) {
        return `${label}: duplicate sticker mapped to facelet index ${String(index)}`;
      }
      stickers[index] = sticker.face;
    }
  }

  for (let i = 0; i < 54; i += 1) {
    if (stickers[i] === null) {
      return `${label}: missing sticker at facelet index ${String(i)}`;
    }
  }

  const reconstructed = stickers.join('');
  if (reconstructed !== expectedFacelets) {
    return `${label}: facelet mismatch (expected ${expectedFacelets}, got ${reconstructed})`;
  }
  return null;
}

function verifyIntegerCoordsNoNegZero(
  transforms: readonly CubieTransform[],
  label: string,
): string | null {
  for (const transform of transforms) {
    for (const coord of transform.position) {
      if (!isExactCubieCoord(coord)) {
        return `${label} (${transform.id}): invalid position coord ${Object.is(coord, -0) ? '-0' : String(coord)}`;
      }
    }
    if (hasNegativeZero(transform.quaternion)) {
      return `${label} (${transform.id}): quaternion contains -0`;
    }
  }
  return null;
}

function runConsecutivePivotMovesCheck(
  driftStats: RunningDriftStats,
  parityStats: ParityStats,
): { readonly check: EvalCheckResult; readonly completedMoves: number } {
  const rng = createMulberry32(SEED_CONSECUTIVE_MOVES);
  const moves = randomMoveSequence(rng, CONSECUTIVE_MOVES_TARGET);

  let coreState = createSolvedCube();
  const initialTransforms = projectCubieTransforms(coreState);
  let simulated = initialTransforms;
  const graph = createHeadlessCubeGraph(initialTransforms);
  const expectedChildrenCount = ALL_CUBIE_HOME_POSITIONS.length + 1;

  const controller = createPlaybackController({ speedMultiplier: 2 });
  controller.enqueueMoves(moves);

  let midTurnSpeedChanges = 0;

  for (let step = 0; step < CONSECUTIVE_MOVES_TARGET; step += 1) {
    const move = moves[step];
    if (move === undefined) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Missing move at step ${String(step)}`,
        },
      };
    }

    const startSnap = controller.getSnapshot();
    const startActive = startSnap.activeAnimation;
    if (startActive === null || startActive.move !== move) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Queue desync at move ${String(step + 1)}: expected ${move}, active=${String(startActive?.move ?? null)}`,
        },
      };
    }

    const spec = getMoveRotationSpec(move);
    const positions = graph.cubies.map((node) => node.object.position);
    const sliceIndices = selectSliceCubies(spec.face, positions);
    if (sliceIndices.length !== 9 || new Set(sliceIndices).size !== 9) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Move ${String(step + 1)} (${move}) selected ${String(sliceIndices.length)} slice cubies (expected 9 unique)`,
        },
      };
    }

    graph.root.updateMatrixWorld(true);
    for (const sliceIndex of sliceIndices) {
      const node = graph.cubies[sliceIndex];
      if (node === undefined) {
        return {
          completedMoves: step,
          check: {
            id: 'consecutive-pivot-moves-500',
            name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
            status: 'fail',
            detail: `Slice index ${String(sliceIndex)} out of bounds at move ${String(step + 1)}`,
          },
        };
      }
      graph.pivot.attach(node.object);
    }

    const halfDurationMs = startActive.durationMs * 0.5;
    const midCompleted = controller.advance(halfDurationMs);
    const midActive = controller.getSnapshot().activeAnimation;
    if (midCompleted.length !== 0 || midActive === null) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Move ${String(step + 1)} (${move}) did not remain active at 50% duration`,
        },
      };
    }

    setPivotRotationAngle(graph.pivot, spec.axis, spec.angleRadians * midActive.easedProgress);
    graph.pivot.updateMatrixWorld(true);

    let activeBeforeFinal = midActive;
    const moveNumber = step + 1;
    if (moveNumber % MID_TURN_SPEED_CHANGE_INTERVAL === 0) {
      const presetIdx =
        Math.floor(moveNumber / MID_TURN_SPEED_CHANGE_INTERVAL) % FINITE_SPEED_PRESETS.length;
      const nextSpeed = FINITE_SPEED_PRESETS[presetIdx];
      if (nextSpeed === undefined) {
        return {
          completedMoves: step,
          check: {
            id: 'consecutive-pivot-moves-500',
            name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
            status: 'fail',
            detail: `Missing finite speed preset at index ${String(presetIdx)}`,
          },
        };
      }

      const prevId = midActive.id;
      const prevProgress = midActive.progress;
      controller.setSpeed(nextSpeed);
      const afterSpeed = controller.getSnapshot().activeAnimation;
      const expectedDuration = getMoveDurationMs(move, nextSpeed, false);
      if (
        afterSpeed === null ||
        afterSpeed.id !== prevId ||
        afterSpeed.move !== move ||
        Math.abs(afterSpeed.progress - prevProgress) >= 1e-9 ||
        Math.abs(afterSpeed.durationMs - expectedDuration) >= 1e-9
      ) {
        return {
          completedMoves: step,
          check: {
            id: 'consecutive-pivot-moves-500',
            name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
            status: 'fail',
            detail: `Mid-turn setSpeed(${String(nextSpeed)}) disrupted active move ${String(moveNumber)} (${move})`,
          },
        };
      }
      activeBeforeFinal = afterSpeed;
      midTurnSpeedChanges += 1;
    }

    const remainingMs = Math.max(0, activeBeforeFinal.durationMs - activeBeforeFinal.elapsedMs);
    const completed = controller.advance(remainingMs);
    if (completed.length !== 1 || completed[0] !== move) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Move ${String(moveNumber)} (${move}) completion mismatch: [${completed.join(', ')}]`,
        },
      };
    }

    setPivotRotationAngle(graph.pivot, spec.axis, spec.angleRadians);
    graph.pivot.updateMatrixWorld(true);
    detachAllPivotChildren(graph);

    if (graph.pivot.children.length !== 0 || graph.root.children.length !== expectedChildrenCount) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Scene graph leak at move ${String(moveNumber)}: pivot.children=${String(graph.pivot.children.length)}, root.children=${String(graph.root.children.length)}`,
        },
      };
    }

    coreState = applyMove(coreState, move);
    simulated = simulatePivotMove(simulated, move, true);
    const expectedFacelets = toFacelets(coreState);
    const expectedTransforms = projectCubieTransforms(coreState);

    const endSnap = controller.getSnapshot();
    if (endSnap.facelets !== expectedFacelets) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: `Controller facelet mismatch after move ${String(moveNumber)} (${move})`,
        },
      };
    }

    const liveTransforms = readLiveTransforms(graph);
    const liveCoordErr = verifyIntegerCoordsNoNegZero(liveTransforms, `live move ${String(moveNumber)}`);
    if (liveCoordErr !== null) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: liveCoordErr,
        },
      };
    }

    const simCoordErr = verifyIntegerCoordsNoNegZero(simulated, `sim move ${String(moveNumber)}`);
    if (simCoordErr !== null) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: simCoordErr,
        },
      };
    }

    const liveDrift = measureCubieTransformDrift(liveTransforms, expectedTransforms);
    const simDrift = measureCubieTransformDrift(simulated, expectedTransforms);
    foldDriftStats(driftStats, liveDrift);
    foldDriftStats(driftStats, simDrift);

    parityStats.total += 1;
    const liveParityErr = verifyStickerParity(
      liveTransforms,
      expectedFacelets,
      `live move ${String(moveNumber)} (${move})`,
    );
    if (liveParityErr !== null) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: liveParityErr,
        },
      };
    }
    parityStats.passed += 1;

    parityStats.total += 1;
    const simParityErr = verifyStickerParity(
      simulated,
      expectedFacelets,
      `sim move ${String(moveNumber)} (${move})`,
    );
    if (simParityErr !== null) {
      return {
        completedMoves: step,
        check: {
          id: 'consecutive-pivot-moves-500',
          name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
          status: 'fail',
          detail: simParityErr,
        },
      };
    }
    parityStats.passed += 1;
  }

  const finalSnap = controller.getSnapshot();
  if (finalSnap.activeAnimation !== null || finalSnap.queue.length !== 0) {
    return {
      completedMoves: CONSECUTIVE_MOVES_TARGET,
      check: {
        id: 'consecutive-pivot-moves-500',
        name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
        status: 'fail',
        detail: 'Queue or activeAnimation not drained after 500 moves',
      },
    };
  }

  const driftOk =
    driftStats.maxPositionDrift === 0 &&
    driftStats.maxQuaternionDotError < MAX_QUATERNION_DOT_ERROR &&
    driftStats.maxCenterNormalError < MAX_QUATERNION_DOT_ERROR &&
    driftStats.maxOctahedralSnapError < MAX_QUATERNION_DOT_ERROR;

  return {
    completedMoves: CONSECUTIVE_MOVES_TARGET,
    check: {
      id: 'consecutive-pivot-moves-500',
      name: '500 consecutive pivot moves with zero drift & mid-turn speed changes',
      status: driftOk ? 'pass' : 'fail',
      detail: `${String(CONSECUTIVE_MOVES_TARGET)} moves, ${String(midTurnSpeedChanges)} mid-turn speed changes, maxPosDrift=${String(driftStats.maxPositionDrift)}, maxQuatDotErr=${String(driftStats.maxQuaternionDotError)}`,
    },
  };
}

function runDeterministicScrubsCheck(
  driftStats: RunningDriftStats,
  parityStats: ParityStats,
): { readonly check: EvalCheckResult; readonly completedScrubs: number } {
  const rng = createMulberry32(SEED_SCRUB_STRESS);
  const solutionMoves = randomMoveSequence(rng, SCRUB_SOLUTION_LENGTH);
  const scrambleCube = applyMoves(createSolvedCube(), invertMoves(solutionMoves));
  const scrambleFacelets = toFacelets(scrambleCube);

  const controller = createPlaybackController({
    initialFacelets: scrambleFacelets,
    speedMultiplier: 1,
  });

  controller.loadSolution(
    {
      mode: 'fast',
      moves: solutionMoves,
      moveCount: solutionMoves.length,
      solveTimeMs: 1,
      isProvablyOptimal: false,
    },
    { autoPlay: false },
  );

  const graph = createHeadlessCubeGraph(projectCubieTransforms(controller.getSnapshot().cubeState));
  const expectedChildrenCount = ALL_CUBIE_HOME_POSITIONS.length + 1;
  let canceledAnimations = 0;

  for (let scrub = 0; scrub < DETERMINISTIC_SCRUBS_TARGET; scrub += 1) {
    let targetIndex: number;
    if (scrub === 0) {
      targetIndex = 0;
    } else if (scrub === 1) {
      targetIndex = solutionMoves.length;
    } else {
      targetIndex = Math.floor(rng() * (solutionMoves.length + 1));
    }

    if (scrub % SCRUB_CANCEL_INTERVAL === 0) {
      controller.play();
      controller.advance(20);
      const midSnap = controller.getSnapshot();
      const midActive = midSnap.activeAnimation;
      if (midActive === null) {
        return {
          completedScrubs: scrub,
          check: {
            id: 'deterministic-scrubs-100',
            name: '100 deterministic random-index scrubs & mid-turn cancellation',
            status: 'fail',
            detail: `Expected active animation before cancel scrub #${String(scrub)}`,
          },
        };
      }

      const spec = getMoveRotationSpec(midActive.move);
      const positions = graph.cubies.map((node) => node.object.position);
      const sliceIndices = selectSliceCubies(spec.face, positions);
      graph.root.updateMatrixWorld(true);
      for (const sliceIndex of sliceIndices) {
        const node = graph.cubies[sliceIndex];
        if (node !== undefined) {
          graph.pivot.attach(node.object);
        }
      }
      setPivotRotationAngle(graph.pivot, spec.axis, spec.angleRadians * midActive.easedProgress);
      graph.pivot.updateMatrixWorld(true);
      canceledAnimations += 1;
    }

    const rehydrateBefore = controller.getSnapshot().rehydrateVersion;
    controller.scrubTo(targetIndex);
    const scrubbed = controller.getSnapshot();

    if (
      scrubbed.rehydrateVersion !== rehydrateBefore + 1 ||
      scrubbed.activeAnimation !== null ||
      scrubbed.queue.length !== 0 ||
      scrubbed.status !== 'idle' ||
      scrubbed.cursorIndex !== targetIndex
    ) {
      return {
        completedScrubs: scrub,
        check: {
          id: 'deterministic-scrubs-100',
          name: '100 deterministic random-index scrubs & mid-turn cancellation',
          status: 'fail',
          detail: `Scrub #${String(scrub)} (k=${String(targetIndex)}) invariant violation: status=${scrubbed.status}, cursor=${String(scrubbed.cursorIndex)}, queue=${String(scrubbed.queue.length)}`,
        },
      };
    }

    const expectedCore = applyMoves(
      fromFacelets(scrubbed.scrambleSnapshot),
      solutionMoves.slice(0, targetIndex),
    );
    const expectedFacelets = toFacelets(expectedCore);
    const expectedTransforms = projectCubieTransforms(expectedCore);

    if (scrubbed.facelets !== expectedFacelets || scrubbed.isSolved !== isSolved(expectedCore)) {
      return {
        completedScrubs: scrub,
        check: {
          id: 'deterministic-scrubs-100',
          name: '100 deterministic random-index scrubs & mid-turn cancellation',
          status: 'fail',
          detail: `Scrub #${String(scrub)} (k=${String(targetIndex)}) state mismatch against core replay`,
        },
      };
    }

    rehydrateGraphFromTransforms(graph, projectCubieTransforms(scrubbed.cubeState));
    if (graph.pivot.children.length !== 0 || graph.root.children.length !== expectedChildrenCount) {
      return {
        completedScrubs: scrub,
        check: {
          id: 'deterministic-scrubs-100',
          name: '100 deterministic random-index scrubs & mid-turn cancellation',
          status: 'fail',
          detail: `Pivot detachment failed on scrub #${String(scrub)}`,
        },
      };
    }

    const liveTransforms = readLiveTransforms(graph);
    const coordErr = verifyIntegerCoordsNoNegZero(liveTransforms, `scrub #${String(scrub)}`);
    if (coordErr !== null) {
      return {
        completedScrubs: scrub,
        check: {
          id: 'deterministic-scrubs-100',
          name: '100 deterministic random-index scrubs & mid-turn cancellation',
          status: 'fail',
          detail: coordErr,
        },
      };
    }

    foldDriftStats(driftStats, measureCubieTransformDrift(liveTransforms, expectedTransforms));

    parityStats.total += 1;
    const parityErr = verifyStickerParity(
      liveTransforms,
      expectedFacelets,
      `scrub #${String(scrub)} (k=${String(targetIndex)})`,
    );
    if (parityErr !== null) {
      return {
        completedScrubs: scrub,
        check: {
          id: 'deterministic-scrubs-100',
          name: '100 deterministic random-index scrubs & mid-turn cancellation',
          status: 'fail',
          detail: parityErr,
        },
      };
    }
    parityStats.passed += 1;
  }

  return {
    completedScrubs: DETERMINISTIC_SCRUBS_TARGET,
    check: {
      id: 'deterministic-scrubs-100',
      name: '100 deterministic random-index scrubs & mid-turn cancellation',
      status: 'pass',
      detail: `${String(DETERMINISTIC_SCRUBS_TARGET)} scrubs (incl. 0, ${String(SCRUB_SOLUTION_LENGTH)}, and ${String(canceledAnimations)} mid-turn cancellations) verified`,
    },
  };
}

function runSpeedAndSnapInvariantsCheck(driftStats: RunningDriftStats): {
  readonly check: EvalCheckResult;
  readonly verified: boolean;
} {
  for (const preset of SPEED_PRESETS) {
    const expectedQuarter = EXPECTED_QUARTER_TURN_MS[preset.label];
    if (expectedQuarter === undefined) {
      return {
        verified: false,
        check: {
          id: 'speed-and-snap-invariants',
          name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
          status: 'fail',
          detail: `Unexpected speed preset label: ${preset.label}`,
        },
      };
    }

    const quarterMs = getQuarterTurnDurationMs(preset.multiplier, false);
    if (preset.quarterTurnMs !== expectedQuarter || quarterMs !== expectedQuarter) {
      return {
        verified: false,
        check: {
          id: 'speed-and-snap-invariants',
          name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
          status: 'fail',
          detail: `Preset ${preset.label} quarter turn mismatch: got ${String(quarterMs)}, expected ${String(expectedQuarter)}`,
        },
      };
    }

    const expectedLinear = preset.multiplier > 5;
    if (isLinearEasing(preset.multiplier) !== expectedLinear) {
      return {
        verified: false,
        check: {
          id: 'speed-and-snap-invariants',
          name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
          status: 'fail',
          detail: `Preset ${preset.label} easing mismatch: expected linear=${String(expectedLinear)}`,
        },
      };
    }

    for (const doubleMove of ['R2', 'U2'] as const) {
      const doubleMs = getMoveDurationMs(doubleMove, preset.multiplier, false);
      const expectedDoubleMs = normalizeZero(expectedQuarter * 1.35);
      if (Math.abs(doubleMs - expectedDoubleMs) >= 1e-9) {
        return {
          verified: false,
          check: {
            id: 'speed-and-snap-invariants',
            name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
            status: 'fail',
            detail: `Double turn ${doubleMove} at ${preset.label}: got ${String(doubleMs)}, expected ${String(expectedDoubleMs)}`,
          },
        };
      }
      const reducedDoubleMs = getMoveDurationMs(doubleMove, preset.multiplier, true);
      if (reducedDoubleMs !== 0) {
        return {
          verified: false,
          check: {
            id: 'speed-and-snap-invariants',
            name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
            status: 'fail',
            detail: `reducedMotion failed to snap ${doubleMove} at ${preset.label} to 0ms`,
          },
        };
      }
    }

    if (getQuarterTurnDurationMs(preset.multiplier, true) !== 0) {
      return {
        verified: false,
        check: {
          id: 'speed-and-snap-invariants',
          name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
          status: 'fail',
          detail: `reducedMotion failed to snap quarter turn at ${preset.label} to 0ms`,
        },
      };
    }
  }

  const snappedCoordNegZero = snapGridCoordinate(-0.00003);
  if (snappedCoordNegZero !== 0 || Object.is(snappedCoordNegZero, -0)) {
    return {
      verified: false,
      check: {
        id: 'speed-and-snap-invariants',
        name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
        status: 'fail',
        detail: 'snapGridCoordinate(-0.00003) failed to normalize to +0',
      },
    };
  }

  const noisyPose = finalizeCubieSnap([0.99998, -0.00003, -1.00002], [0, 0, 0, 1]);
  if (
    noisyPose.position[0] !== 1 ||
    noisyPose.position[1] !== 0 ||
    noisyPose.position[2] !== -1 ||
    hasNegativeZero(noisyPose.position)
  ) {
    return {
      verified: false,
      check: {
        id: 'speed-and-snap-invariants',
        name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
        status: 'fail',
        detail: `finalizeCubieSnap returned unexpected noisy coords: [${noisyPose.position.map(String).join(', ')}]`,
      },
    };
  }

  if (OCTAHEDRAL_QUATERNIONS.length !== 24) {
    return {
      verified: false,
      check: {
        id: 'speed-and-snap-invariants',
        name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
        status: 'fail',
        detail: `Expected 24 octahedral quaternions, found ${String(OCTAHEDRAL_QUATERNIONS.length)}`,
      },
    };
  }

  for (let i = 0; i < OCTAHEDRAL_QUATERNIONS.length; i += 1) {
    const oct = OCTAHEDRAL_QUATERNIONS[i];
    if (oct === undefined) {
      continue;
    }
    const variants: readonly QuatTuple[] = [
      [oct[0] + 0.0004, oct[1] - 0.0003, oct[2] + 0.0002, oct[3] - 0.0001],
      [-oct[0] - 0.0004, -oct[1] + 0.0003, -oct[2] - 0.0002, -oct[3] + 0.0001],
    ];
    for (const variant of variants) {
      const snapped = finalizeCubieSnap([0.99998, -0.00003, -1.00002], variant);
      const err = quaternionDotError(snapped.quaternion, oct);
      if (err > driftStats.maxOctahedralSnapError) {
        driftStats.maxOctahedralSnapError = err;
      }
      if (
        err >= MAX_QUATERNION_DOT_ERROR ||
        hasNegativeZero(snapped.position) ||
        hasNegativeZero(snapped.quaternion)
      ) {
        return {
          verified: false,
          check: {
            id: 'speed-and-snap-invariants',
            name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
            status: 'fail',
            detail: `Octahedral snap failed at q[${String(i)}]: dotError=${String(err)}`,
          },
        };
      }
    }
  }

  return {
    verified: true,
    check: {
      id: 'speed-and-snap-invariants',
      name: 'Speed curve, easing, reduced-motion & 24-octahedral snap invariants',
      status: 'pass',
      detail: `${String(SPEED_PRESETS.length)} speed presets, 1.35x double turns, reducedMotion=0ms, and 24x2 octahedral snaps verified`,
    },
  };
}

export function runM2PlaybackDriftEval(): EvalSuiteRunOutput {
  const driftStats: RunningDriftStats = {
    maxPositionDrift: 0,
    maxQuaternionDotError: 0,
    maxCenterNormalError: 0,
    maxOctahedralSnapError: 0,
  };
  const parityStats: ParityStats = {
    total: 0,
    passed: 0,
  };

  const consecutive = runConsecutivePivotMovesCheck(driftStats, parityStats);
  const scrubs = runDeterministicScrubsCheck(driftStats, parityStats);
  const speedAndSnap = runSpeedAndSnapInvariantsCheck(driftStats);

  const stickerParityPassRate =
    parityStats.total > 0 ? normalizeZero(parityStats.passed / parityStats.total) : 0;
  const expectedParityTotal = CONSECUTIVE_MOVES_TARGET * 2 + DETERMINISTIC_SCRUBS_TARGET;
  const parityOk =
    parityStats.total === expectedParityTotal &&
    parityStats.passed === expectedParityTotal &&
    stickerParityPassRate === 1;

  const parityCheck: EvalCheckResult = {
    id: 'sticker-parity-100pct',
    name: '100% 54-sticker 3D-to-URFDLB parity across moves & scrubs',
    status: parityOk ? 'pass' : 'fail',
    detail: `${String(parityStats.passed)}/${String(parityStats.total)} reconstructions exact (expected ${String(expectedParityTotal)})`,
  };

  const checks: readonly EvalCheckResult[] = [
    consecutive.check,
    scrubs.check,
    speedAndSnap.check,
    parityCheck,
  ];

  const metrics: Readonly<Record<string, EvalMetricValue>> = {
    consecutive_moves: normalizeZero(consecutive.completedMoves),
    deterministic_scrubs: normalizeZero(scrubs.completedScrubs),
    max_position_drift: normalizeZero(driftStats.maxPositionDrift),
    max_quaternion_dot_error: normalizeZero(driftStats.maxQuaternionDotError),
    max_center_normal_error: normalizeZero(driftStats.maxCenterNormalError),
    max_octahedral_snap_error: normalizeZero(driftStats.maxOctahedralSnapError),
    sticker_parity_pass_rate: stickerParityPassRate,
    speed_curve_verified: speedAndSnap.verified,
  };

  const allChecksPassed = checks.every((check) => check.status === 'pass');
  const thresholdsMet =
    consecutive.completedMoves === CONSECUTIVE_MOVES_TARGET &&
    scrubs.completedScrubs === DETERMINISTIC_SCRUBS_TARGET &&
    driftStats.maxPositionDrift === 0 &&
    driftStats.maxQuaternionDotError < MAX_QUATERNION_DOT_ERROR &&
    driftStats.maxCenterNormalError < MAX_QUATERNION_DOT_ERROR &&
    driftStats.maxOctahedralSnapError < MAX_QUATERNION_DOT_ERROR &&
    stickerParityPassRate === 1 &&
    speedAndSnap.verified;

  return {
    status: allChecksPassed && thresholdsMet ? 'pass' : 'fail',
    metrics,
    checks,
  };
}
