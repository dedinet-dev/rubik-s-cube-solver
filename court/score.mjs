// The court scorer: replays a solution on a scrambled cube and
// prices it with the competition's published formula — a solved
// cube earns 200 + 800 * min(1, par / moves)^2 points (par is the
// scramble's length less two), an unsolved or malformed answer
// earns 0. A set score is 100 x the sum over its ten cubes,
// rounded half up.
//
// The cube model is built from geometry, not tables: every
// facelet carries a position and an outward normal on the unit
// cube, and a face turn is a quarter rotation of one layer.
// Facelet order is Kociemba's: faces U, R, F, D, L, B, nine
// facelets each, read row by row as the face is seen from
// outside (U up for the side faces, F at the bottom of U's
// picture and at the top of D's).

export const FACES = 'URFDLB';

// Face definitions: outward normal, and for each (row, col) the
// facelet's position. Rows run top to bottom as seen from
// outside the face.
const FACE_DEF = [
  { n: [0, 1, 0], pos: (r, c) => [c - 1, 1, r - 1] }, // U: row 0 is the B side
  { n: [1, 0, 0], pos: (r, c) => [1, 1 - r, 1 - c] }, // R: col 0 is the F side
  { n: [0, 0, 1], pos: (r, c) => [c - 1, 1 - r, 1] }, // F
  { n: [0, -1, 0], pos: (r, c) => [c - 1, -1, 1 - r] }, // D: row 0 is the F side
  { n: [-1, 0, 0], pos: (r, c) => [-1, 1 - r, c - 1] }, // L: col 0 is the B side
  { n: [0, 0, -1], pos: (r, c) => [1 - c, 1 - r, -1] }, // B: col 0 is the R side
];

const SLOTS = []; // per facelet: {pos, n}
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      SLOTS.push({ pos: FACE_DEF[f].pos(r, c), n: FACE_DEF[f].n });
    }
  }
}
const slotKey = (pos, n) => pos.join(',') + '|' + n.join(',');
const SLOT_INDEX = new Map(SLOTS.map((s, i) => [slotKey(s.pos, s.n), i]));

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Quarter turn of the layer facing along unit axis `a`,
// clockwise as seen from outside: v' = -(a x v) + a (a . v).
function turnPerm(a) {
  const dstOf = new Array(54);
  for (let i = 0; i < 54; i++) {
    const s = SLOTS[i];
    if (dot(a, s.pos) !== 1) {
      dstOf[i] = i;
      continue;
    }
    const rot = (v) => {
      const cr = cross(a, v);
      const d = dot(a, v);
      return [a[0] * d - cr[0], a[1] * d - cr[1], a[2] * d - cr[2]];
    };
    dstOf[i] = SLOT_INDEX.get(slotKey(rot(s.pos), rot(s.n)));
  }
  return dstOf;
}

const QUARTER = FACE_DEF.map((f) => turnPerm(f.n));

function applyPerm(state, dstOf) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[dstOf[i]] = state[i];
  return out;
}

// One move in the half-turn metric: face index 0..5, power
// 0 = quarter, 1 = half, 2 = counter-quarter.
function applyMove(state, face, power) {
  for (let k = 0; k <= power; k++) state = applyPerm(state, QUARTER[face]);
  return state;
}

export function parseMoves(text) {
  const out = [];
  for (const tok of String(text).split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push([FACES.indexOf(m[1]), m[2] === '' ? 0 : m[2] === '2' ? 1 : 2]);
  }
  return out;
}

export function isSolved(state) {
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 9; i++) if (state[f * 9 + i] !== FACES[f]) return false;
  }
  return true;
}

// Points for one cube: facelets (54 letters), par, solution text.
export function pointsFor(facelets, par, solutionText) {
  const moves = parseMoves(solutionText);
  if (moves === null) return { points: 0, valid: false, moves: 0 };
  let state = facelets.trim().split('');
  for (const [face, power] of moves) state = applyMove(state, face, power);
  if (!isSolved(state)) return { points: 0, valid: true, moves: moves.length };
  const share = moves.length === 0 ? 1 : Math.min(1, par / moves.length);
  return { points: 200 + 800 * share * share, valid: true, moves: moves.length };
}

// Set total from per-instance points: 100 x the sum, half up.
export const setScore = (pointsList) =>
  Math.round(pointsList.reduce((a, p) => a + p, 0) * 100);
