import type {
  Axis,
  ClassicPreset,
  CornerName,
  EdgeName,
  Face,
  FaceletString,
  Modifier,
  Move,
  MovePermutation,
  Vec3Tuple,
} from './types';

export const FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const satisfies readonly Face[];

export const MODIFIERS = ['', "'", '2'] as const satisfies readonly Modifier[];

export const ALL_MOVES: readonly Move[] = FACES.flatMap((face) =>
  MODIFIERS.map((modifier): Move => `${face}${modifier}`),
);

export const FACELET_COUNT = 54;

export const SOLVED_FACELETS: FaceletString =
  'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

export const FACE_OFFSET = {
  U: 0,
  R: 9,
  F: 18,
  D: 27,
  L: 36,
  B: 45,
} as const satisfies Readonly<Record<Face, number>>;

export const CENTER_FACELET_INDICES = {
  U: 4,
  R: 13,
  F: 22,
  D: 31,
  L: 40,
  B: 49,
} as const satisfies Readonly<Record<Face, number>>;

export const OPPOSITE_FACE = {
  U: 'D',
  D: 'U',
  R: 'L',
  L: 'R',
  F: 'B',
  B: 'F',
} as const satisfies Readonly<Record<Face, Face>>;

export const FACE_AXIS = {
  U: 'y',
  D: 'y',
  R: 'x',
  L: 'x',
  F: 'z',
  B: 'z',
} as const satisfies Readonly<Record<Face, Axis>>;

export const AXIS_CANONICAL_FACES = {
  y: ['U', 'D'],
  x: ['R', 'L'],
  z: ['F', 'B'],
} as const satisfies Readonly<Record<Axis, readonly [Face, Face]>>;

export const FACE_LAYER = {
  U: 1,
  D: -1,
  R: 1,
  L: -1,
  F: 1,
  B: -1,
} as const satisfies Readonly<Record<Face, 1 | -1>>;

export const FACE_NORMALS = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  R: [1, 0, 0],
  L: [-1, 0, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
} as const satisfies Readonly<Record<Face, Vec3Tuple>>;

export const FACE_CW_AXIS_SIGN = {
  U: -1,
  D: 1,
  R: -1,
  L: 1,
  F: -1,
  B: 1,
} as const satisfies Readonly<Record<Face, 1 | -1>>;

export const WCA_STICKER_COLORS = {
  U: '#F6F7F9',
  D: '#FFD500',
  R: '#C41E3A',
  L: '#FF5800',
  F: '#009E60',
  B: '#0051BA',
} as const satisfies Readonly<Record<Face, string>>;

export const CUBIE_BODY_COLOR = '#181A1F';

export const PLAIN_ENGLISH_FACE_NAMES = {
  U: 'Top',
  D: 'Bottom',
  L: 'Left',
  R: 'Right',
  F: 'Front',
  B: 'Back',
} as const satisfies Readonly<Record<Face, string>>;

export const CORNER_NAMES = [
  'URF',
  'UFL',
  'ULB',
  'UBR',
  'DFR',
  'DLF',
  'DBL',
  'DRB',
] as const satisfies readonly CornerName[];

export const EDGE_NAMES = [
  'UR',
  'UF',
  'UL',
  'UB',
  'DR',
  'DF',
  'DL',
  'DB',
  'FR',
  'FL',
  'BL',
  'BR',
] as const satisfies readonly EdgeName[];

export const CORNER_FACELETS: readonly (readonly [number, number, number])[] = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
];

export const CORNER_COLORS: readonly (readonly [Face, Face, Face])[] = [
  ['U', 'R', 'F'],
  ['U', 'F', 'L'],
  ['U', 'L', 'B'],
  ['U', 'B', 'R'],
  ['D', 'F', 'R'],
  ['D', 'L', 'F'],
  ['D', 'B', 'L'],
  ['D', 'R', 'B'],
];

export const CORNER_POSITIONS: readonly Vec3Tuple[] = [
  [1, 1, 1],
  [-1, 1, 1],
  [-1, 1, -1],
  [1, 1, -1],
  [1, -1, 1],
  [-1, -1, 1],
  [-1, -1, -1],
  [1, -1, -1],
];

export const EDGE_FACELETS: readonly (readonly [number, number])[] = [
  [5, 10],
  [7, 19],
  [3, 37],
  [1, 46],
  [32, 16],
  [28, 25],
  [30, 43],
  [34, 52],
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14],
];

export const EDGE_COLORS: readonly (readonly [Face, Face])[] = [
  ['U', 'R'],
  ['U', 'F'],
  ['U', 'L'],
  ['U', 'B'],
  ['D', 'R'],
  ['D', 'F'],
  ['D', 'L'],
  ['D', 'B'],
  ['F', 'R'],
  ['F', 'L'],
  ['B', 'L'],
  ['B', 'R'],
];

export const EDGE_POSITIONS: readonly Vec3Tuple[] = [
  [1, 1, 0],
  [0, 1, 1],
  [-1, 1, 0],
  [0, 1, -1],
  [1, -1, 0],
  [0, -1, 1],
  [-1, -1, 0],
  [0, -1, -1],
  [1, 0, 1],
  [-1, 0, 1],
  [-1, 0, -1],
  [1, 0, -1],
];

export const BASE_MOVE_PERMUTATIONS = {
  U: {
    cp: [3, 0, 1, 2, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  R: {
    cp: [4, 1, 2, 0, 7, 5, 6, 3],
    co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  F: {
    cp: [1, 5, 2, 3, 0, 4, 6, 7],
    co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
    eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  },
  D: {
    cp: [0, 1, 2, 3, 5, 6, 7, 4],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  L: {
    cp: [0, 2, 6, 3, 4, 1, 5, 7],
    co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  B: {
    cp: [0, 1, 3, 7, 4, 5, 2, 6],
    co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
    eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  },
} as const satisfies Readonly<Record<Face, MovePermutation>>;

export const CLASSIC_PRESETS: readonly ClassicPreset[] = [
  {
    id: 'checkerboard',
    name: 'Checkerboard',
    notation: 'R2 L2 U2 D2 F2 B2',
    description: 'Classic 6-turn opposite-face checkerboard pattern.',
  },
  {
    id: 'superflip',
    name: 'Superflip',
    notation: "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2",
    description: 'All 12 edges flipped in place (20 HTM distance).',
  },
  {
    id: 'cube-in-a-cube',
    name: 'Cube-in-a-Cube',
    notation: "F L F U' R U F2 L2 U' L' B D' B' L2 U",
    description: 'Nested 2x2x2 cube illusion inside the 3x3x3.',
  },
];
