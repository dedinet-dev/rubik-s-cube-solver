// Rubik's cube solver: a two-phase search (Kociemba's algorithm) strengthened in the
// manner of min2phase: full coordinate pruning tables, iterative deepening on the
// TOTAL solution length, and a boundary merge between the two phases. Written for
// rubiks-cube-solver-01: ten scrambled cubes per run, one 60 second wall, answers
// byte-identical across runs — so every budget below is a count of search nodes,
// never a reading of the clock.
//
// Layout of the search:
//   Phase 1 drives three coordinates to their goal — corner twist (2187), edge
//   flip (2048) and the UD-slice position (495) — which puts the cube into the
//   subgroup <U, D, R2, F2, L2, B2>. Two BFS tables over (slice, flip) and
//   (slice, twist) give exact phase-1 distances for pruning.
//   Phase 2 solves inside the subgroup with three more coordinates — corner
//   permutation (40320), UD-edge permutation (40320), slice-edge permutation
//   (24) — pruned by BFS tables over (slicePerm, cornerPerm) and
//   (slicePerm, edgePerm).
// All tables are generated at startup (the repository cap forbids shipping them).
// The first solution is kept unconditionally; afterwards the solver spends a
// fixed node pool trying to shave one move at a time off the longest solutions.
//
// v2: the search core also lives in a generated-at-startup WASM
// module (see the WASM section below; the JS search remains as a structural
// fallback), improvement draws from all 48 whole-cube rotation views instead
// of six, and the ROT_B face map is corrected — the v1 table had the D and B
// images swapped, which silently invalidated every ROT_B candidate.
//
// v3 (this file): a deep phase after the breadth rounds. The breadth caps
// (~2M nodes) rotate away before the deep layers of a hard cube's best view
// complete, so cubes still holding the longest incumbents get dedicated
// sweeps: worst cube first, one shave per cube per sweep, views ordered by
// descending phase-1 bound, per-view caps of 8M then 20M nodes, first at
// incumbent >= 19 then >= 18. The breadth rounds also stop after a long
// dry spell and hand their remaining nodes to the deep phase. Everything
// is allocated by runtime incumbent lengths — no per-cube tuning — so the
// same mechanism faces the fresh final set. Measured on the practice set:
// 816,714 (v2: 775,553), matching the leaders' lengths on 8 of 10 cubes.
//
// v4 (this file): an exact phase-1 distance table joins the pruning
// cascade. A BFS over (twist, flip, slice) folded under the 16
// UD-axis-preserving symmetries gives the TRUE phase-1 distance out to
// depth 9 (the pairwise tables understate it by ~2 plies on average);
// the search consults it after the pairwise cascade, and beyond its
// reach adds its depth floor (10) to the pairwise max. The deep phase
// also serves its views in class round-robin order (the banked V-A
// discipline). The table's birth is engineered for the sandbox: ~17s
// and ~300 MB of the 60 s / 512 MB budget, byte-identical output to the
// verified stage-1 reference build. Budgets are rescaled for the
// table's birth and the costlier nodes. Measured on the practice set:
// 828,887 at ~41 s local wall (v3s safety build: 796,865); held-out
// sets h1 764,688 and h2 806,128 against v3s's 734,451 and 806,128.
// Full record: rubik-work9/config-log.md.
//
// v5 (this file): the sandwich machinery, ported into the WASM core.
// An exact subgroup finish map (BFS over the ten subgroup moves to
// depth 8, 5.07M states, hashed by the (cornerPerm, edgePermUD,
// slicePerm) key) lives in WASM memory: phase2From answers shallow
// finishes by exact lookup and greedy descent instead of a
// loose-bound DFS, and dfs2's bound is the map's exact length
// wherever the map reaches. The exact phase-1 table's birth is lazy
// at depth 9 (BFS to 8; 9 proven per-visit by neighbour check, on
// both the JS and WASM sides), cutting startup by ~11 s. The third
// sandwich component, build11's five-move endings cache, was ported
// and courted here too, then dropped: at WASM rates its per-suffix
// leaf replay costs ~28x its node charge in near-goal regions, and
// it scored worse in every configuration (numbers in the log). The
// machinery was proven as a JS re-core (rubik-work11) that tied
// this build's practice vector but starved on fresh cubes at JS node
// rates; here it runs at WASM rates. Full record:
// rubik-work12/config-log.md.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cubie model. Corners URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR
// DF DL DB FR FL BL BR. cp[i] is the cubie sitting at corner position i, co[i]
// its twist; ep/eo the same for edges. A move is numbered face*3 + power with
// faces U R F D L B and power 0, 1, 2 = quarter, half, counter-quarter.
// ---------------------------------------------------------------------------

const FACES = 'URFDLB';

// The six clockwise quarter turns in cubie form (the published definitions for
// this facelet order; every two-phase implementation shares them).
const B_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const B_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const B_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const B_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// a after b applied first: mul(a, b) is the cube "do b, then a" in position
// terms — concretely result.cp[i] = a.cp[b.cp[i]] with orientations added.
// Applying move M to state S is mul(S, M) under the kit's convention.
function mul(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const j = b.cp[i]; cp[i] = a.cp[j]; co[i] = (a.co[j] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const j = b.ep[i]; ep[i] = a.ep[j]; eo[i] = (a.eo[j] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}

const IDENTITY = {
  cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

// MOVES[m] for m in 0..17, as cubie tuples.
const MOVES = [];
for (let f = 0; f < 6; f++) {
  const base = { cp: B_CP[f], co: B_CO[f], ep: B_EP[f], eo: B_EO[f] };
  let cur = base;
  for (let p = 0; p < 3; p++) {
    MOVES.push(cur);
    cur = mul(cur, base);
  }
}
const moveFace = (m) => (m / 3) | 0;
// The ten moves of the phase-2 subgroup: U, U2, U', D, D2, D', R2, F2, L2, B2.
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

// Facelet layout of the net (indices into the 54-letter string), each corner's
// and edge's facelets listed primary-first (the U/D facelet for corners and UD
// edges, the F/B facelet for slice edges).
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

const cornerByColors = new Map();
for (let j = 0; j < 8; j++) cornerByColors.set(CORNER_COLOR[j].split('').sort().join(''), j);
const edgeByColors = new Map();
for (let j = 0; j < 12; j++) edgeByColors.set(EDGE_COLOR[j].split('').sort().join(''), j);

/** Parse a 54-letter facelet string into a cubie cube, or null if malformed. */
function parseFacelets(s) {
  if (typeof s !== 'string' || s.length !== 54) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const cols = [s[CORNER_FACELET[i][0]], s[CORNER_FACELET[i][1]], s[CORNER_FACELET[i][2]]];
    const j = cornerByColors.get(cols.slice().sort().join(''));
    if (j === undefined) return null;
    cp[i] = j;
    co[i] = cols.indexOf(CORNER_COLOR[j][0]); // the U/D-coloured sticker's slot
  }
  for (let i = 0; i < 12; i++) {
    const cols = [s[EDGE_FACELET[i][0]], s[EDGE_FACELET[i][1]]];
    const j = edgeByColors.get(cols.slice().sort().join(''));
    if (j === undefined) return null;
    ep[i] = j;
    eo[i] = cols[0] === EDGE_COLOR[j][0] ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

/** The facelet string of a cubie cube (inverse of parseFacelets). */
function faceletsOf(c) {
  const s = new Array(54);
  s[4] = 'U'; s[13] = 'R'; s[22] = 'F'; s[31] = 'D'; s[40] = 'L'; s[49] = 'B';
  for (let i = 0; i < 8; i++) {
    const j = c.cp[i], cols = CORNER_COLOR[j];
    for (let k = 0; k < 3; k++) s[CORNER_FACELET[i][k]] = cols[(k - c.co[i] + 3) % 3];
  }
  for (let i = 0; i < 12; i++) {
    const j = c.ep[i], cols = EDGE_COLOR[j];
    for (let k = 0; k < 2; k++) s[EDGE_FACELET[i][k]] = cols[(k - c.eo[i] + 2) % 2];
  }
  return s.join('');
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// The inverse cube: solving it and mapping the solution back (reverse the
// sequence, invert each move) solves the original. The inverse has different
// phase-1/phase-2 splits, so searching both is a cheap multiplier.
function inverseCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

const INV_POWER = [2, 1, 0];
function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[moves.length - 1 - i];
    out[i] = ((m / 3) | 0) * 3 + INV_POWER[m % 3];
  }
  return out;
}

// The two whole-cube rotations that move the U/D axis onto the R/L axis (A)
// and the F/B axis (B), expressed as cubie tuples (derived from the cube's
// geometry: each is the solved cube carried through that rotation). The
// conjugate S^-1 * C * S is the same physical cube re-expressed with a
// different axis playing the U/D role, so the two-phase decomposition sees a
// different phase-1/phase-2 split. A solution found for the conjugate maps
// back by permuting move faces with BACK (powers unchanged); both the
// conjugation and the face maps were verified end-to-end against an
// independent facelet-level rotation.
const ROT_A = { cp: [1, 5, 6, 2, 0, 4, 7, 3], co: [1, 2, 1, 2, 2, 1, 2, 1], ep: [2, 9, 6, 10, 0, 8, 4, 11, 1, 5, 7, 3], eo: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] };
const ROT_B = { cp: [3, 2, 6, 7, 0, 1, 5, 4], co: [2, 1, 2, 1, 1, 2, 1, 2], ep: [11, 3, 10, 7, 8, 1, 9, 5, 0, 2, 6, 4], eo: [0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0] };
const BACK_A = [4, 0, 2, 1, 3, 5];
const BACK_B = [5, 1, 0, 2, 4, 3]; // corrected in v2: the v1 table swapped the D and B images, which silently invalidated every ROT_B candidate (all failed the solve check and were discarded)
const ROT_A_INV = inverseCube(ROT_A);
const ROT_B_INV = inverseCube(ROT_B);

function conjugate(c, s, sInv) {
  return mul(mul(sInv, c), s);
}

function mapFaces(moves, back) {
  return moves.map((m) => back[(m / 3) | 0] * 3 + (m % 3));
}

// The full 24-element rotation group, generated by A and B. A solution for
// the conjugate S^-1 * C * S maps back by the face permutation BACK(S),
// which is derived (not tabulated) from the defining relation: the
// original-frame move M and the conjugate-frame move M' satisfy
// M = S * M' * S^-1 as cubie tuples. Deriving BACK for A and B reproduces
// the hand-verified BACK_A / BACK_B above exactly (asserted in testing).
function deriveBack(s) {
  const sInv = inverseCube(s);
  const back = [];
  for (let f = 0; f < 6; f++) {
    const t = mul(mul(s, MOVES[f * 3]), sInv);
    let found = -1;
    for (let m = 0; m < 18; m++) {
      const mm = MOVES[m];
      let eq = true;
      for (let i = 0; i < 8; i++) if (mm.cp[i] !== t.cp[i] || mm.co[i] !== t.co[i]) { eq = false; break; }
      if (eq) for (let i = 0; i < 12; i++) if (mm.ep[i] !== t.ep[i] || mm.eo[i] !== t.eo[i]) { eq = false; break; }
      if (eq) { found = m; break; }
    }
    back.push(found >= 0 && found % 3 === 0 ? found / 3 : -1);
  }
  return back;
}

const ROTATIONS = (() => {
  const identity = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
  const sig = (r) => r.cp.join(',') + '|' + r.ep.join(',');
  const seen = new Map([[sig(identity), identity]]);
  const queue = [identity];
  while (queue.length > 0) {
    const r = queue.shift();
    for (const g of [ROT_A, ROT_B]) {
      const n = mul(r, g);
      const k = sig(n);
      if (!seen.has(k)) { seen.set(k, n); queue.push(n); }
    }
  }
  return [...seen.values()].map((r) => ({ rot: r, inv: inverseCube(r), back: deriveBack(r) }));
})();

// All 48 views of a cube: every whole-cube rotation times the inverse.
// First solutions only ever use the classic six (identity, A, B and their
// inverses, see buildVariants); the full set exists for the improvement
// lottery, where each view is an independent search tree and every
// candidate is verified against the real cube before it is kept.
function buildAllVariants(cube) {
  const out = [];
  for (const R of ROTATIONS) {
    const c = conjugate(cube, R.rot, R.inv);
    const back = R.back.every((v, i) => v === i) ? null : R.back;
    out.push({ c, back, inv: false });
    out.push({ c: inverseCube(c), back, inv: true });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Coordinates. Binomials for the slice combination index.
// ---------------------------------------------------------------------------

const CNK = [];
for (let n = 0; n <= 12; n++) {
  CNK.push(new Array(13).fill(0));
  CNK[n][0] = 1;
  for (let k = 1; k <= n; k++) CNK[n][k] = CNK[n - 1][k - 1] + CNK[n - 1][k];
}
const cnk = (n, k) => (k < 0 || k > n || n < 0 ? 0 : CNK[n][k]);

function twistOf(co) { let x = 0; for (let i = 0; i < 7; i++) x = x * 3 + co[i]; return x; }
function flipOf(eo) { let x = 0; for (let i = 0; i < 11; i++) x = x * 2 + eo[i]; return x; }
function sliceOf(ep) {
  let x = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { x += cnk(i, k + 1); k++; }
  return x;
}
function permCoord(p, n) {
  let x = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    x = x * (n - i) + c;
  }
  return x;
}
function permFromCoord(x, n) {
  const digits = new Array(n).fill(0);
  for (let i = 1; i < n; i++) { digits[n - 1 - i] = x % (i + 1); x = (x / (i + 1)) | 0; }
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = avail.splice(digits[i], 1)[0];
  return out;
}

// ---------------------------------------------------------------------------
// Move tables over coordinates, built by applying each move to a coordinate's
// representative cube. STRIDE is 18 everywhere.
// ---------------------------------------------------------------------------

const NTWIST = 2187, NFLIP = 2048, NSLICE = 495, NPERM = 40320, NSPERM = 24;
const SLICE_GOAL = 494; // slice edges on positions 8..11

const twistMove = new Uint16Array(NTWIST * 18);
const flipMove = new Uint16Array(NFLIP * 18);
const sliceMove = new Uint16Array(NSLICE * 18);
const cpMove = new Uint16Array(NPERM * 18);
const epMove = new Uint16Array(NPERM * 18);
const spMove = new Uint16Array(NSPERM * 18);

function repTwistCo(t) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function repFlipEo(f) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f & 1; f >>= 1; sum += eo[i]; }
  eo[11] = sum & 1;
  return eo;
}
function repSliceEp(s) {
  // Unrank the combination: positions p0<p1<p2<p3 of the slice cubies.
  const pos = [0, 0, 0, 0];
  let rem = s, p = 11;
  for (let k = 4; k >= 1; k--) {
    while (cnk(p, k) > rem) p--;
    pos[k - 1] = p;
    rem -= cnk(p, k);
    p--;
  }
  const inPos = new Set(pos);
  const ep = new Array(12);
  let sc = 8, oc = 0;
  for (let i = 0; i < 12; i++) ep[i] = inPos.has(i) ? sc++ : oc++;
  return ep;
}

function buildMoveTables() {
  const co2 = new Array(8), eo2 = new Array(12), ep2 = new Array(12), cp2 = new Array(8);
  for (let t = 0; t < NTWIST; t++) {
    const co = repTwistCo(t);
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      for (let i = 0; i < 8; i++) co2[i] = (co[M.cp[i]] + M.co[i]) % 3;
      twistMove[t * 18 + m] = twistOf(co2);
    }
  }
  for (let f = 0; f < NFLIP; f++) {
    const eo = repFlipEo(f);
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      for (let i = 0; i < 12; i++) eo2[i] = (eo[M.ep[i]] + M.eo[i]) % 2;
      flipMove[f * 18 + m] = flipOf(eo2);
    }
  }
  for (let s = 0; s < NSLICE; s++) {
    const ep = repSliceEp(s);
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      for (let i = 0; i < 12; i++) ep2[i] = ep[M.ep[i]];
      sliceMove[s * 18 + m] = sliceOf(ep2);
    }
  }
  for (let c = 0; c < NPERM; c++) {
    const cp = permFromCoord(c, 8);
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      for (let i = 0; i < 8; i++) cp2[i] = cp[M.cp[i]];
      cpMove[c * 18 + m] = permCoord(cp2, 8);
    }
  }
  for (let c = 0; c < NPERM; c++) {
    // Representative: UD edges permuted over positions 0..7, slice edges home.
    const ep = permFromCoord(c, 8).concat([8, 9, 10, 11]);
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      for (let i = 0; i < 12; i++) ep2[i] = ep[M.ep[i]];
      let ok = true;
      for (let i = 0; i < 8; i++) if (ep2[i] >= 8) { ok = false; break; }
      epMove[c * 18 + m] = ok ? permCoord(ep2, 8) : 0;
    }
  }
  for (let c = 0; c < NSPERM; c++) {
    const tail = permFromCoord(c, 4);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, tail[0] + 8, tail[1] + 8, tail[2] + 8, tail[3] + 8];
    for (let m = 0; m < 18; m++) {
      const M = MOVES[m];
      for (let i = 0; i < 12; i++) ep2[i] = ep[M.ep[i]];
      let ok = true;
      for (let i = 8; i < 12; i++) if (ep2[i] < 8) { ok = false; break; }
      spMove[c * 18 + m] = ok ? permCoord([ep2[8] - 8, ep2[9] - 8, ep2[10] - 8, ep2[11] - 8], 4) : 0;
    }
  }
}

// ---------------------------------------------------------------------------
// Pruning tables by breadth-first search from the goal coordinate.
// ---------------------------------------------------------------------------

// Expand a six-face mask to all three turns of each selected face.
const FACE_MASK = new Uint32Array(64);
for (let i = 1; i < 64; i++) FACE_MASK[i] = (FACE_MASK[i >> 1] << 3) | (i & 1 ? 7 : 0);

function bfsP1(moveA, moveB, start, distOff, maskOff) {
  const stride = moveB.length / 18, size = moveA.length / 18 * stride;
  const dist = tableArray(Uint8Array, distOff, size).fill(255);
  const masks = searchMemory && new Uint32Array(searchMemory.buffer, maskOff, size);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const idx = queue[head++], h = dist[idx];
    const a = (idx / stride | 0) * 18, b = (idx % stride) * 18;
    let down = 0, same = 0, high = 0;
    for (let m = 0; m < 18; m++) {
      const child = moveA[a+m] * stride + moveB[b+m], nh = dist[child];
      if (nh < h) { down |= 1 << m; high |= 1 << moveFace(m); }
      if (nh <= h) same |= 1 << m;
      else if (nh === 255) { dist[child] = h + 1; queue[tail++] = child; }
    }
    // All four positions on a face-turn cycle are one move apart. A face
    // with a descending move cannot ALSO have an ascending one. Store the
    // low-shell moves and six flags rather than two full 18-bit masks:
    // down = low & FACE_MASK[high]; nonascending = low | FACE_MASK[high].
    // BFS has already discovered the entire <=h ball when idx is expanded.
    if (masks) masks[idx] = (h << 24) | (high << 18) | down | (same & ~FACE_MASK[high]);
  }
  return dist;
}

function bfsP2(moveP) {
  // State (slicePerm, perm) at index slicePerm * NPERM + perm; start (0, 0).
  const size = NSPERM * NPERM;
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const levelEnd = tail;
    const d = dist[queue[head]] + 1;
    while (head < levelEnd) {
      const idx = queue[head++];
      const sp = (idx / NPERM) | 0, p = idx - sp * NPERM;
      const spBase = sp * 18, pBase = p * 18;
      for (let k = 0; k < P2MOVES.length; k++) {
        const m = P2MOVES[k];
        const nIdx = spMove[spBase + m] * NPERM + moveP[pBase + m];
        if (dist[nIdx] === 255) { dist[nIdx] = d; queue[tail++] = nIdx; }
      }
    }
  }
  return dist;
}

let pruneFS, pruneTS, pruneCS, pruneES, pruneFT;
function buildTables() {
  buildMoveTables();
  pruneFS = bfsP1(sliceMove, flipMove, SLICE_GOAL * NFLIP, Y.PRUNE_FS, Y.MASK_FS);
  pruneTS = bfsP1(sliceMove, twistMove, SLICE_GOAL * NTWIST, Y.PRUNE_TS, Y.MASK_TS);
  pruneFT = bfsP1(flipMove, twistMove, 0, Y.PRUNE_FT, Y.MASK_FT);
  pruneCS = bfsP2(cpMove);
  pruneES = bfsP2(epMove);
  buildExactTable();
}

// ---------------------------------------------------------------------------
// Exact phase-1 distance table (the search-brick push, stage 2).
//
// A BFS from the phase-1 goal over (twist, flip, slice), folded under the
// 16 UD-axis-preserving symmetries: states live at the canonical
// representative of their symmetry orbit (168 twist representatives x
// 2048 x 495 = 170,311,680 entries), distances exact out to depth 9,
// packed as nibbles (15 = beyond 9). The pairwise tables above understate
// this distance by ~2 plies on average (stage 1's measurement over
// practice + held-out roots); the search consults the exact value
// whenever the table resolves the state, and otherwise adds the table's
// depth floor (10) to the pairwise max.
//
// The birth is engineered for the sandbox (512 MB, tables generated at
// startup): a symmetry's flip action separates as flipA[f] XOR flipB[s]
// (verified exhaustively against the fully measured action in the
// stage-2 harness), so derivation measures only 2048 + 495
// representatives per symmetry. The BFS uses the distance nibbles as its
// visited set (15 is unvisited), writes stabiliser images at visit time,
// and never materialises the depth-9 frontier.
// ---------------------------------------------------------------------------

let exactP1 = null;      // nibble table over the folded space
let symOfT = null;       // per twist: the fixed achiever symmetry index
let repIdxOfT = null;    // per twist: index of its twist representative
let flipAAll = null;     // 16 x NFLIP, Uint16
let flipBAll = null;     // 16 x NSLICE, Uint16
let sliceSymAll = null;  // 16 x NSLICE, Uint16
let symIdIndex = 0;
const P1_FS = NFLIP * NSLICE;

function buildExactSymmetries() {
  // Facelet geometry: position + sticker normal per facelet in the frame
  // x: L- R+, y: D- U+, z: B- F+, read off the net layout.
  const pos = new Int8Array(54 * 3), nrm = new Int8Array(54 * 3);
  const setG = (i, p, n) => {
    pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
    nrm[i * 3] = n[0]; nrm[i * 3 + 1] = n[1]; nrm[i * 3 + 2] = n[2];
  };
  for (let j = 0; j < 9; j++) {
    const r = (j / 3) | 0, c = j % 3;
    setG(j, [c - 1, 1, r - 1], [0, 1, 0]);
    setG(9 + j, [1, 1 - r, 1 - c], [1, 0, 0]);
    setG(18 + j, [c - 1, 1 - r, 1], [0, 0, 1]);
    setG(27 + j, [c - 1, -1, 1 - r], [0, -1, 0]);
    setG(36 + j, [-1, 1 - r, c - 1], [-1, 0, 0]);
    setG(45 + j, [1 - c, 1 - r, -1], [0, 0, -1]);
  }
  const keyOf = (p, n) =>
    (p[0] + 1) + 3 * (p[1] + 1) + 9 * (p[2] + 1) + 27 * ((n[0] + 1) + 3 * (n[1] + 1) + 9 * (n[2] + 1));
  const byKey = new Map();
  for (let i = 0; i < 54; i++) {
    byKey.set(keyOf(
      [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]],
      [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]]), i);
  }
  const blocks = [];
  for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1])
    for (const c of [-1, 0, 1]) for (const d of [-1, 0, 1]) {
      const rowOk = (Math.abs(a) + Math.abs(b) === 1) && (Math.abs(c) + Math.abs(d) === 1);
      const colOk = (Math.abs(a) + Math.abs(c) === 1) && (Math.abs(b) + Math.abs(d) === 1);
      if (rowOk && colOk) blocks.push([a, b, c, d]);
    }
  const CODE = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };
  const EDGE_CODE = EDGE_COLOR.map((nm) => [CODE[nm[0]], CODE[nm[1]]]);
  const EDGE_ID = new Int16Array(36).fill(-1);
  EDGE_COLOR.forEach((nm, j) => {
    const x = CODE[nm[0]], y = CODE[nm[1]];
    EDGE_ID[Math.min(x, y) * 6 + Math.max(x, y)] = j;
  });
  const sliceEpCache = [];
  for (let s = 0; s < NSLICE; s++) sliceEpCache.push(repSliceEp(s));

  const syms = [];
  let idIndex = -1;
  for (const ysign of [1, -1]) {
    for (const [a, b, c, d] of blocks) {
      const apply = (v, o) => {
        const x = v[o], y = v[o + 1], z = v[o + 2];
        return [a * x + b * z, ysign * y, c * x + d * z];
      };
      const perm = new Uint8Array(54);
      for (let i = 0; i < 54; i++) perm[i] = byKey.get(keyOf(apply(pos, i * 3), apply(nrm, i * 3)));
      const isId = perm.every((v, i) => v === i);
      const CENTER_IDX = { U: 4, R: 13, F: 22, D: 31, L: 40, B: 49 };
      const FACE_OF_CENTER = new Map(Object.entries(CENTER_IDX).map(([k, v]) => [v, k]));
      const relabel = {};
      for (const [face, ci] of Object.entries(CENTER_IDX)) relabel[face] = FACE_OF_CENTER.get(perm[ci]);
      const xform = (cube) => {
        const s = faceletsOf(cube);
        const t = new Array(54);
        for (let i = 0; i < 54; i++) t[perm[i]] = relabel[s[i]];
        return parseFacelets(t.join(''));
      };
      const twistSym = new Uint16Array(NTWIST);
      for (let t = 0; t < NTWIST; t++) {
        const cube = { cp: IDENTITY.cp.slice(), co: repTwistCo(t), ep: IDENTITY.ep.slice(), eo: IDENTITY.eo.slice() };
        twistSym[t] = twistOf(xform(cube).co);
      }
      const sliceSym = new Uint16Array(NSLICE);
      for (let s = 0; s < NSLICE; s++) {
        const cube = { cp: IDENTITY.cp.slice(), co: IDENTITY.co.slice(), ep: sliceEpCache[s], eo: IDENTITY.eo.slice() };
        sliceSym[s] = sliceOf(xform(cube).ep);
      }
      const relabelCode = new Uint8Array(6);
      for (const [face, code] of Object.entries(CODE)) relabelCode[code] = CODE[relabel[face]];
      const out = new Uint8Array(54);
      const measureFlip = (f, s) => {
        const ep = sliceEpCache[s];
        let parity = 0;
        const eo = new Array(12);
        for (let i = 0; i < 11; i++) { eo[i] = (f >> (10 - i)) & 1; parity ^= eo[i]; }
        eo[11] = parity;
        for (let i = 0; i < 12; i++) {
          const j = ep[i], c0 = EDGE_CODE[j][0], c1 = EDGE_CODE[j][1];
          const fa = EDGE_FACELET[i][0], fb = EDGE_FACELET[i][1];
          out[perm[fa]] = relabelCode[eo[i] === 0 ? c0 : c1];
          out[perm[fb]] = relabelCode[eo[i] === 0 ? c1 : c0];
        }
        let flip = 0;
        for (let i = 0; i < 11; i++) {
          const ca = out[EDGE_FACELET[i][0]], cb = out[EDGE_FACELET[i][1]];
          const j = EDGE_ID[Math.min(ca, cb) * 6 + Math.max(ca, cb)];
          const e = ca === EDGE_CODE[j][0] ? 0 : 1;
          flip = flip * 2 + e;
        }
        return flip;
      };
      const flipB = new Uint16Array(NSLICE);
      for (let s = 0; s < NSLICE; s++) flipB[s] = measureFlip(0, s);
      const base = flipB[SLICE_GOAL];
      const flipA = new Uint16Array(NFLIP);
      for (let f = 0; f < NFLIP; f++) flipA[f] = measureFlip(f, SLICE_GOAL) ^ base;
      if (isId) idIndex = syms.length;
      syms.push({ twistSym, sliceSym, flipA, flipB });
    }
  }
  symIdIndex = idIndex;
  const repTwist = new Uint16Array(NTWIST);
  symOfT = new Uint8Array(NTWIST);
  const repSet = new Set();
  for (let t = 0; t < NTWIST; t++) {
    let best = t, bestSym = idIndex;
    for (let si = 0; si < 16; si++) {
      const v = syms[si].twistSym[t];
      if (v < best) { best = v; bestSym = si; }
    }
    repTwist[t] = best;
    symOfT[t] = (best === t) ? idIndex : bestSym;
    repSet.add(best);
  }
  const repList = [...repSet].sort((x, y) => x - y);
  repIdxOfT = new Int32Array(NTWIST).fill(-1);
  repList.forEach((t, i) => { repIdxOfT[t] = i; });
  for (let t = 0; t < NTWIST; t++) repIdxOfT[t] = repIdxOfT[repTwist[t]];
  flipAAll = new Uint16Array(16 * NFLIP);
  flipBAll = new Uint16Array(16 * NSLICE);
  sliceSymAll = new Uint16Array(16 * NSLICE);
  for (let si = 0; si < 16; si++) {
    flipAAll.set(syms[si].flipA, si * NFLIP);
    flipBAll.set(syms[si].flipB, si * NSLICE);
    sliceSymAll.set(syms[si].sliceSym, si * NSLICE);
  }
  return { syms, repList };
}

function buildExactTable() {
  const { syms, repList } = buildExactSymmetries();
  const nReps = repList.length;
  const N = nReps * P1_FS;
  // Achievers per twist; stabilisers per representative twist.
  const achStart = new Int32Array(NTWIST + 1);
  for (let t = 0; t < NTWIST; t++)
    for (let si = 0; si < 16; si++)
      if (syms[si].twistSym[t] === repList[repIdxOfT[t]]) achStart[t + 1]++;
  for (let t = 0; t < NTWIST; t++) achStart[t + 1] += achStart[t];
  const achData = new Uint8Array(achStart[NTWIST]);
  {
    const cur = Int32Array.from(achStart);
    for (let t = 0; t < NTWIST; t++)
      for (let si = 0; si < 16; si++)
        if (syms[si].twistSym[t] === repList[repIdxOfT[t]]) achData[cur[t]++] = si;
  }
  const stabStart = new Int32Array(nReps + 1);
  for (let ri = 0; ri < nReps; ri++)
    for (let si = 0; si < 16; si++)
      if (syms[si].twistSym[repList[ri]] === repList[ri]) stabStart[ri + 1]++;
  for (let ri = 0; ri < nReps; ri++) stabStart[ri + 1] += stabStart[ri];
  const stabData = new Uint8Array(stabStart[nReps]);
  {
    const cur = Int32Array.from(stabStart);
    for (let ri = 0; ri < nReps; ri++)
      for (let si = 0; si < 16; si++)
        if (syms[si].twistSym[repList[ri]] === repList[ri]) stabData[cur[ri]++] = si;
  }

  const bytes = Math.ceil(N / 2);
  exactP1 = tableArray(Uint8Array, Y.EXACT_P1, bytes).fill(255);
  const markVisited = (idx, d) => {
    const hb = idx >> 1;
    if ((idx & 1) === 0) exactP1[hb] = (exactP1[hb] & 0xf0) | d;
    else exactP1[hb] = (exactP1[hb] & 0x0f) | (d << 4);
  };
  const isVisited = idx => exactRawAt(idx) !== 15;
  const visit = (idx, ri, cf, cs, d) => {
    markVisited(idx, d);
    for (let k = stabStart[ri]; k < stabStart[ri + 1]; k++) {
      const g = stabData[k];
      if (g === symIdIndex) continue;
      const f2 = flipAAll[g * NFLIP + cf] ^ flipBAll[g * NSLICE + cs];
      const s2 = sliceSymAll[g * NSLICE + cs];
      const idx2 = (ri * NFLIP + f2) * NSLICE + s2;
      if (!isVisited(idx2)) markVisited(idx2, d);
    }
  };
  const canonical = (t, f, s) => {
    let bestF = Infinity, bestS = Infinity;
    for (let k = achStart[t]; k < achStart[t + 1]; k++) {
      const g = achData[k];
      const f1 = flipAAll[g * NFLIP + f] ^ flipBAll[g * NSLICE + s];
      const s1 = sliceSymAll[g * NSLICE + s];
      if (f1 < bestF || (f1 === bestF && s1 < bestS)) { bestF = f1; bestS = s1; }
    }
    return (repIdxOfT[t] * NFLIP + bestF) * NSLICE + bestS;
  };

  const goalIdx = canonical(0, 0, SLICE_GOAL);
  {
    const ri = (goalIdx / P1_FS) | 0, rem = goalIdx - ri * P1_FS;
    const cf = (rem / NSLICE) | 0, cs = rem - cf * NSLICE;
    visit(goalIdx, ri, cf, cs, 0);
  }
  let frontier = new Int32Array(1 << 20);
  let next = new Int32Array(1 << 20);
  frontier[0] = goalIdx;
  let fLen = 1;
  const succIdx = new Int32Array(18);
  const succRi = new Int32Array(18);
  const succF = new Int32Array(18);
  const succS = new Int32Array(18);
  // v5: the BFS stops at depth 8 (the depth-9 frontier was ~90% of the
  // birth's work). Depth 9 is resolved lazily in exactDistOf: a state
  // the table leaves unvisited is at distance 9 iff one of its 18
  // neighbours sits at distance 8, and at >= 10 otherwise. The values
  // the solver can observe are unchanged (0..9 exact, 15 = ">= 10").
  for (let d = 0; d < 8; d++) {
    let nLen = 0;
    const nd = d + 1;
    for (let fi = 0; fi < fLen; fi++) {
      const idx = frontier[fi];
      const ri = (idx / P1_FS) | 0;
      const rem = idx - ri * P1_FS;
      const f = (rem / NSLICE) | 0;
      const s = rem - f * NSLICE;
      const t = repList[ri];
      const tBase = t * 18, fBase = f * 18, sBase = s * 18;
      for (let m = 0; m < 18; m++) {
        const t2 = twistMove[tBase + m], f2 = flipMove[fBase + m], s2 = sliceMove[sBase + m];
        let bestF = Infinity, bestS = Infinity;
        const ri2 = repIdxOfT[t2];
        for (let k = achStart[t2]; k < achStart[t2 + 1]; k++) {
          const g = achData[k];
          const ff = flipAAll[g * NFLIP + f2] ^ flipBAll[g * NSLICE + s2];
          const ss = sliceSymAll[g * NSLICE + s2];
          if (ff < bestF || (ff === bestF && ss < bestS)) { bestF = ff; bestS = ss; }
        }
        succIdx[m] = (ri2 * NFLIP + bestF) * NSLICE + bestS;
        succRi[m] = ri2; succF[m] = bestF; succS[m] = bestS;
      }
      for (let m = 0; m < 18; m++) {
        const nIdx = succIdx[m];
        if (!isVisited(nIdx)) {
          visit(nIdx, succRi[m], succF[m], succS[m], nd);
          if (nd < 8) {
            if (nLen === next.length) {
              const grown = new Int32Array(next.length * 2);
              grown.set(next);
              next = grown;
            }
            next[nLen++] = nIdx;
          }
        }
      }
    }
    [frontier, next] = [next, frontier];
    fLen = nLen;
    if (nd < 8 && fLen === 0) break;
  }
}

// The folded table address of a state.
function exactIdxOf(t, f, s) {
  const g = symOfT[t];
  if (g === symIdIndex) {
    return (repIdxOfT[t] * NFLIP + f) * NSLICE + s;
  }
  const ff = flipAAll[g * NFLIP + f] ^ flipBAll[g * NSLICE + s];
  return (repIdxOfT[t] * NFLIP + ff) * NSLICE + sliceSymAll[g * NSLICE + s];
}

function exactRawAt(idx) {
  const b = exactP1[idx >> 1];
  return (idx & 1) === 0 ? b & 15 : b >> 4;
}

// The BFS materializes 0..8. Both engines share the remaining nibbles:
// 15 = untested, 9 = proved by an 8-neighbor, 10 = proved >=10. Cache
// both outcomes in place; no separate JS Map or repeated negative probes.
function exactDistOf(t, f, s) {
  const idx = exactIdxOf(t, f, s);
  const v = exactRawAt(idx);
  if (v !== 15) return v;
  let res = 10;
  const tB = t * 18, fB = f * 18, sB = s * 18;
  for (let m = 0; m < 18; m++) {
    const nIdx = exactIdxOf(twistMove[tB + m], flipMove[fB + m], sliceMove[sB + m]);
    if (exactRawAt(nIdx) === 8) { res = 9; break; }
  }
  const hb = idx >> 1;
  if ((idx & 1) === 0) exactP1[hb] = (exactP1[hb] & 0xf0) | res;
  else exactP1[hb] = (exactP1[hb] & 0x0f) | (res << 4);
  return res;
}

// Exact-aware phase-1 bound: the true distance when the table resolves
// the state, else the pairwise bound raised to the table's depth floor.
function p1Exact(t, f, s, hPair) {
  const ev = exactDistOf(t, f, s);
  return ev <= 9 ? ev : Math.max(hPair, 10);
}

// ---------------------------------------------------------------------------
// Search. A budget is { left: number }; every DFS node spends one unit.
// Return codes: 1 found, 0 exhausted, 2 budget spent.
// Path moves: p1Move[d] / p2Move[d] is the move that LED TO depth d.
// ---------------------------------------------------------------------------

const p1Move = new Int32Array(64);
const p2Move = new Int32Array(64);
let p2FoundDepth = 0;
let foundMoves = null; // phase-1 moves ++ phase-2 moves of the current find

// Allowed moves per previous face (indexed by prevFace + 1), in the fixed
// search order: never the same face twice, and on each axis the two faces
// are only taken in increasing order (the other order reaches the same
// states). Precomputed so the hot loops do no division or branching.
const ALLOWED1_M = [], ALLOWED1_F = [], ALLOWED2_M = [], ALLOWED2_F = [];
for (let pf = -1; pf < 6; pf++) {
  const m1 = [], f1 = [], m2 = [], f2 = [];
  for (let m = 0; m < 18; m++) {
    const f = moveFace(m);
    if (f === pf) continue;
    if (pf >= 0 && f % 3 === pf % 3 && f < pf) continue;
    m1.push(m); f1.push(f);
  }
  for (const m of P2MOVES) {
    const f = moveFace(m);
    if (f === pf) continue;
    if (pf >= 0 && f % 3 === pf % 3 && f < pf) continue;
    m2.push(m); f2.push(f);
  }
  ALLOWED1_M.push(Int32Array.from(m1)); ALLOWED1_F.push(Int32Array.from(f1));
  ALLOWED2_M.push(Int32Array.from(m2)); ALLOWED2_F.push(Int32Array.from(f2));
}

function dfs2(cp, ep, sp, depth, limit, budget, prevFace, rootSkipFace) {
  if (budget.left-- <= 0) return 2;
  const h = Math.max(pruneCS[sp * NPERM + cp], pruneES[sp * NPERM + ep]);
  if (h === 0) { p2FoundDepth = depth; return 1; }
  if (depth + h > limit) return 0;
  const ms = ALLOWED2_M[prevFace + 1], fs = ALLOWED2_F[prevFace + 1];
  const cpB = cp * 18, epB = ep * 18, spB = sp * 18;
  for (let k = 0; k < ms.length; k++) {
    const f = fs[k];
    if (depth === 0 && f === rootSkipFace) continue;
    const m = ms[k];
    p2Move[depth + 1] = m;
    const r = dfs2(cpMove[cpB + m], epMove[epB + m], spMove[spB + m],
      depth + 1, limit, budget, f, -1);
    if (r !== 0) return r;
  }
  return 0;
}

// Phase 2 from a phase-1 leaf. limit is the accounted number of phase-2 moves
// still allowed. A first phase-2 move on the phase-1 last move's face merges
// with it, so it is free: those branches are tried first at no depth cost, and
// the plain search then skips that face at its root.
function phase2From(cp, ep, sp, limit, budget, freeFace) {
  const h = Math.max(pruneCS[sp * NPERM + cp], pruneES[sp * NPERM + ep]);
  if (h === 0) { foundMoves = []; return 1; }
  if (h > limit) return 0;
  if (freeFace >= 0) {
    for (let k = 0; k < P2MOVES.length; k++) {
      const m = P2MOVES[k];
      if (moveFace(m) !== freeFace) continue;
      const r = dfs2(cpMove[cp * 18 + m], epMove[ep * 18 + m], spMove[sp * 18 + m],
        0, limit, budget, freeFace, -1);
      if (r === 1) {
        foundMoves = [m];
        for (let d = 1; d <= p2FoundDepth; d++) foundMoves.push(p2Move[d]);
        return 1;
      }
      if (r === 2) return 2;
    }
  }
  const r = dfs2(cp, ep, sp, 0, limit, budget, -1, freeFace);
  if (r === 1) {
    foundMoves = [];
    for (let d = 1; d <= p2FoundDepth; d++) foundMoves.push(p2Move[d]);
    return 1;
  }
  return r;
}

let targetCube = null; // cubie cube the current search is solving

function dfs1(flip, twist, slice, depth, limit, budget, prevFace, onLeaf, exactLeaf) {
  if (budget.left-- <= 0) return 2;
  // Bound checks exit early: if a partial max already busts the limit, the
  // full max would too. The final h is the same max of the three tables.
  let h = pruneFS[slice * NFLIP + flip];
  if (depth + h > limit) return 0;
  const hT = pruneTS[slice * NTWIST + twist];
  if (hT > h) { h = hT; if (depth + h > limit) return 0; }
  const hF = pruneFT[flip * NTWIST + twist];
  if (hF > h) { h = hF; if (depth + h > limit) return 0; }
  // Exact table, consulted last: its value dominates every pairwise
  // bound, so anything the cascade already pruned stays pruned, and a
  // surviving node gets the true distance — or the depth floor (10)
  // when its distance exceeds the table's reach.
  const ev = exactDistOf(twist, flip, slice);
  const hE = ev <= 9 ? ev : 10;
  if (hE > h) { h = hE; if (depth + h > limit) return 0; }
  if (h === 0 && (!exactLeaf || depth === limit)) return onLeaf(depth, budget);
  const ms = ALLOWED1_M[prevFace + 1], fs = ALLOWED1_F[prevFace + 1];
  const fB = flip * 18, tB = twist * 18, sB = slice * 18;
  for (let k = 0; k < ms.length; k++) {
    const m = ms[k];
    p1Move[depth + 1] = m;
    const r = dfs1(flipMove[fB + m], twistMove[tB + m], sliceMove[sB + m],
      depth + 1, limit, budget, fs[k], onLeaf, exactLeaf);
    if (r !== 0) return r;
  }
  return 0;
}

// Replay the phase-1 path on the target cube; extract phase-2 coordinates.
function leafCoords(depth) {
  let c = targetCube;
  for (let d = 1; d <= depth; d++) c = mul(c, MOVES[p1Move[d]]);
  return {
    cp: permCoord(c.cp, 8),
    ep: permCoord(c.ep, 8),
    sp: permCoord([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 4),
    cube: c,
  };
}

// onLeaf for a total-length search: complete with phase 2 inside the limit.
function makeLeafTotal(limit) {
  return (depth, budget) => {
    const { cp, ep, sp } = leafCoords(depth);
    const freeFace = depth > 0 ? moveFace(p1Move[depth]) : -1;
    const r = phase2From(cp, ep, sp, limit - depth, budget, freeFace);
    if (r === 1) {
      const head = [];
      for (let d = 1; d <= depth; d++) head.push(p1Move[d]);
      foundMoves = head.concat(foundMoves);
      return 1;
    }
    return r;
  };
}

// Merge adjacent same-face moves; returns the shortened move list.
function merged(moves) {
  const out = []; // [face, quarters]
  for (const m of moves) {
    const f = moveFace(m), q = (m % 3) + 1; // quarters: power 0,1,2 -> 1,2,3
    const last = out[out.length - 1];
    if (last && last[0] === f) {
      const sum = (last[1] + q) % 4;
      if (sum === 0) out.pop();
      else last[1] = sum;
    } else out.push([f, q]);
  }
  return out.map(([f, q]) => f * 3 + (q - 1));
}

function applyMoves(cube, moves) {
  let c = cube;
  for (const m of moves) c = mul(c, MOVES[m]);
  return c;
}

// ---------------------------------------------------------------------------
// Per-cube solving: first solution, then length-shaving under a shared pool.
// ---------------------------------------------------------------------------

// dfs1's onLeaf fires at the depth where the phase-1 goal is reached, which
// may be below the current limit; it reports that depth through leafDepth.
let leafDepth = 0;

function solveFirstJS(cube, budget) {
  // Phase 1 to the subgroup, then phase 2 to solved, each minimally.
  targetCube = cube;
  const flip = flipOf(cube.eo), twist = twistOf(cube.co), slice = sliceOf(cube.ep);
  const h0 = p1Exact(twist, flip, slice, Math.max(pruneFS[slice * NFLIP + flip], pruneTS[slice * NTWIST + twist], pruneFT[flip * NTWIST + twist]));
  let d1 = -1;
  for (let limit = h0; ; limit++) {
    const r = dfs1(flip, twist, slice, 0, limit, budget, -1, (depth) => { leafDepth = depth; return 1; }, false);
    if (r === 1) { d1 = leafDepth; break; }
    if (r === 2) return null;
  }
  const head = [];
  for (let d = 1; d <= d1; d++) head.push(p1Move[d]);
  const { cp, ep, sp, cube: mid } = leafCoords(d1);
  if (isSolved(mid)) return head;
  const freeFace = d1 > 0 ? moveFace(head[d1 - 1]) : -1;
  const h2 = Math.max(pruneCS[sp * NPERM + cp], pruneES[sp * NPERM + ep]);
  for (let limit = h2; ; limit++) {
    const r = phase2From(cp, ep, sp, limit, budget, freeFace);
    if (r === 1) return head.concat(foundMoves);
    if (r === 2) return null;
  }
}

// Try to find a full solution of accounted length <= limit. The phase-1
// length is iterated from its lower bound upward, each time with the phase-1
// search pruned to exactly that depth: a single phase-1 search bounded only
// by the total limit wanders through every longer prefix as well, an
// exponentially larger tree. Returns { moves } on success, 'proof' if the
// space was exhausted, 'budget' if out.
function tryTotalJS(cube, limit, budget, start = 0) {
  targetCube = cube;
  const flip = flipOf(cube.eo), twist = twistOf(cube.co), slice = sliceOf(cube.ep);
  let h1 = p1Exact(twist, flip, slice, Math.max(pruneFS[slice * NFLIP + flip], pruneTS[slice * NTWIST + twist], pruneFT[flip * NTWIST + twist]));
  h1 = Math.max(h1, start);
  const onLeaf = makeLeafTotal(limit);
  for (let n1 = h1; n1 <= limit; n1++) {
    const r = dfs1(flip, twist, slice, 0, n1, budget, -1, onLeaf, true);
    if (r === 1) return { moves: foundMoves };
    if (r === 2) return 'budget';
  }
  return 'proof';
}

function phase1Bound(cube) {
  const s = sliceOf(cube.ep), f = flipOf(cube.eo), t = twistOf(cube.co);
  return p1Exact(t, f, s, Math.max(pruneFS[s * NFLIP + f], pruneTS[s * NTWIST + t], pruneFT[f * NTWIST + t]));
}

// Exact shortest phase-1 distance. The nibble table resolves distances
// 0..9; for the few roots one ply beyond its reach, a tiny IDA* over the
// phase-1 coordinates finds the true distance (the lazy 9s make this only
// tens of nodes). Starting tryTotal at this distance skips phase-1 depth
// layers that cannot contain any subgroup endpoint.
function phase1Minimal(cube) {
  targetCube = cube;
  const s = sliceOf(cube.ep), f = flipOf(cube.eo), t = twistOf(cube.co);
  const h0 = p1Exact(t, f, s, Math.max(pruneFS[s * NFLIP + f], pruneTS[s * NTWIST + t], pruneFT[f * NTWIST + t]));
  const budget = { left: 100_000 };
  for (let limit = h0; limit <= 13; limit++) {
    const r = dfs1(f, t, s, 0, limit, budget, -1, (depth) => { leafDepth = depth; return 1; }, false);
    if (r === 1) return leafDepth;
    if (r === 2) break;
  }
  return h0; // conservative fallback if the tiny search ever runs out
}

// Six re-expressions of the same cube: three axis choices (the cube itself,
// its ROT_A and ROT_B conjugates) times the inverse. Each has its own
// phase-1/phase-2 split landscape; a solution found on any of them maps back
// to the original (face permutation for the axis, move inversion for the
// inverse — the two commute).
function buildVariants(cube) {
  const axes = [
    { c: cube, back: null },
    { c: conjugate(cube, ROT_A, ROT_A_INV), back: BACK_A },
    { c: conjugate(cube, ROT_B, ROT_B_INV), back: BACK_B },
  ];
  const out = [];
  for (const a of axes) {
    out.push({ c: a.c, back: a.back, inv: false });
    out.push({ c: inverseCube(a.c), back: a.back, inv: true });
  }
  return out;
}

function mapSolution(variant, moves) {
  let ms = variant.inv ? invertMoves(moves) : moves;
  if (variant.back) ms = mapFaces(ms, variant.back);
  return ms;
}

function solveCube(cube, firstBudget) {
  if (isSolved(cube)) return { best: [], len: 0, lb: 0, done: true, variants: [], cursor: 0, proven: new Set() };
  // v7: the improvement searches walk only the six CLASS representatives
  // (three axis images x inverse). The 48 rotation views form six classes
  // of eight: the eight views of a class differ by a G1-preserving
  // rotation, which is an automorphism of the move graph fixing the
  // subgroup, so every class view has exactly the same set of
  // (phase-1 length, phase-2 length) solution splits. Eight partial
  // searches at a class's splits therefore sample one tree eight times
  // over; one exhaustive search per class is the same node count with
  // eight times the depth, and a completed search in one view proves the
  // whole class (no solution at or below the target exists in any of
  // them). Measured on practice i008: the 18 -> 17 shave lives at phase-1
  // depth 14+ (every depth <= 13 completes in ~1.5M nodes, depth 14+
  // costs >8M), i.e. far beyond what an eighth of the pool could reach.
  const variants = buildVariants(cube);
  // The lower bound still takes the max over all 48 views: every view's
  // solution set has the original's lengths, so each phase-1 distance is
  // admissible, and the max is the strongest one available.
  const allViews = buildAllVariants(cube);
  // The first three rotations are identity, A and B. G1-preserving
  // siblings have the same phase-1 distance, but different DFS orders.
  const classBound = [];
  for (let i = 0; i < variants.length; i++) classBound[CLASS_ID_OF[i]] = variants[i].p1 = phase1Minimal(variants[i].c);
  for (let i = 0; i < allViews.length; i++) allViews[i].p1 = classBound[CLASS_ID_OF[i]];
  const firstVariants = variants;
  // First solution: try every variant, keep the shortest mapped result.
  let sol = null, trialPool = 3 * firstBudget;
  for (const v of firstVariants) {
    if (!trialPool) break;
    const given = Math.min(firstBudget, trialPool), b = { left: given };
    const s = solveFirst(v.c, b);
    trialPool -= given - Math.max(0, b.left);
    if (s !== null) {
      const cand = merged(mapSolution(v, s));
      if (isSolved(applyMoves(cube, cand)) && (sol === null || cand.length < sol.length)) sol = cand;
    }
  }
  if (sol === null) {
    // Fallback: one deep try on the plain cube before conceding a blank —
    // an unanswered cube is the worst outcome this entry can produce.
    const b = { left: firstBudget * 2 };
    const s = solveFirst(cube, b);
    if (s !== null) {
      const cand = merged(s);
      if (isSolved(applyMoves(cube, cand))) sol = cand;
    }
  }
  if (sol === null) return null;
  // Lower bound on the total length: every variant's phase-1 distance
  // constrains the same solution lengths, so take the max over all views.
  let lb = 0;
  for (const v of allViews) lb = Math.max(lb, v.p1);
  return { best: sol, len: sol.length, lb, done: sol.length <= lb, variants, allViews, cursor: 0, proven: new Set() };
}

function improveCube(cube, state, cap) {
  const budget = { left: cap };
  const target = state.len - 1;
  const n = state.variants.length;
  // Walk the variants starting from a rotating cursor, so a variant that
  // eats its budget cannot starve the others across attempts. A variant
  // that exhausts the target length is remembered as proven (for this
  // length); when all six are proven the cube is done.
  let tried = 0;
  while (tried < n) {
    const vi = state.cursor;
    state.cursor = (state.cursor + 1) % n;
    tried++;
    if (state.proven.has(vi)) continue;
    const v = state.variants[vi];
    const r = tryTotal(v.c, target, budget, v.p1 || 0);
    if (typeof r === 'object') {
      const cand = merged(mapSolution(v, r.moves));
      if (isSolved(applyMoves(cube, cand)) && cand.length < state.len) {
        state.best = cand;
        state.len = cand.length;
        state.proven.clear(); // new target length: old proofs do not apply
        if (state.len <= state.lb) state.done = true;
        return { spent: cap - Math.max(0, budget.left), outcome: 'found' };
      }
      // A completed search can surface a solution that does not improve
      // (the phase-2 boundary can return one move over the target). That
      // variant is exhausted for this target, but the attempt's remaining
      // budget is not: keep walking the other variants instead of ending
      // the attempt empty-handed.
      continue;
    }
    if (r === 'proof') { state.proven.add(vi); continue; }
    break; // budget spent inside this variant
  }
  const spent = cap - Math.max(0, budget.left);
  if (state.proven.size >= n) state.done = true;
  return { spent, outcome: spent >= cap ? 'budget' : 'proof' };
}

// ---------------------------------------------------------------------------
// v5: exact subgroup finish map (the sandwich machinery, first proven
// in rubik-build11). A BFS from the solved state over the ten subgroup
// moves, in the same (cp, epUD, sp) coordinate space the phase-2
// search uses, records the EXACT subgroup distance of every state
// within FIN_DEPTH moves. The v4 phase 2 prunes with the max of two
// projection tables and understates true finish distances by 2-6
// moves (true 11-15 where the bound says 7-9); this map replaces
// that guess with the truth wherever it reaches, and upgrades the
// fallback search's bound everywhere else. Only lengths are stored:
// finish moves are recovered by greedy descent (from a state of
// length l, the first move of a shortest finish leads to a state of
// length l-1, which the map certifies). The map is built here in JS
// (and proof-gated here), then copied into the WASM module's memory;
// the JS copy is dropped after the copy. Storage: open addressing at
// 2^23 slots; the key's low 32 bits in a Uint32 array and its high
// nibble packed into the length byte (the key is < 2^36).
// ---------------------------------------------------------------------------

const FIN_DEPTH = 8;
const FIN_BITS = 23, FIN_SIZE = 1 << FIN_BITS, FIN_MASK = FIN_SIZE - 1;
let finKeyLo = null; // Uint32Array of state keys (low 32 bits)
let finLen = null;   // Uint8Array: length (low nibble) | key-high (high nibble); 255 = empty
let finBallCounts = null;

function finHash(key) {
  const lo = key % 4294967296;
  const hi = (key - lo) / 4294967296;
  return (Math.imul(lo, 2654435761) ^ Math.imul(hi + 0x9e37, 668265263)) >>> 0;
}

// Exact subgroup distance of the state with this key, or -1 if the
// state lies beyond the map's depth. Storage note: the key is
// (cp*40320 + ep)*24 + sp < 2^36, so its high part (key / 2^32) is
// at most 15 and packs into the length byte's high nibble — the map
// needs no separate high-key array (255 stays unambiguous: a real
// length nibble is at most FIN_DEPTH).
function finGet(key) {
  const lo = key % 4294967296;
  const hi = (key - lo) / 4294967296;
  let slot = finHash(key) & FIN_MASK;
  for (;;) {
    const b = finLen[slot];
    if (b === 255) return -1;
    if (finKeyLo[slot] === lo && (b >> 4) === hi) return b & 15;
    slot = (slot + 1) & FIN_MASK;
  }
}

function buildFinishMap() {
  finKeyLo = tableArray(Uint32Array, Y.FIN_KEY_LO, FIN_SIZE);
  finLen = tableArray(Uint8Array, Y.FIN_LEN, FIN_SIZE).fill(255);
  const put = (key, len) => {
    let slot = finHash(key) & FIN_MASK;
    while (finLen[slot] !== 255) slot = (slot + 1) & FIN_MASK;
    const lo = key % 4294967296;
    finKeyLo[slot] = lo;
    finLen[slot] = len | (((key - lo) / 4294967296) << 4);
  };
  put(0, 0);
  let frontier = [0];
  const counts = [1];
  for (let d = 1; d <= FIN_DEPTH; d++) {
    const next = [];
    let count = 0;
    for (const key of frontier) {
      const sp = key % 24;
      const rest = (key - sp) / 24;
      const ep = rest % 40320;
      const cp = (rest - ep) / 40320;
      const cpB = cp * 18, epB = ep * 18, spB = sp * 18;
      for (let k = 0; k < P2MOVES.length; k++) {
        const m = P2MOVES[k];
        const nk = (cpMove[cpB + m] * 40320 + epMove[epB + m]) * 24 + spMove[spB + m];
        if (finGet(nk) < 0) { put(nk, d); if (d < FIN_DEPTH) next.push(nk); count++; }
      }
    }
    counts.push(count);
    frontier = next;
  }
  finBallCounts = counts;
}

// The bound the fallback search prunes with: the map's exact distance
// where it reaches, the old pairwise max (admissible) beyond it.
function finBound(cp, ep, sp) {
  const l = finGet((cp * 40320 + ep) * 24 + sp);
  return l >= 0 ? l : Math.max(pruneCS[sp * NPERM + cp], pruneES[sp * NPERM + ep]);
}

// Recover a shortest finish for a state the map covers, by descent.
// Returns the move list, or null if the state is not in the map.
function finDescent(cp, ep, sp) {
  let l = finGet((cp * 40320 + ep) * 24 + sp);
  if (l < 0) return null;
  const moves = [];
  while (l > 0) {
    let advanced = false;
    for (let k = 0; k < P2MOVES.length; k++) {
      const m = P2MOVES[k];
      const ncp = cpMove[cp * 18 + m], nep = epMove[ep * 18 + m], nsp = spMove[sp * 18 + m];
      if (finGet((ncp * 40320 + nep) * 24 + nsp) === l - 1) {
        moves.push(m); cp = ncp; ep = nep; sp = nsp; l--; advanced = true; break;
      }
    }
    if (!advanced) return null; // cannot happen if the map is exact
  }
  return moves;
}

// dfs2 with the upgraded bound (map-exact inside the horizon, pairwise
// beyond it). Mirrors dfs2's move rules and accounting exactly. Used
// by the proof gate and by finishExact; the WASM core carries its own
// port of the same semantics.
function dfs2m(cp, ep, sp, depth, limit, budget, prevFace, rootSkipFace) {
  if (budget.left-- <= 0) return 2;
  const h = finBound(cp, ep, sp);
  if (h === 0) { p2FoundDepth = depth; return 1; }
  if (depth + h > limit) return 0;
  const ms = ALLOWED2_M[prevFace + 1], fs = ALLOWED2_F[prevFace + 1];
  const cpB = cp * 18, epB = ep * 18, spB = sp * 18;
  for (let k = 0; k < ms.length; k++) {
    const f = fs[k];
    if (depth === 0 && f === rootSkipFace) continue;
    const m = ms[k];
    p2Move[depth + 1] = m;
    const r = dfs2m(cpMove[cpB + m], epMove[epB + m], spMove[spB + m],
      depth + 1, limit, budget, f, -1);
    if (r !== 0) return r;
  }
  return 0;
}

// phase2From with the upgraded bound; same contract (foundMoves set on 1).
function phase2FromM(cp, ep, sp, limit, budget, freeFace) {
  const h = finBound(cp, ep, sp);
  if (h === 0) { foundMoves = []; return 1; }
  if (h > limit) return 0;
  if (freeFace >= 0) {
    for (let k = 0; k < P2MOVES.length; k++) {
      const m = P2MOVES[k];
      if (moveFace(m) !== freeFace) continue;
      const r = dfs2m(cpMove[cp * 18 + m], epMove[ep * 18 + m], spMove[sp * 18 + m],
        0, limit, budget, freeFace, -1);
      if (r === 1) {
        foundMoves = [m];
        for (let d = 1; d <= p2FoundDepth; d++) foundMoves.push(p2Move[d]);
        return 1;
      }
      if (r === 2) return 2;
    }
  }
  const r = dfs2m(cp, ep, sp, 0, limit, budget, -1, freeFace);
  if (r === 1) {
    foundMoves = [];
    for (let d = 1; d <= p2FoundDepth; d++) foundMoves.push(p2Move[d]);
    return 1;
  }
  return r;
}

// The exact finish of a subgroup state: { len, moves } when a finish
// of length <= limit exists, 'toolong' when that is proven false,
// 'budget' when the fallback search ran out of nodes, 'unknown' when
// the state's distance may exceed the fallback's deepening cap.
// Gate apparatus (the WASM core inlines the same decisions).
function finishExact(cp, ep, sp, limit, budget, idaCap) {
  const key = (cp * 40320 + ep) * 24 + sp;
  const l = finGet(key);
  if (l >= 0) {
    if (l > limit) return 'toolong';
    budget.left -= l;
    const moves = finDescent(cp, ep, sp);
    return moves === null ? 'toolong' : { len: l, moves };
  }
  const lb = Math.max(pruneCS[sp * NPERM + cp], pruneES[sp * NPERM + ep], FIN_DEPTH + 1);
  const top = Math.min(limit, idaCap);
  for (let lim = lb; lim <= top; lim++) {
    const r = phase2FromM(cp, ep, sp, lim, budget, -1);
    if (r === 1) return { len: foundMoves.length, moves: foundMoves };
    if (r === 2) return 'budget';
  }
  return lb > top && limit > top ? 'unknown' : 'toolong';
}

// ---------------------------------------------------------------------------
// Proof gate for the finish map (kitty's contract), run only under
// RUBIK_VERIFY=1: the map is trusted in search only after >= 10,000
// sampled subgroup states agree with an independent exact computation
// — the v4 solver's phase-2 search, iteratively deepened (its result
// is the true distance whenever it completes inside its budget). For
// states inside the map, the length must match exactly; for states
// beyond it, finishExact (map-bounded IDA*) must match. Sampled
// finish paths are also applied to their states and must solve them.
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// True subgroup distance via the old solver, or -1 if its budget ran out.
function exactP2Len(cp, ep, sp, capBudget) {
  const h = Math.max(pruneCS[sp * NPERM + cp], pruneES[sp * NPERM + ep]);
  if (h === 0) return 0;
  for (let lim = h; lim <= 20; lim++) {
    const b = { left: capBudget };
    const r = phase2From(cp, ep, sp, lim, b, -1);
    if (r === 1) return foundMoves.length;
    if (r === 2) return -1;
  }
  return -1;
}

function verifyFinishMap() {
  const rnd = mulberry32(20261130);
  let compared = 0, mismatches = 0, skipped = 0, pathChecked = 0;
  const sample = (len) => {
    // A random canonical subgroup walk of the given length from solved.
    let c = IDENTITY, prevFace = -1;
    for (let i = 0; i < len; i++) {
      const opts = ALLOWED2_M[prevFace + 1];
      const m = opts[(rnd() * opts.length) | 0];
      c = mul(c, MOVES[m]);
      prevFace = moveFace(m);
    }
    const cp = permCoord(c.cp, 8), ep = permCoord(c.ep, 8);
    const sp = permCoord([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 4);
    const key = (cp * 40320 + ep) * 24 + sp;
    const mapLen = finGet(key);
    const truth = exactP2Len(cp, ep, sp, 30_000_000);
    if (truth < 0) { skipped++; return; }
    if (mapLen >= 0) {
      if (mapLen !== truth) { mismatches++; console.error('MAP MISMATCH', { len, mapLen, truth }); }
      else compared++;
      // The descent path must actually solve the state.
      const moves = finDescent(cp, ep, sp);
      if (moves !== null && moves.length === mapLen && pathChecked < 2000) {
        if (!isSolved(applyMoves(c, moves))) { mismatches++; console.error('DESCENT DOES NOT SOLVE', { len, mapLen }); }
        pathChecked++;
      }
    } else {
      // Beyond the map: finishExact's IDA* must agree with the truth.
      const b = { left: 30_000_000 };
      const fr = finishExact(cp, ep, sp, 20, b, 20);
      if (fr === 'budget') { skipped++; return; }
      const got = (fr === 'toolong') ? Infinity : fr.len;
      if (got !== truth) { mismatches++; console.error('FALLBACK MISMATCH', { len, got, truth }); }
      else compared++;
    }
  };
  for (let i = 0; i < 4000; i++) sample((rnd() * 9) | 0);        // inside the map
  for (let i = 0; i < 8000; i++) sample(9 + ((rnd() * 8) | 0));  // straddling / beyond
  console.error(`finish-map gate: compared=${compared} mismatches=${mismatches} skipped=${skipped} pathsSolved=${pathChecked}`);
  return mismatches === 0 && compared >= 10000;
}

// ---------------------------------------------------------------------------
// WASM search core (v2). The two DFS loops and their table lookups also live
// in a small WebAssembly module whose bytes are generated right here at
// startup (no shipped binary, no extra files): the module is assembled by a
// tiny encoder, the search tables are copied into its linear memory, and
// the cube being solved is written into a fixed target block. The WASM
// search explores exactly the same trees in the same order as the JS one
// above; the one deliberate difference is accounting — a WASM "node" is one
// EXPANDED node (the parent loop evaluates each child's pruning bound and
// only calls into children that pass), so WASM budgets are denominated in
// expanded nodes and are smaller numbers for the same work. If anything
// about the module fails to build or instantiate, the entry silently keeps
// the JS search and the JS budgets: the fallback is structural, not a
// special case.
// ---------------------------------------------------------------------------

let wasmEngine = null;
let CHARGED_NODES = 0;
let NODE_PHASE = 'first';
const PHASE_NODES = {};
function addCharge(n) {
  if (!(n > 0)) return;
  CHARGED_NODES += n;
  PHASE_NODES[NODE_PHASE] = (PHASE_NODES[NODE_PHASE] || 0) + n;
}

// Size the module before the BFSes: build the two largest tables in their
// final locations instead of keeping a second ~121 MiB copy at startup.
function layout() {
  let p = 0;
  const L = {};
  const take = (name, bytes, align = 1) => {
    if (p % align) p += align - (p % align);
    L[name] = p; p += bytes;
  };
  take('TWIST_MOVE', NTWIST * 18 * 2, 2);
  take('FLIP_MOVE', NFLIP * 18 * 2, 2);
  take('SLICE_MOVE', NSLICE * 18 * 2, 2);
  take('CP_MOVE', NPERM * 18 * 2, 2);
  take('EP_MOVE', NPERM * 18 * 2, 2);
  take('SP_MOVE', NSPERM * 18 * 2, 2);
  take('PRUNE_FS', NSLICE * NFLIP);
  take('PRUNE_TS', NSLICE * NTWIST);
  take('PRUNE_FT', NFLIP * NTWIST);
  take('FACE_MASK', 64 * 4, 4);
  take('MASK_FS', NSLICE * NFLIP * 4, 4);
  take('MASK_TS', NSLICE * NTWIST * 4, 4);
  take('MASK_FT', NFLIP * NTWIST * 4, 4);
  take('PRUNE_CS', NSPERM * NPERM);
  take('PRUNE_ES', NSPERM * NPERM);
  take('EXACT_P1', 168 * NFLIP * NSLICE / 2);
  take('SYM_OF', NTWIST);
  take('REP_IDX', NTWIST * 4, 4);
  take('FLIP_A', 16 * NFLIP * 2, 2);
  take('FLIP_B', 16 * NSLICE * 2, 2);
  take('SLICE_SYM', 16 * NSLICE * 2, 2);
  take('FIN_KEY_LO', FIN_SIZE * 4, 4);
  take('FIN_LEN', FIN_SIZE);
  // Small raw-coordinate ball: prefiltered child masks for the hot
  // last five levels, stored directly in the module (no second copy).
  take('P1_NEAR', (1 << 18) * 12, 4);
  // CSR lists of five-move paths from a raw phase-1 state into G1.
  // Last move is a side quarter turn (earlier splits cover subgroup moves).
  take('TAIL_START', ((1 << 18) + 1) * 4, 4);
  take('TAIL_MOVES', 8 * 15 ** 4 * 4, 4);
  take('ALLOW_MASK', 7 * 4, 4);
  take('FOUR_MOVE', 495 * 24 * 18 * 2, 2);
  take('MERGE_EP', 70 * 24 * 24 * 2, 2);
  // Four permutation coordinates per depth, populated lazily at leaves.
  take('PERM_STACK', 64 * 4 * 4, 4);
  take('LEFT_CP', 4 * NPERM * 2, 2);
  take('LEFT_EP', 4 * NPERM * 2, 2);
  take('LEFT_SP', 4 * 24 * 2, 2);
  take('MOVE_CP', 18 * 8);
  take('MOVE_CO', 18 * 8);
  take('MOVE_EP', 18 * 12);
  take('MOVE_EO', 18 * 12);
  take('CNK', 13 * 13 * 2, 2);
  take('P2MOVES', 10);
  take('ALLOW1', 7 * 37);
  take('ALLOW2', 7 * 21);
  take('TARGET', 40);
  take('BUFA', 40);
  take('BUFB', 40);
  take('LEAF', 40);
  take('TMP4', 4);
  take('P1MOVE', 64 * 4, 4);
  take('P2MOVE', 64 * 4, 4);
  take('P2FOUND', 64 * 4, 4);
  take('OUTMOVES', 64 * 4, 4);
  take('OUTLEN', 4, 4);
  L.TOTAL = p;
  L.PAGES = Math.ceil(p / 65536) + 2;
  return L;
}
const Y = layout();
let searchMemory = null;
function tableArray(Type, offset, length) {
  return searchMemory ? new Type(searchMemory.buffer, offset, length) : new Type(length);
}

function createWasmEngine(T) {
const P2MOVES_LIST = P2MOVES;

// ---- assembler ----
function uleb(n) {
  const out = [];
  n = n >>> 0;
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return out;
}
function sleb(n) {
  const out = [];
  let more = true;
  n = n | 0;
  while (more) {
    let b = n & 0x7f;
    n >>= 7;
    if ((n === 0 && !(b & 0x40)) || (n === -1 && (b & 0x40))) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}
const OP = {
  'block': 0x02, 'loop': 0x03, 'if': 0x04, 'else': 0x05, 'end': 0x0b,
  'br': 0x0c, 'br_if': 0x0d, 'return': 0x0f, 'call': 0x10, 'drop': 0x1a,
  'local.get': 0x20, 'local.set': 0x21, 'local.tee': 0x22,
  'global.get': 0x23, 'global.set': 0x24,
  'i32.load': 0x28, 'i32.load8_u': 0x2d, 'i32.load16_u': 0x2f,
  'i32.store': 0x36, 'i32.store8': 0x3a,
  'i32.const': 0x41, 'i64.const': 0x42,
  'i32.eqz': 0x45, 'i32.eq': 0x46, 'i32.ne': 0x47, 'i32.lt_s': 0x48,
  'i32.lt_u': 0x49, 'i32.gt_s': 0x4a, 'i32.gt_u': 0x4b, 'i32.le_s': 0x4c, 'i32.ge_s': 0x4e,
  'i64.le_s': 0x57, 'i64.eq': 0x51,
  'i32.add': 0x6a, 'i32.sub': 0x6b, 'i32.mul': 0x6c, 'i32.div_s': 0x6d,
  'i32.ctz': 0x68, 'i32.shl': 0x74, 'i32.rem_s': 0x6f, 'i32.shr_u': 0x76, 'i32.and': 0x71, 'i32.or': 0x72, 'i32.xor': 0x73,
  'i64.add': 0x7c, 'i64.sub': 0x7d, 'i64.mul': 0x7e, 'i64.shr_u': 0x88,
  'i32.wrap_i64': 0xa7, 'i64.extend_i32_s': 0xac, 'i64.extend_i32_u': 0xad,
};
const EMPTY = 0x40, I32 = 0x7f, I64 = 0x7e;
const MEMOPS = new Set(['i32.load', 'i32.load8_u', 'i32.load16_u', 'i32.store', 'i32.store8']);

function encInstrs(list) {
  const out = [];
  for (const ins of list) {
    if (typeof ins === 'string') { out.push(OP[ins]); continue; }
    const [op, a] = ins;
    out.push(OP[op]);
    if (op === 'block' || op === 'loop' || op === 'if') out.push(a);
    else if (op === 'i32.const' || op === 'i64.const') out.push(...sleb(a));
    else if (MEMOPS.has(op)) out.push(...uleb(0), ...uleb(a || 0));
    else out.push(...uleb(a));
  }
  return out;
}
function encFn(instrs, locals) {
  const groups = [];
  for (const t of locals) {
    const g = groups[groups.length - 1];
    if (g && g[1] === t) g[0]++;
    else groups.push([1, t]);
  }
  const loc = [...uleb(groups.length)];
  for (const [n, t] of groups) loc.push(...uleb(n), t);
  const body = [...loc, ...encInstrs(instrs), OP['end']];
  return [...uleb(body.length), ...body];
}
function section(id, payload) { return [id, ...uleb(payload.length), ...payload]; }
function vec(items) { return [...uleb(items.length), ...items.flat()]; }

const G = (i) => ['global.get', i];
const GS = (i) => ['global.set', i];
const L = (i) => ['local.get', i];
const LS = (i) => ['local.set', i];
const C = (v) => ['i32.const', v];
const CALL = (f) => ['call', f];
const LD8 = (off) => ['i32.load8_u', off || 0];
const LD16 = (off) => ['i32.load16_u', off || 0];
const LD32 = (off) => ['i32.load', off || 0];
const ST8 = (off) => ['i32.store8', off || 0];
const ST32 = (off) => ['i32.store', off || 0];
const BLK = ['block', EMPTY], LOP = ['loop', EMPTY], IF = ['if', EMPTY], END = 'end', ELSE = 'else';
const BR = (d) => ['br', d], BRIF = (d) => ['br_if', d];

const GB_BUDGET = 0, GB_P2FD = 1, GB_LEAFD = 2, GB_MODE = 3, GB_TLIMIT = 4,
  GB_LCP = 5, GB_LEP = 6, GB_LSP = 7, GB_P2LEN = 8, GB_FLIP = 9, GB_TWIST = 10, GB_SLICE = 11;
const GB_PAIR = 12, GB_ALT = 13, GB_VALID = 14; // last valid permutation-stack depth
const F_PERMCOORD = 0, F_SLICEOF = 1, F_TWISTOF = 2, F_FLIPOF = 3, F_LEAF = 4,
  F_DFS2 = 5, F_P2FROM = 6, F_DFS1 = 7, F_TRYTOTAL = 8, F_SOLVEFIRST = 9,
  F_FINGET = 10, F_FINDESC = 11, F_RESOLVE9 = 12;

function budgetCheck() {
  return [
    G(GB_BUDGET), ['i64.const', 0], 'i64.le_s',
    IF,
      G(GB_BUDGET), ['i64.const', 1], 'i64.sub', GS(GB_BUDGET),
      C(2), 'return',
    END,
    G(GB_BUDGET), ['i64.const', 1], 'i64.sub', GS(GB_BUDGET),
  ];
}
// loop skeleton: block { loop { if (cond) br 1; body...; br 0 } }
// condInstrs leave an i32 on the stack (nonzero = exit).
function forLoop(condInstrs, bodyInstrs) {
  return [BLK, LOP, ...condInstrs, BRIF(1), ...bodyInstrs, BR(0), END, END];
}
// push table value moveTable[coord*18 + m] (u16) ; coordLocal, mLocal are local idx
function moveLookup(tableOff, coordLocal, mLocal) {
  return [L(coordLocal), C(18), 'i32.mul', L(mLocal), 'i32.add', C(2), 'i32.mul', LD16(tableOff)];
}
// set hLocal = max(pruneCS[sp*NPERM+cp], pruneES[sp*NPERM+ep]); tmpLocal scratch
function p2Bound(cpL, epL, spL, hL, tmpL) {
  return [
    L(spL), C(NPERM), 'i32.mul', L(cpL), 'i32.add', LD8(Y.PRUNE_CS), LS(hL),
    L(spL), C(NPERM), 'i32.mul', L(epL), 'i32.add', LD8(Y.PRUNE_ES), LS(tmpL),
    L(tmpL), L(hL), 'i32.gt_s', IF, L(tmpL), LS(hL), END,
  ];
}
// set gFlip/gTwist/gSlice from TARGET; used by both drivers
function targetCoords() {
  return [
    C(Y.TARGET + 28), CALL(F_FLIPOF), GS(GB_FLIP),
    C(Y.TARGET + 8), CALL(F_TWISTOF), GS(GB_TWIST),
    C(Y.TARGET + 16), CALL(F_SLICEOF), GS(GB_SLICE),
  ];
}
// push max of the three phase-1 bounds for globals gFlip/gTwist/gSlice into local hL (tmpL scratch)
function p1Bound(hL, tmpL) {
  return [
    G(GB_SLICE), C(NFLIP), 'i32.mul', G(GB_FLIP), 'i32.add', LD8(Y.PRUNE_FS), LS(hL),
    G(GB_SLICE), C(NTWIST), 'i32.mul', G(GB_TWIST), 'i32.add', LD8(Y.PRUNE_TS), LS(tmpL),
    L(tmpL), L(hL), 'i32.gt_s', IF, L(tmpL), LS(hL), END,
    G(GB_FLIP), C(NTWIST), 'i32.mul', G(GB_TWIST), 'i32.add', LD8(Y.PRUNE_FT), LS(tmpL),
    L(tmpL), L(hL), 'i32.gt_s', IF, L(tmpL), LS(hL), END,
    // exact table: raise hL to the true distance (or the floor 10).
    // GB_LEAFD / GB_LSP (folded-index scratch) and GB_LCP / GB_LEP
    // (index / value) are all leaf-output registers — dead at the two
    // call sites, which run before any leaf writes them.
    ...foldedIdxE([G(GB_TWIST)], [G(GB_FLIP)], [G(GB_SLICE)],
      { ld: [G(GB_LEAFD)], st: [GS(GB_LEAFD)] }, { ld: [G(GB_LSP)], st: [GS(GB_LSP)] }), GS(GB_LCP),
    G(GB_LCP), C(2), 'i32.div_s', LD8(Y.EXACT_P1), GS(GB_LEP),
    G(GB_LCP), C(1), 'i32.and',
    IF, G(GB_LEP), C(16), 'i32.div_s', GS(GB_LEP), END,
    G(GB_LEP), C(15), 'i32.and', GS(GB_LEP),
    // v5 lazy birth: a raw 15 is "9 or >= 10" — resolve it (the root
    // bound is read once per attempt, so the check is free here).
    G(GB_LEP), C(15), 'i32.eq',
    IF, G(GB_TWIST), G(GB_FLIP), G(GB_SLICE), CALL(F_RESOLVE9), GS(GB_LEP), END,
    G(GB_LEP), C(9), 'i32.le_s',
    IF, G(GB_LEP), LS(tmpL),
    ELSE, C(10), LS(tmpL),
    END,
    L(tmpL), L(hL), 'i32.gt_s', IF, L(tmpL), LS(hL), END,
  ];
}
// push the folded (section) index of the state whose coordinate reads are
// given by the pushT/pushF/pushS instruction fragments. The identity
// achiever is baked in as a constant (T.symIdIndex, fixed at engine
// build time, after the exact table has been derived). A and B are
// scratch slots ({ ld, st } instruction fragments): the assembler's IF
// blocks are stack-neutral, so the branchy parts route through them.
function foldedIdxE(pushT, pushF, pushS, A, B) {
  const gIsId = [...pushT, LD8(Y.SYM_OF), C(T.symIdIndex), 'i32.eq'];
  return [
    ...pushT, C(4), 'i32.mul', LD32(Y.REP_IDX), C(1013760), 'i32.mul', ...A.st,
    ...gIsId,
    IF, ...pushF, ...B.st,
    ELSE,
      ...pushT, LD8(Y.SYM_OF), C(2048), 'i32.mul', ...pushF, 'i32.add', C(2), 'i32.mul', LD16(Y.FLIP_A),
      ...pushT, LD8(Y.SYM_OF), C(495), 'i32.mul', ...pushS, 'i32.add', C(2), 'i32.mul', LD16(Y.FLIP_B),
      'i32.xor', ...B.st,
    END,
    ...A.ld, ...B.ld, C(495), 'i32.mul', 'i32.add', ...A.st,
    ...gIsId,
    IF, ...pushS, ...B.st,
    ELSE,
      ...pushT, LD8(Y.SYM_OF), C(495), 'i32.mul', ...pushS, 'i32.add', C(2), 'i32.mul', LD16(Y.SLICE_SYM),
      ...B.st,
    END,
    ...A.ld, ...B.ld, 'i32.add',
  ];
}

// ---- finGet(cp=0 ep=1 sp=2) -> i32: the finish map's exact length
// for the subgroup state, or -1 beyond the map. The key
// (cp*40320 + ep)*24 + sp needs 42 bits, so it is assembled in i64
// and hashed from its two 32-bit halves with build11's finHash.
// locals 3=lo 4=hi 5=slot 6=len 7=kl 8=kh 9=key(i64) 10=res ----
function fnFinGet() {
  const cp = 0, ep = 1, sp = 2, lo = 3, hi = 4, slot = 5, len = 6, kl = 7, kh = 8, key = 9, res = 10;
  const body = [
    L(cp), 'i64.extend_i32_u', ['i64.const', 40320], 'i64.mul',
    L(ep), 'i64.extend_i32_u', 'i64.add',
    ['i64.const', 24], 'i64.mul',
    L(sp), 'i64.extend_i32_u', 'i64.add', LS(key),
    L(key), 'i32.wrap_i64', LS(lo),
    L(key), ['i64.const', 32], 'i64.shr_u', 'i32.wrap_i64', LS(hi),
    L(lo), C(2654435761), 'i32.mul',
    L(hi), C(40503), 'i32.add', C(668265263), 'i32.mul',
    'i32.xor', C(T.finSize - 1), 'i32.and', LS(slot),
    C(-2), LS(res),
    BLK, LOP,
      L(res), C(-2), 'i32.ne', BRIF(1),
      L(slot), LD8(Y.FIN_LEN), LS(len),
      L(len), C(255), 'i32.eq',
      IF, C(-1), LS(res),
      ELSE,
        L(slot), C(4), 'i32.mul', LD32(Y.FIN_KEY_LO), LS(kl),
        L(kl), L(lo), 'i32.eq', L(len), C(16), 'i32.div_s', L(hi), 'i32.eq', 'i32.and',
        IF, L(len), C(15), 'i32.and', LS(res),
        ELSE, L(slot), C(1), 'i32.add', C(T.finSize - 1), 'i32.and', LS(slot), END,
      END,
      BR(0), END, END,
    L(res),
  ];
  return encFn(body, [I32, I32, I32, I32, I32, I32, I64, I32]);
}
// ---- finDesc(cp=0 ep=1 sp=2 ell=3 off=4) -> i32: greedy descent
// through the finish map, writing the shortest finish's moves into
// P2FOUND[off..off+ell). Returns 1 on success, 0 if some step finds
// no child at ell-1 (cannot happen for an exact map; defensive).
// locals 5=ccp 6=cep 7=csp 8=cur 9=step 10=k 11=m 12=ncp 13=nep
// 14=nsp 15=fl 16=found ----
function fnFinDesc() {
  const cp = 0, ep = 1, sp = 2, ell = 3, off = 4;
  const ccp = 5, cep = 6, csp = 7, cur = 8, step = 9, k = 10, m = 11;
  const ncp = 12, nep = 13, nsp = 14, fl = 15, found = 16;
  const body = [
    L(cp), LS(ccp), L(ep), LS(cep), L(sp), LS(csp), L(ell), LS(cur), C(0), LS(step),
    BLK, LOP,
      L(cur), 'i32.eqz', BRIF(1),
      C(0), LS(found),
      C(0), LS(k),
      ...forLoop(
        [L(k), C(10), 'i32.ge_s'],
        [
          L(k), LD8(Y.P2MOVES), LS(m),
          L(k), C(1), 'i32.add', LS(k),
          L(found), 'i32.eqz',
          IF,
            ...moveLookup(Y.CP_MOVE, ccp, m), LS(ncp),
            ...moveLookup(Y.EP_MOVE, cep, m), LS(nep),
            ...moveLookup(Y.SP_MOVE, csp, m), LS(nsp),
            L(ncp), L(nep), L(nsp), CALL(F_FINGET), LS(fl),
            L(fl), L(cur), C(1), 'i32.sub', 'i32.eq',
            IF,
              L(off), L(step), 'i32.add', C(4), 'i32.mul', L(m), ST32(Y.P2FOUND),
              L(ncp), LS(ccp), L(nep), LS(cep), L(nsp), LS(csp),
              L(cur), C(1), 'i32.sub', LS(cur),
              L(step), C(1), 'i32.add', LS(step),
              C(1), LS(found),
            END,
          END,
        ]),
      L(found), 'i32.eqz', IF, C(0), 'return', END,
      BR(0), END, END,
    C(1),
  ];
  return encFn(body, Array(12).fill(I32));
}
// ---- resolve9(t=0 f=1 s=2) -> i32: resolve a raw-15 exact-table
// entry: cache 9 iff one of the state's 18 neighbours reads 8; cache
// the floor 10 otherwise. Mirrors the JS lazy rule.
// locals 3=idx 4=raw 5=m 6=nt 7=nf 8=ns 9=nidx 10=aS 11=bS 12=byt ----
function fnResolve9() {
  const t = 0, f = 1, s = 2, idx = 3, raw = 4, m = 5, nt = 6, nf = 7, ns = 8, nidx = 9, aS = 10, bS = 11, byt = 12;
  const scrA = { ld: [L(aS)], st: [LS(aS)] };
  const scrB = { ld: [L(bS)], st: [LS(bS)] };
  const rawOf = (idxLocal) => [
    L(idxLocal), C(2), 'i32.div_s', LD8(Y.EXACT_P1), LS(byt),
    L(idxLocal), C(1), 'i32.and',
    IF, L(byt), C(16), 'i32.div_s', LS(byt), END,
    L(byt), C(15), 'i32.and',
  ];
  const body = [
    ...foldedIdxE([L(t)], [L(f)], [L(s)], scrA, scrB), LS(idx),
    ...rawOf(idx), LS(raw),
    L(raw), C(15), 'i32.ne', IF, L(raw), 'return', END,
    C(10), LS(raw), C(0), LS(m),
    ...forLoop(
      [L(m), C(18), 'i32.ge_s'],
      [
        ...moveLookup(Y.TWIST_MOVE, t, m), LS(nt),
        ...moveLookup(Y.FLIP_MOVE, f, m), LS(nf),
        ...moveLookup(Y.SLICE_MOVE, s, m), LS(ns),
        L(m), C(1), 'i32.add', LS(m),
        ...foldedIdxE([L(nt)], [L(nf)], [L(ns)], scrA, scrB), LS(nidx),
        ...rawOf(nidx), C(8), 'i32.eq', IF, C(9), LS(raw), BR(2), END,
      ]),
    L(idx), C(1), 'i32.shr_u', LD8(Y.EXACT_P1), LS(byt),
    L(idx), C(1), 'i32.and',
    IF, L(byt), C(15), 'i32.and', L(raw), C(16), 'i32.mul', 'i32.or', LS(byt),
    ELSE, L(byt), C(240), 'i32.and', L(raw), 'i32.or', LS(byt), END,
    L(idx), C(1), 'i32.shr_u', L(byt), ST8(Y.EXACT_P1), L(raw),
  ];
  return encFn(body, Array(10).fill(I32));
}

// ---- permCoord(ptr=0, n=1) -> i32 ; locals 2=x 3=i 4=j 5=c ----
function fnPermCoord() {
  const ptr = 0, n = 1, x = 2, i = 3, j = 4, c = 5;
  const body = [
    C(0), LS(x), C(0), LS(i),
    ...forLoop(
      [L(i), L(n), C(1), 'i32.sub', 'i32.ge_s'],
      [
        C(0), LS(c), L(i), C(1), 'i32.add', LS(j),
        ...forLoop(
          [L(j), L(n), 'i32.ge_s'],
          [
            L(ptr), L(j), 'i32.add', LD8(), L(ptr), L(i), 'i32.add', LD8(), 'i32.lt_s',
            IF, L(c), C(1), 'i32.add', LS(c), END,
            L(j), C(1), 'i32.add', LS(j),
          ]),
        L(x), L(n), L(i), 'i32.sub', 'i32.mul', L(c), 'i32.add', LS(x),
        L(i), C(1), 'i32.add', LS(i),
      ]),
    L(x),
  ];
  return encFn(body, [I32, I32, I32, I32]);
}
// ---- sliceOf(ptr=0) -> i32 ; locals 1=x 2=k 3=i ----
function fnSliceOf() {
  const ptr = 0, x = 1, k = 2, i = 3;
  const body = [
    C(0), LS(x), C(0), LS(k), C(0), LS(i),
    ...forLoop(
      [L(i), C(12), 'i32.ge_s'],
      [
        L(ptr), L(i), 'i32.add', LD8(), C(8), 'i32.ge_s',
        IF,
          L(x),
          L(i), C(13), 'i32.mul', L(k), 'i32.add', C(1), 'i32.add', C(2), 'i32.mul', LD16(Y.CNK),
          'i32.add', LS(x),
          L(k), C(1), 'i32.add', LS(k),
        END,
        L(i), C(1), 'i32.add', LS(i),
      ]),
    L(x),
  ];
  return encFn(body, [I32, I32, I32]);
}
// ---- twistOf(ptr=0) / flipOf(ptr=0): shared shape ----
function fnTwistFlip(count, radix) {
  const ptr = 0, x = 1, i = 2;
  const body = [
    C(0), LS(x), C(0), LS(i),
    ...forLoop(
      [L(i), C(count), 'i32.ge_s'],
      [
        L(x), C(radix), 'i32.mul', L(ptr), L(i), 'i32.add', LD8(), 'i32.add', LS(x),
        L(i), C(1), 'i32.add', LS(i),
      ]),
    L(x),
  ];
  return encFn(body, [I32, I32]);
}
// ---- leafCoords(depth=0) ; locals 1=d 2=i 3=m 4=cur 5=nxt 6=src 7=tmp ----
function fnLeaf() {
  const depth = 0, d = 1, i = 2, m = 3, cur = 4, nxt = 5, src = 6, tmp = 7;
  const copyLoop = (dstLocalOrConst, srcLocalOrConst, count) => [
    C(0), LS(i),
    ...forLoop(
      [L(i), C(count), 'i32.ge_s'],
      [
        ...(Array.isArray(dstLocalOrConst) ? dstLocalOrConst : [C(dstLocalOrConst)]),
        ...(Array.isArray(srcLocalOrConst) ? srcLocalOrConst : [C(srcLocalOrConst)]),
        // stack juggling avoided: caller composes address exprs below instead
      ]),
  ];
  // copy 40 bytes TARGET -> BUFA
  const copy40 = (dstExpr, srcExpr) => [
    C(0), LS(i),
    ...forLoop(
      [L(i), C(40), 'i32.ge_s'],
      [
        ...dstExpr, L(i), 'i32.add',
        ...srcExpr, L(i), 'i32.add', LD8(),
        ST8(),
        L(i), C(1), 'i32.add', LS(i),
      ]),
  ];
  const body = [
    // The total-length search only needs permutations. Walk four
    // compact move tables instead of replaying 40 cubie fields and
    // re-ranking all three permutations at each subgroup crossing.
    G(GB_MODE), IF,
      // Sibling leaves share the prefix before their first changed move.
      // Only materialize permutation coordinates along the changed suffix.
      G(GB_VALID), LS(d), L(d), C(16), 'i32.mul', LS(i),
      L(i), LD32(Y.PERM_STACK), LS(cur), L(i), LD32(Y.PERM_STACK+4), LS(nxt),
      L(i), LD32(Y.PERM_STACK+8), LS(src), L(i), LD32(Y.PERM_STACK+12), LS(tmp),
      ...forLoop([L(d), L(depth), 'i32.ge_s'], [
        L(d), C(1), 'i32.add', LS(d), L(d), C(4), 'i32.mul', LD32(Y.P1MOVE), LS(m),
        ...moveLookup(Y.CP_MOVE, cur, m), LS(cur),
        ...moveLookup(Y.FOUR_MOVE, nxt, m), LS(nxt),
        ...moveLookup(Y.FOUR_MOVE, src, m), LS(src),
        ...moveLookup(Y.FOUR_MOVE, tmp, m), LS(tmp),
        L(d), C(16), 'i32.mul', LS(i),
        L(i), L(cur), ST32(Y.PERM_STACK), L(i), L(nxt), ST32(Y.PERM_STACK+4),
        L(i), L(src), ST32(Y.PERM_STACK+8), L(i), L(tmp), ST32(Y.PERM_STACK+12),
      ]), L(depth), GS(GB_VALID),
      L(cur), GS(GB_LCP), L(tmp), C(24), 'i32.rem_s', GS(GB_LSP),
      L(nxt), C(24), 'i32.mul', L(src), C(24), 'i32.rem_s', 'i32.add', C(2), 'i32.mul', LD16(Y.MERGE_EP), GS(GB_LEP),
      'return', END,
    ...copy40([C(Y.BUFA)], [C(Y.TARGET)]),
    C(Y.BUFA), LS(cur), C(Y.BUFB), LS(nxt),
    C(1), LS(d),
    ...forLoop(
      [L(d), L(depth), 'i32.gt_s'],
      [
        L(d), C(4), 'i32.mul', LD32(Y.P1MOVE), LS(m),
        // corners
        C(0), LS(i),
        ...forLoop(
          [L(i), C(8), 'i32.ge_s'],
          [
            L(m), C(8), 'i32.mul', L(i), 'i32.add', LD8(Y.MOVE_CP), LS(src),
            L(nxt), L(i), 'i32.add', L(cur), L(src), 'i32.add', LD8(), ST8(),
            L(nxt), C(8), 'i32.add', L(i), 'i32.add',
            L(cur), C(8), 'i32.add', L(src), 'i32.add', LD8(),
            L(m), C(8), 'i32.mul', L(i), 'i32.add', LD8(Y.MOVE_CO),
            'i32.add', C(3), 'i32.rem_s', ST8(),
            L(i), C(1), 'i32.add', LS(i),
          ]),
        // edges
        C(0), LS(i),
        ...forLoop(
          [L(i), C(12), 'i32.ge_s'],
          [
            L(m), C(12), 'i32.mul', L(i), 'i32.add', LD8(Y.MOVE_EP), LS(src),
            L(nxt), C(16), 'i32.add', L(i), 'i32.add', L(cur), C(16), 'i32.add', L(src), 'i32.add', LD8(), ST8(),
            L(nxt), C(28), 'i32.add', L(i), 'i32.add',
            L(cur), C(28), 'i32.add', L(src), 'i32.add', LD8(),
            L(m), C(12), 'i32.mul', L(i), 'i32.add', LD8(Y.MOVE_EO),
            'i32.add', C(1), 'i32.and', ST8(),
            L(i), C(1), 'i32.add', LS(i),
          ]),
        L(cur), LS(tmp), L(nxt), LS(cur), L(tmp), LS(nxt),
        L(d), C(1), 'i32.add', LS(d),
      ]),
    ...copy40([C(Y.LEAF)], [L(cur)]),
    C(Y.LEAF), C(8), CALL(F_PERMCOORD), GS(GB_LCP),
    C(Y.LEAF + 16), C(8), CALL(F_PERMCOORD), GS(GB_LEP),
    C(0), LS(i),
    ...forLoop(
      [L(i), C(4), 'i32.ge_s'],
      [
        C(Y.TMP4), L(i), 'i32.add',
        C(Y.LEAF + 24), L(i), 'i32.add', LD8(), C(8), 'i32.sub',
        ST8(),
        L(i), C(1), 'i32.add', LS(i),
      ]),
    C(Y.TMP4), C(4), CALL(F_PERMCOORD), GS(GB_LSP),
  ];
  return encFn(body, [I32, I32, I32, I32, I32, I32, I32]);
}

// ---- dfs2 v2: the bound travels with the call. The parent loop computes
// each child's bound (cascade, same max value as v1) and only calls dfs2
// for children that pass; a call therefore always enters a live node.
// dfs2(cp=0 ep=1 sp=2 depth=3 limit=4 prevFace=5 rootSkip=6 h=7) -> i32
// locals 8=base 9=k 10=m 11=f 12=r 13=tmp 14=count 15=skip 16=ncp 17=nep 18=nsp 19=hc 20=pass
function fnDfs2() {
  const cp = 0, ep = 1, sp = 2, depth = 3, limit = 4, prevFace = 5, rootSkip = 6, h = 7;
  const base = 8, k = 9, m = 10, f = 11, r = 12, tmp = 13, count = 14, skip = 15;
  const ncp = 16, nep = 17, nsp = 18, hc = 19, pass = 20, fel = 21;
  const body = [
    ...budgetCheck(),
    L(h), 'i32.eqz',
    IF, L(depth), GS(GB_P2FD), C(1), 'return', END,
    L(prevFace), C(1), 'i32.add', C(21), 'i32.mul', C(Y.ALLOW2), 'i32.add', LS(base),
    L(base), LD8(), LS(count),
    C(0), LS(k),
    ...forLoop(
      [L(k), L(count), 'i32.ge_s'],
      [
        L(base), C(1), 'i32.add', L(k), C(2), 'i32.mul', 'i32.add', LD8(), LS(m),
        L(base), C(2), 'i32.add', L(k), C(2), 'i32.mul', 'i32.add', LD8(), LS(f),
        L(k), C(1), 'i32.add', LS(k),
        L(depth), 'i32.eqz', L(f), L(rootSkip), 'i32.eq', 'i32.and', LS(skip),
        L(skip), 'i32.eqz',
        IF,
          ...moveLookup(Y.CP_MOVE, cp, m), LS(ncp),
          ...moveLookup(Y.EP_MOVE, ep, m), LS(nep),
          ...moveLookup(Y.SP_MOVE, sp, m), LS(nsp),
          // cascade bound for the child
          L(nsp), C(NPERM), 'i32.mul', L(ncp), 'i32.add', LD8(Y.PRUNE_CS), LS(hc),
          L(depth), C(1), 'i32.add', L(hc), 'i32.add', L(limit), 'i32.le_s', LS(pass),
          L(pass),
          IF,
            L(nsp), C(NPERM), 'i32.mul', L(nep), 'i32.add', LD8(Y.PRUNE_ES), LS(tmp),
            L(tmp), L(hc), 'i32.gt_s',
            IF,
              L(tmp), LS(hc),
              L(depth), C(1), 'i32.add', L(hc), 'i32.add', L(limit), 'i32.le_s', LS(pass),
            END,
          END,
          // v5: the finish map's exact length joins the cascade
          // (build11's dfs2m step): where the map reaches, the bound
          // is exact, so the child is recursed at its true distance.
          L(pass),
          IF,
            L(ncp), L(nep), L(nsp), CALL(F_FINGET), LS(fel),
            L(fel), C(0), 'i32.ge_s',
            IF,
              L(fel), L(hc), 'i32.gt_s',
              IF,
                L(fel), LS(hc),
                L(depth), C(1), 'i32.add', L(hc), 'i32.add', L(limit), 'i32.le_s', LS(pass),
              END,
            ELSE,
              // A miss is also a bound: all finishes of <=8 moves are
              // in the ball. No face merge remains inside this DFS.
              L(limit), L(depth), 'i32.sub', C(1 + FIN_DEPTH), 'i32.gt_s', LS(pass),
            END,
          END,
          L(pass),
          IF,
            L(depth), C(1), 'i32.add', C(4), 'i32.mul', L(m), ST32(Y.P2MOVE),
            L(ncp), L(nep), L(nsp), L(depth), C(1), 'i32.add', L(limit), L(f), C(-1), L(hc),
            CALL(F_DFS2), LS(r),
            L(r), IF, L(r), 'return', END,
          END,
        END,
      ]),
    C(0),
  ];
  return encFn(body, Array(14).fill(I32));
}
// ---- phase2From(cp=0 ep=1 sp=2 limit=3 freeFace=4) -> i32
// locals 5=h 6=k 7=m 8=r 9=d 10=tmp 11=ncp 12=nep 13=nsp 14=hc 15=pass ----
function fnP2From() {
  const cp = 0, ep = 1, sp = 2, limit = 3, freeFace = 4;
  const h = 5, k = 6, m = 7, r = 8, d = 9, tmp = 10, ncp = 11, nep = 12, nsp = 13, hc = 14, pass = 15;
  const ell = 16, dok = 17;
  const copyFound = (shift) => [
    C(1), LS(d),
    ...forLoop(
      [L(d), G(GB_P2FD), 'i32.gt_s'],
      [
        L(d), C(shift), 'i32.add', C(4), 'i32.mul', L(d), C(4), 'i32.mul', LD32(Y.P2MOVE), ST32(Y.P2FOUND),
        L(d), C(1), 'i32.add', LS(d),
      ]),
  ];
  const body = [
    // Most late splits leave only a few moves. Check cheap projections
    // before probing the large finish hash; allow the boundary merge.
    L(sp), C(NPERM), 'i32.mul', L(cp), 'i32.add', LD8(Y.PRUNE_CS), L(limit), C(1), 'i32.add', 'i32.gt_s', IF, C(0), 'return', END,
    L(sp), C(NPERM), 'i32.mul', L(ep), 'i32.add', LD8(Y.PRUNE_ES), L(limit), C(1), 'i32.add', 'i32.gt_s', IF, C(0), 'return', END,
    // v5 finish-map fast path: where the map reaches, the finish
    // length is exact — no loose-bound DFS at all. A state at exact
    // length ell <= limit is finished by greedy descent (budget
    // charged ell, as build11 charged it); ell == limit+1 with a
    // free face completes when a first move on the free face lands
    // on a state at ell-1 (the merged length then fits the limit,
    // exactly the old raw accounting's case, with an exact arbiter);
    // ell > limit is an exact proof of "no finish within limit".
    L(cp), L(ep), L(sp), CALL(F_FINGET), LS(ell),
    L(ell), C(0), 'i32.ge_s',
    IF,
      L(ell), 'i32.eqz',
      IF, C(0), GS(GB_P2LEN), C(1), 'return', END,
      L(ell), L(limit), 'i32.le_s',
      IF,
        G(GB_BUDGET), L(ell), 'i64.extend_i32_s', 'i64.sub', GS(GB_BUDGET),
        L(cp), L(ep), L(sp), L(ell), C(0), CALL(F_FINDESC), LS(dok),
        L(dok),
        IF, L(ell), GS(GB_P2LEN), C(1), 'return', END,
      END,
      L(ell), L(limit), C(1), 'i32.add', 'i32.eq', L(freeFace), C(0), 'i32.ge_s', 'i32.and',
      IF,
        C(0), LS(k),
        ...forLoop(
          [L(k), C(10), 'i32.ge_s'],
          [
            L(k), LD8(Y.P2MOVES), LS(m),
            L(k), C(1), 'i32.add', LS(k),
            L(m), C(3), 'i32.div_s', L(freeFace), 'i32.eq',
            IF,
              ...moveLookup(Y.CP_MOVE, cp, m), LS(ncp),
              ...moveLookup(Y.EP_MOVE, ep, m), LS(nep),
              ...moveLookup(Y.SP_MOVE, sp, m), LS(nsp),
              L(ncp), L(nep), L(nsp), CALL(F_FINGET), L(ell), C(1), 'i32.sub', 'i32.eq',
              IF,
                G(GB_BUDGET), L(ell), 'i64.extend_i32_s', 'i64.sub', GS(GB_BUDGET),
                C(0), L(m), ST32(Y.P2FOUND),
                L(ncp), L(nep), L(nsp), L(ell), C(1), 'i32.sub', C(1), CALL(F_FINDESC), LS(dok),
                L(dok),
                IF, L(ell), GS(GB_P2LEN), C(1), 'return', END,
              END,
            END,
          ]),
        C(0), 'return',
      END,
      L(ell), L(limit), 'i32.gt_s',
      IF, C(0), 'return', END,
    END,
    L(ell), C(0), 'i32.lt_s', L(limit), C(FIN_DEPTH), 'i32.lt_s', 'i32.and',
    IF, C(0), 'return', END,
    ...p2Bound(cp, ep, sp, h, tmp),
    L(h), 'i32.eqz',
    IF, C(0), GS(GB_P2LEN), C(1), 'return', END,
    L(h), L(limit), 'i32.gt_s',
    IF, C(0), 'return', END,
    L(freeFace), C(0), 'i32.ge_s',
    IF,
      C(0), LS(k),
      ...forLoop(
        [L(k), C(10), 'i32.ge_s'],
        [
          L(k), LD8(Y.P2MOVES), LS(m),
          L(k), C(1), 'i32.add', LS(k),
          L(m), C(3), 'i32.div_s', L(freeFace), 'i32.eq',
          IF,
            ...moveLookup(Y.CP_MOVE, cp, m), LS(ncp),
            ...moveLookup(Y.EP_MOVE, ep, m), LS(nep),
            ...moveLookup(Y.SP_MOVE, sp, m), LS(nsp),
            // child bound cascade (depth 0)
            L(nsp), C(NPERM), 'i32.mul', L(ncp), 'i32.add', LD8(Y.PRUNE_CS), LS(hc),
            L(hc), L(limit), 'i32.le_s', LS(pass),
            L(pass),
            IF,
              L(nsp), C(NPERM), 'i32.mul', L(nep), 'i32.add', LD8(Y.PRUNE_ES), LS(tmp),
              L(tmp), L(hc), 'i32.gt_s',
              IF,
                L(tmp), LS(hc),
                L(hc), L(limit), 'i32.le_s', LS(pass),
              END,
            END,
            // if hc==0 -> assemble & return 1.
            L(hc), 'i32.eqz',
            IF,
              C(0), GS(GB_P2FD),
              C(0), L(m), ST32(Y.P2FOUND),
              ...copyFound(0),
              G(GB_P2FD), C(1), 'i32.add', GS(GB_P2LEN),
              C(1), 'return',
            END,
            L(pass),
            IF,
              L(ncp), L(nep), L(nsp), C(0), L(limit), L(freeFace), C(-1), L(hc),
              CALL(F_DFS2), LS(r),
              L(r), C(1), 'i32.eq',
              IF,
                C(0), L(m), ST32(Y.P2FOUND),
                ...copyFound(0),
                G(GB_P2FD), C(1), 'i32.add', GS(GB_P2LEN),
                C(1), 'return',
              END,
              L(r), C(2), 'i32.eq',
              IF, C(2), 'return', END,
            END,
          END,
        ]),
    END,
    // v1 semantics: fall through to the plain search (rootSkip = freeFace)
    // when no free-face-first move succeeded.
    L(cp), L(ep), L(sp), C(0), L(limit), C(-1), L(freeFace), L(h),
    CALL(F_DFS2), LS(r),
    L(r), C(1), 'i32.eq',
    IF,
      ...copyFound(-1),
      G(GB_P2FD), GS(GB_P2LEN),
      C(1), 'return',
    END,
    L(r),
  ];
  return encFn(body, Array(13).fill(I32));
}
// ---- dfs1 v2: bound travels with the call (see dfs2 note).
// dfs1(flip=0 twist=1 slice=2 depth=3 limit=4 prevFace=5 exactLeaf=6 h=7) -> i32
// locals 8=base 9=k 10=m 11=f 12=r 13=tmp 14=count 15=d 16=ff
//        17=nflip 18=ntwist 19=nslice 20=hc 21=pass ----
function fnDfs1() {
  const flip = 0, twist = 1, slice = 2, depth = 3, limit = 4, prevFace = 5, exactLeaf = 6, h = 7;
  const base = 8, k = 9, m = 10, f = 11, r = 12, tmp = 13, count = 14, d = 15, ff = 16;
  const nflip = 17, ntwist = 18, nslice = 19, hc = 20, pass = 21;
  const eidx = 22, ev = 23, feA = 24, feB = 25;
  // Before changing a path, invalidate precisely its cached suffix.
  const trimPrefix = [L(depth), G(GB_VALID), 'i32.lt_s', IF, L(depth), GS(GB_VALID), END];
  // A projected bound can restrict children only with zero or one ply of
  // slack. Decode the masks produced by bfsP1 directly at the parent.
  const project = (off, a, b, stride) => [
    L(a), C(stride), 'i32.mul', L(b), 'i32.add', C(4), 'i32.mul', LD32(off), LS(tmp),
    L(tmp), C(24), 'i32.shr_u', LS(ev),
    L(d), L(ev), C(1), 'i32.add', 'i32.le_s', IF,
      L(tmp), C(18), 'i32.shr_u', C(63), 'i32.and', C(4), 'i32.mul', LD32(Y.FACE_MASK), LS(base),
      L(d), L(ev), 'i32.eq', IF, L(count), L(tmp), L(base), 'i32.and', 'i32.and', LS(count),
      ELSE, L(count), L(tmp), L(base), 'i32.or', 'i32.and', LS(count), END,
    END,
  ];
  const body = [
    ...budgetCheck(),
    // leaf?
    L(h), 'i32.eqz',
    IF,
      L(exactLeaf), 'i32.eqz', L(depth), L(limit), 'i32.eq', 'i32.or',
      IF,
        G(GB_MODE), 'i32.eqz',
        IF, L(depth), GS(GB_LEAFD), C(1), 'return', END,
        L(depth), CALL(F_LEAF),
        L(depth), C(0), 'i32.gt_s',
        IF, L(depth), C(4), 'i32.mul', LD32(Y.P1MOVE), C(3), 'i32.div_s', LS(ff),
        ELSE, C(-1), LS(ff),
        END,
        G(GB_LCP), G(GB_LEP), G(GB_LSP), G(GB_TLIMIT), L(depth), 'i32.sub', L(ff),
        CALL(F_P2FROM), LS(r),
        G(GB_PAIR), IF, L(r), 'i32.eqz', IF,
          // P and P' differ by left multiplication by P2. They
          // have identical phase-1 trees; test the second finish
          // here rather than doing that entire search twice.
          G(GB_PAIR), C(1), 'i32.sub', LS(k),
          L(k), C(NPERM), 'i32.mul', G(GB_LCP), 'i32.add', C(2), 'i32.mul', LD16(Y.LEFT_CP),
          L(k), C(NPERM), 'i32.mul', G(GB_LEP), 'i32.add', C(2), 'i32.mul', LD16(Y.LEFT_EP),
          L(k), C(24), 'i32.mul', G(GB_LSP), 'i32.add', C(2), 'i32.mul', LD16(Y.LEFT_SP),
          G(GB_TLIMIT), L(depth), 'i32.sub', L(ff), CALL(F_P2FROM), LS(r),
          L(r), C(1), 'i32.eq', IF, C(1), GS(GB_ALT), END,
        END, END,
        L(r), C(1), 'i32.eq',
        IF,
          C(0), LS(d),
          ...forLoop(
            [L(d), L(depth), 'i32.ge_s'],
            [
              L(d), C(4), 'i32.mul', L(d), C(1), 'i32.add', C(4), 'i32.mul', LD32(Y.P1MOVE), ST32(Y.OUTMOVES),
              L(d), C(1), 'i32.add', LS(d),
            ]),
          C(0), LS(d),
          ...forLoop(
            [L(d), G(GB_P2LEN), 'i32.ge_s'],
            [
              L(depth), L(d), 'i32.add', C(4), 'i32.mul', L(d), C(4), 'i32.mul', LD32(Y.P2FOUND), ST32(Y.OUTMOVES),
              L(d), C(1), 'i32.add', LS(d),
            ]),
          C(0), L(depth), G(GB_P2LEN), 'i32.add', ST32(Y.OUTLEN),
          C(1), 'return',
        END,
        L(r), 'return',
      END,
    END,
    L(limit), L(depth), 'i32.sub', LS(d),
    L(d), C(5), 'i32.le_s', IF,
      L(twist), C(2048), 'i32.mul', L(flip), 'i32.add', C(495), 'i32.mul', L(slice), 'i32.add', LS(eidx),
      L(eidx), C(0x9e3779b1|0), 'i32.mul', C(14), 'i32.shr_u', LS(k),
      BLK, LOP,
        L(k), C(12), 'i32.mul', C(Y.P1_NEAR), 'i32.add', LS(base),
        L(base), LD32(), L(eidx), C(1), 'i32.add', 'i32.eq', BRIF(1),
        L(k), C(1), 'i32.add', C(0x3ffff), 'i32.and', LS(k), BR(0), END, END,
      // At five plies, jump directly to each compatible subgroup leaf.
      // Prefix nodes and tested leaves still consume the caller's budget.
      // solveFirst (non-exact phase-1 depth) needs the original short walk.
      L(d), C(5), 'i32.eq', L(exactLeaf), 'i32.and', IF,
        L(k), C(4), 'i32.mul', LD32(Y.TAIL_START+4), LS(count),
        L(k), C(4), 'i32.mul', LD32(Y.TAIL_START), LS(k),
        L(prevFace), C(1), 'i32.add', C(4), 'i32.mul', LD32(Y.ALLOW_MASK), LS(pass),
        ...forLoop([L(k), L(count), 'i32.ge_s'], [
          L(k), C(4), 'i32.mul', LD32(Y.TAIL_MOVES), LS(tmp),
          L(k), C(1), 'i32.add', LS(k),
          L(pass), C(1), L(tmp), C(20), 'i32.shr_u', 'i32.shl', 'i32.and', IF,
            ...trimPrefix,
            ...[20,15,10,5,0].flatMap((shift,i) => [
              L(depth), C(i+1), 'i32.add', C(4), 'i32.mul',
              L(tmp), C(shift), 'i32.shr_u', C(31), 'i32.and', ST32(Y.P1MOVE),
            ]),
            C(0), C(0), C(SLICE_GOAL), L(limit), L(limit), L(tmp), C(31), 'i32.and', C(3), 'i32.div_s', C(1), C(0),
            CALL(F_DFS1), LS(r), L(r), IF, L(r), 'return', END,
          END,
        ]), C(0), 'return', END,
      L(base), LD32(4), LS(tmp), L(tmp), C(18), 'i32.shr_u', LS(ev),
      L(prevFace), C(1), 'i32.add', C(4), 'i32.mul', LD32(Y.ALLOW_MASK), LS(count),
      L(d), L(ev), 'i32.eq', IF,
        L(count), L(tmp), 'i32.and', LS(count),
      ELSE, L(d), L(ev), C(1), 'i32.add', 'i32.eq', IF,
        L(count), L(base), LD32(8), 'i32.and', LS(count), END, END,
      ...forLoop([L(count), 'i32.eqz'], [
        L(count), 'i32.ctz', LS(m), L(count), L(count), C(1), 'i32.sub', 'i32.and', LS(count),
        ...moveLookup(Y.FLIP_MOVE, flip, m), LS(nflip),
        ...moveLookup(Y.TWIST_MOVE, twist, m), LS(ntwist),
        ...moveLookup(Y.SLICE_MOVE, slice, m), LS(nslice),
        ...trimPrefix, L(depth), C(1), 'i32.add', C(4), 'i32.mul', L(m), ST32(Y.P1MOVE),
        L(nflip), L(ntwist), L(nslice), L(depth), C(1), 'i32.add', L(limit), L(m), C(3), 'i32.div_s', L(exactLeaf),
        L(nflip), L(ntwist), 'i32.or', L(nslice), C(SLICE_GOAL), 'i32.xor', 'i32.or',
        CALL(F_DFS1), LS(r), L(r), IF, L(r), 'return', END,
      ]),
      C(0), 'return', END,
    L(prevFace), C(1), 'i32.add', C(4), 'i32.mul', LD32(Y.ALLOW_MASK), LS(count),
    ...project(Y.MASK_FS, slice, flip, NFLIP),
    ...project(Y.MASK_TS, slice, twist, NTWIST),
    ...project(Y.MASK_FT, flip, twist, NTWIST),
    ...forLoop([L(count), 'i32.eqz'], [
      L(count), 'i32.ctz', LS(m), L(count), L(count), C(1), 'i32.sub', 'i32.and', LS(count),
      ...moveLookup(Y.FLIP_MOVE, flip, m), LS(nflip),
      ...moveLookup(Y.TWIST_MOVE, twist, m), LS(ntwist),
      ...moveLookup(Y.SLICE_MOVE, slice, m), LS(nslice),
      // At >=10 remaining the exact table's capped bound cannot prune.
      L(d), C(10), 'i32.le_s', IF,
        ...foldedIdxE([L(ntwist)], [L(nflip)], [L(nslice)],
          { ld: [L(feA)], st: [LS(feA)] }, { ld: [L(feB)], st: [LS(feB)] }), LS(eidx),
        L(eidx), C(1), 'i32.shr_u', LD8(Y.EXACT_P1),
        L(eidx), C(1), 'i32.and', C(4), 'i32.mul', 'i32.shr_u', C(15), 'i32.and', LS(ev),
        L(ev), C(15), 'i32.eq', L(d), C(10), 'i32.eq', 'i32.and',
        IF, L(ntwist), L(nflip), L(nslice), CALL(F_RESOLVE9), LS(ev), END,
        L(ev), L(d), 'i32.ge_s', BRIF(1), // continue loop
      END,
      ...trimPrefix, L(depth), C(1), 'i32.add', C(4), 'i32.mul', L(m), ST32(Y.P1MOVE),
      L(nflip), L(ntwist), L(nslice), L(depth), C(1), 'i32.add', L(limit), L(m), C(3), 'i32.div_s', L(exactLeaf),
      L(nflip), L(ntwist), 'i32.or', L(nslice), C(SLICE_GOAL), 'i32.xor', 'i32.or',
      CALL(F_DFS1), LS(r), L(r), IF, L(r), 'return', END,
    ]),
    C(0),
  ];
  return encFn(body, Array(18).fill(I32));
}
// ---- tryTotal(limit=0, start=1) -> i32 ; locals 2=h1 3=n1 4=r 5=tmp ----
function fnTryTotal() {
  const limit = 0, start = 1, h1 = 2, n1 = 3, r = 4, tmp = 5;
  const body = [
    C(1), GS(GB_MODE), C(0), GS(GB_VALID), L(limit), GS(GB_TLIMIT),
    ...targetCoords(),
    ...p1Bound(h1, tmp),
    // A precomputed exact phase-1 distance can exceed the table floor;
    // skip every n1 layer that cannot reach the subgroup.
    L(start), L(h1), 'i32.gt_s',
    IF, L(start), LS(h1), END,
    L(h1), LS(n1),
    ...forLoop(
      [L(n1), L(limit), 'i32.gt_s'],
      [
        G(GB_FLIP), G(GB_TWIST), G(GB_SLICE), C(0), L(n1), C(-1), C(1), L(h1),
        CALL(F_DFS1), LS(r),
        L(r), C(1), 'i32.eq', IF, C(1), 'return', END,
        L(r), C(2), 'i32.eq', IF, C(2), 'return', END,
        L(n1), C(1), 'i32.add', LS(n1),
      ]),
    C(0),
  ];
  return encFn(body, [I32, I32, I32, I32, I32]);
}
// ---- solveFirst() -> i32 ; locals 0=limit 1=r 2=d1 3=ff 4=h2 5=i 6=solved 7=tmp ----
function fnSolveFirst() {
  const limit = 0, r = 1, d1 = 2, ff = 3, h2 = 4, i = 5, solved = 6, tmp = 7;
  const body = [
    C(0), GS(GB_MODE),
    ...targetCoords(),
    ...p1Bound(limit, tmp), // limit := h0
    BLK, LOP,
      G(GB_FLIP), G(GB_TWIST), G(GB_SLICE), C(0), L(limit), C(-1), C(0), L(limit),
      CALL(F_DFS1), LS(r),
      L(r), C(1), 'i32.eq', BRIF(1),
      L(r), C(2), 'i32.eq', IF, C(-1), 'return', END,
      L(limit), C(1), 'i32.add', LS(limit),
    BR(0), END, END,
    G(GB_LEAFD), LS(d1),
    L(d1), CALL(F_LEAF),
    C(1), LS(solved),
    C(0), LS(i),
    ...forLoop(
      [L(i), C(8), 'i32.ge_s'],
      [
        C(Y.LEAF), L(i), 'i32.add', LD8(), L(i), 'i32.ne',
        C(Y.LEAF + 8), L(i), 'i32.add', LD8(), 'i32.eqz', 'i32.eqz',
        'i32.or', IF, C(0), LS(solved), END,
        L(i), C(1), 'i32.add', LS(i),
      ]),
    C(0), LS(i),
    ...forLoop(
      [L(i), C(12), 'i32.ge_s'],
      [
        C(Y.LEAF + 16), L(i), 'i32.add', LD8(), L(i), 'i32.ne',
        C(Y.LEAF + 28), L(i), 'i32.add', LD8(), 'i32.eqz', 'i32.eqz',
        'i32.or', IF, C(0), LS(solved), END,
        L(i), C(1), 'i32.add', LS(i),
      ]),
    L(solved),
    IF,
      C(0), LS(i),
      ...forLoop(
        [L(i), L(d1), 'i32.ge_s'],
        [
          L(i), C(4), 'i32.mul', L(i), C(1), 'i32.add', C(4), 'i32.mul', LD32(Y.P1MOVE), ST32(Y.OUTMOVES),
          L(i), C(1), 'i32.add', LS(i),
        ]),
      C(0), L(d1), ST32(Y.OUTLEN),
      L(d1), 'return',
    END,
    L(d1), C(0), 'i32.gt_s',
    IF, L(d1), C(4), 'i32.mul', LD32(Y.P1MOVE), C(3), 'i32.div_s', LS(ff),
    ELSE, C(-1), LS(ff),
    END,
    // h2 from the leaf globals
    G(GB_LSP), C(NPERM), 'i32.mul', G(GB_LCP), 'i32.add', LD8(Y.PRUNE_CS), LS(h2),
    G(GB_LSP), C(NPERM), 'i32.mul', G(GB_LEP), 'i32.add', LD8(Y.PRUNE_ES), LS(tmp),
    L(tmp), L(h2), 'i32.gt_s', IF, L(tmp), LS(h2), END,
    L(h2), LS(limit),
    BLK, LOP,
      G(GB_LCP), G(GB_LEP), G(GB_LSP), L(limit), L(ff),
      CALL(F_P2FROM), LS(r),
      L(r), C(1), 'i32.eq',
      IF,
        C(0), LS(i),
        ...forLoop(
          [L(i), L(d1), 'i32.ge_s'],
          [
            L(i), C(4), 'i32.mul', L(i), C(1), 'i32.add', C(4), 'i32.mul', LD32(Y.P1MOVE), ST32(Y.OUTMOVES),
            L(i), C(1), 'i32.add', LS(i),
          ]),
        C(0), LS(i),
        ...forLoop(
          [L(i), G(GB_P2LEN), 'i32.ge_s'],
          [
            L(d1), L(i), 'i32.add', C(4), 'i32.mul', L(i), C(4), 'i32.mul', LD32(Y.P2FOUND), ST32(Y.OUTMOVES),
            L(i), C(1), 'i32.add', LS(i),
          ]),
        L(d1), G(GB_P2LEN), 'i32.add', LS(tmp),
        C(0), L(tmp), ST32(Y.OUTLEN),
        L(tmp), 'return',
      END,
      L(r), C(2), 'i32.eq', IF, C(-1), 'return', END,
      L(limit), C(1), 'i32.add', LS(limit),
    BR(0), END, END,
    C(0),
  ];
  return encFn(body, [I32, I32, I32, I32, I32, I32, I32, I32]);
}
// ---- module assembly ----
function buildModule() {
  const FUNC = 0x60;
  const types = [
    [FUNC, 2, I32, I32, 1, I32],          // 0 permCoord (i32,i32)->i32
    [FUNC, 1, I32, 1, I32],               // 1 coordOf (i32)->i32
    [FUNC, 1, I32, 0],                    // 2 leafCoords (i32)->()
    [FUNC, 8, I32, I32, I32, I32, I32, I32, I32, I32, 1, I32], // 3 dfs2
    [FUNC, 5, I32, I32, I32, I32, I32, 1, I32],           // 4 phase2From
    [FUNC, 8, I32, I32, I32, I32, I32, I32, I32, I32, 1, I32], // 5 dfs1
    [FUNC, 1, I32, 1, I32],               // 6 tryTotal (i32)->i32
    [FUNC, 0, 1, I32],                    // 7 solveFirst ()->i32
    [FUNC, 3, I32, I32, I32, 1, I32],     // 8 finGet / resolve9 (i32,i32,i32)->i32
    [FUNC, 5, I32, I32, I32, I32, I32, 1, I32], // 9 finDesc (i32 x5)->i32
    [FUNC, 2, I32, I32, 1, I32],               // 10 tryTotal (i32,i32)->i32
  ];
  const typeIdx = [0, 1, 1, 1, 2, 3, 4, 5, 10, 7, 8, 9, 8];
  const bodies = [
    fnPermCoord(), fnSliceOf(), fnTwistFlip(7, 3), fnTwistFlip(11, 2), fnLeaf(),
    fnDfs2(), fnP2From(), fnDfs1(), fnTryTotal(), fnSolveFirst(),
    fnFinGet(), fnFinDesc(), fnResolve9(),
  ];
  const encName = (s) => {
    const bytes = [...new TextEncoder().encode(s)];
    return [...uleb(bytes.length), ...bytes];
  };
  const globals = [
    [I64, 1, 0x42, ...sleb(0), 0x0b],
    ...Array.from({ length: GB_VALID }, () => [I32, 1, 0x41, ...sleb(0), 0x0b]),
  ];
  const exports_ = [
    [...encName('mem'), 0x02, 0],
    [...encName('budget'), 0x03, 0],
    [...encName('pair'), 0x03, GB_PAIR],
    [...encName('alt'), 0x03, GB_ALT],
    [...encName('tryTotal'), 0x00, F_TRYTOTAL],
    [...encName('solveFirst'), 0x00, F_SOLVEFIRST],
    [...encName('p2from'), 0x00, F_P2FROM],
    [...encName('leaf'), 0x00, F_LEAF],
    [...encName('dfs1'), 0x00, F_DFS1],
    [...encName('finget'), 0x00, F_FINGET],
  ];
  const mod = [
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, vec(types)),
    ...section(2, vec([[...encName('env'), ...encName('mem'), 0x02, 0, ...uleb(Y.PAGES)]])),
    ...section(3, vec(typeIdx.map((t) => uleb(t)))),
    ...section(6, vec(globals)),
    ...section(7, vec(exports_)),
    ...section(10, vec(bodies)),
  ];
  return new Uint8Array(mod);
}

// Fill a freshly instantiated module's memory with the JS-built tables.
// tables: the object from the reference module (twistMove, ..., MOVES, CNK not included)
function fillMemory(mem, T, helpers) {
  const u8 = new Uint8Array(mem.buffer);
  const u16 = new Uint16Array(mem.buffer);
  const put16 = (off, arr) => { u16.set(arr, off / 2); };
  put16(Y.TWIST_MOVE, T.twistMove);
  put16(Y.FLIP_MOVE, T.flipMove);
  put16(Y.SLICE_MOVE, T.sliceMove);
  const fourMove = new Uint16Array(mem.buffer, Y.FOUR_MOVE, 495*24*18);
  const mergeEp = new Uint16Array(mem.buffer, Y.MERGE_EP, 70*24*24);
  const perms = Array.from({length: 24}, (_, p) => permFromCoord(p, 4));
  for (let s = 0; s < 495; s++) {
    const pos = repSliceEp(s);
    for (let p = 0; p < 24; p++) {
      const ep = pos.map(x => x < 8 ? x : 8 + perms[p][x-8]);
      for (let m = 0; m < 18; m++)
        fourMove[(s*24+p)*18+m] = fourOf(T.MOVES[m].ep.map(i => ep[i]), 8);
      if (s < 70) for (let q = 0; q < 24; q++) {
        const ud = pos.slice(0, 8).map(x => x >= 8 ? perms[p][x-8] : 4+perms[q][x]);
        mergeEp[(s*24+p)*24+q] = permCoord(ud, 8);
      }
    }
  }
  put16(Y.CP_MOVE, T.cpMove);
  // Left multiplication by a side half-turn at a subgroup leaf
  // relabels cubies (as opposed to permuting their positions).
  const halfTurns = [4,7,13,16].map(m => T.MOVES[m]);
  for (let i = 0; i < NPERM; i++) {
    const p = permFromCoord(i, 8);
    for (let j = 0; j < 4; j++) {
      const mv = halfTurns[j], k = j*NPERM+i;
      u16[Y.LEFT_CP/2+k] = permCoord(p.map(x => mv.cp[x]), 8);
      u16[Y.LEFT_EP/2+k] = permCoord(p.map(x => mv.ep[x]), 8);
    }
  }
  for (let i = 0; i < 24; i++) for (let j = 0; j < 4; j++)
    u16[Y.LEFT_SP/2+j*24+i] = permCoord(perms[i].map(x => halfTurns[j].ep[x+8]-8), 4);
  put16(Y.EP_MOVE, T.epMove);
  put16(Y.SP_MOVE, T.spMove);
  u8.set(T.pruneCS, Y.PRUNE_CS);
  u8.set(T.pruneES, Y.PRUNE_ES);
  u8.set(T.symOf, Y.SYM_OF);
  new Int32Array(mem.buffer).set(T.repIdxOf, Y.REP_IDX / 4);
  put16(Y.FLIP_A, T.flipA);
  put16(Y.FLIP_B, T.flipB);
  put16(Y.SLICE_SYM, T.sliceSym);
  for (let mv = 0; mv < 18; mv++) {
    const M = T.MOVES[mv];
    u8.set(M.cp, Y.MOVE_CP + mv * 8);
    u8.set(M.co, Y.MOVE_CO + mv * 8);
    u8.set(M.ep, Y.MOVE_EP + mv * 12);
    u8.set(M.eo, Y.MOVE_EO + mv * 12);
  }
  const cnk = helpers.cnkTable(); // Uint16Array(169)
  u16.set(cnk, Y.CNK / 2);
  u8.set(P2MOVES_LIST, Y.P2MOVES);
  // allowed-move lists, same construction as the JS reference
  const moveFace = (mm) => (mm / 3) | 0;
  for (let pf = -1; pf < 6; pf++) {
    const a1 = [], a2 = [];
    for (let mm = 0; mm < 18; mm++) {
      const f = moveFace(mm);
      if (f === pf) continue;
      if (pf >= 0 && f % 3 === pf % 3 && f < pf) continue;
      a1.push(mm, f);
    }
    for (const mm of P2MOVES_LIST) {
      const f = moveFace(mm);
      if (f === pf) continue;
      if (pf >= 0 && f % 3 === pf % 3 && f < pf) continue;
      a2.push(mm, f);
    }
    const o1 = Y.ALLOW1 + (pf + 1) * 37;
    u8[o1] = a1.length / 2;
    u8.set(a1, o1 + 1);
    const o2 = Y.ALLOW2 + (pf + 1) * 21;
    u8[o2] = a2.length / 2;
    u8.set(a2, o2 + 1);
  }
  // v5: the finish map.
  const u32 = new Uint32Array(mem.buffer);
  for (let i = 0; i < 7; i++)
    u32[(Y.ALLOW_MASK >> 2) + i] = ALLOWED1_M[i].reduce((a,m) => a | (1 << m), 0);
  // Index the radius-five ball, then record the moves to lower and
  // equal-or-lower shells. One lookup at a parent replaces as many
  // as fifteen separate cascades of child pruning-table reads.
  const near = new Uint32Array(mem.buffer, Y.P1_NEAR, 3 << 18);
  const slotOf = key => {
    let i = Math.imul(key, 0x9e3779b1) >>> 14;
    while (near[3*i] && near[3*i] !== key+1) i = (i+1) & 0x3ffff;
    return 3*i;
  };
  const queue = new Uint32Array(1 << 18);
  let n = 1;
  queue[0] = SLICE_GOAL;
  near[slotOf(SLICE_GOAL)] = SLICE_GOAL+1;
  for (let i = 0; i < n; i++) {
    const key = queue[i], slot = slotOf(key), d = near[slot+1] >>> 18;
    const tf = Math.floor(key / NSLICE), s = key % NSLICE;
    const t = tf >>> 11, f = tf & 2047;
    let down = 0, same = 0;
    for (let m = 0; m < 18; m++) {
      const nk = (T.twistMove[t*18+m]*2048 + T.flipMove[f*18+m])*495 + T.sliceMove[s*18+m];
      const ns = slotOf(nk);
      if (!near[ns]) {
        if (d < 5) {
          near[ns] = nk+1; near[ns+1] = (d+1) << 18;
          queue[n++] = nk;
        }
      } else {
        const nd = near[ns+1] >>> 18;
        if (nd < d) down |= 1 << m;
        if (nd <= d) same |= 1 << m;
      }
    }
    near[slot+1] |= down;
    near[slot+2] = same;
  }
  // Reverse-enumerate canonical tails once. A terminal G1 move can be
  // shifted into phase 2: tryTotal already visited the shorter phase-1
  // split. Prepending moves checks the canonical face order backwards.
  const starts = new Uint32Array(mem.buffer, Y.TAIL_START, (1 << 18) + 1);
  const tails = new Uint32Array(mem.buffer, Y.TAIL_MOVES, 8 * 15 ** 4);
  const enumerate = (emit, t, f, s, innerFace, len, packed) => {
    if (len === 5) {
      emit(slotOf((t * 2048 + f) * 495 + s) / 3, packed);
      return;
    }
    for (let m = 0; m < 18; m++) {
      const face = moveFace(m);
      if (len === 0 && (face % 3 === 0 || m % 3 === 1)) continue;
      if (face === innerFace || (face % 3 === innerFace % 3 && face > innerFace)) continue;
      const inv = 3 * face + 2 - m % 3;
      enumerate(emit, T.twistMove[t*18+inv], T.flipMove[f*18+inv], T.sliceMove[s*18+inv],
        face, len + 1, packed | (m << (5 * len)));
    }
  };
  enumerate(slot => starts[slot+1]++, 0, 0, SLICE_GOAL, -1, 0, 0);
  for (let i = 1; i < starts.length; i++) starts[i] += starts[i-1];
  const cursor = starts.slice();
  enumerate((slot, packed) => { tails[cursor[slot]++] = packed; }, 0, 0, SLICE_GOAL, -1, 0, 0);
  for (let i = 0; i+1 < starts.length; i++) if (starts[i+1] > starts[i]+1)
    tails.subarray(starts[i], starts[i+1]).sort(); // forward DFS order
  u32.set(FACE_MASK, Y.FACE_MASK / 4);
}

// Four labelled edges: a combination rank for their positions and a
// Lehmer rank for their order within those positions.
function fourOf(ep, first) {
  let comb = 0;
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= first && ep[i] < first+4) {
    p.push(ep[i]); comb += cnk(i, p.length);
  }
  return 24*comb + permCoord(p, 4);
}

function setTarget(mem, cube) {
  const u8 = new Uint8Array(mem.buffer);
  new Uint32Array(mem.buffer, Y.PERM_STACK, 4).set([
    permCoord(cube.cp, 8), fourOf(cube.ep, 0), fourOf(cube.ep, 4), fourOf(cube.ep, 8),
  ]);
  u8.set(cube.cp, Y.TARGET);
  u8.set(cube.co, Y.TARGET + 8);
  u8.set(cube.ep, Y.TARGET + 16);
  u8.set(cube.eo, Y.TARGET + 28);
}
function readOut(mem) {
  const u8 = new Uint8Array(mem.buffer);
  const i32 = new Int32Array(mem.buffer);
  const len = i32[Y.OUTLEN / 4];
  const moves = [];
  for (let d = 0; d < len; d++) moves.push(i32[Y.OUTMOVES / 4 + d]);
  return moves;
}

  const mod = new WebAssembly.Module(buildModule());
  const inst = new WebAssembly.Instance(mod, { env: { mem: searchMemory } });
  const ex = inst.exports;
  const Cnk = [];
  for (let n = 0; n <= 12; n++) { Cnk.push(new Array(13).fill(0)); Cnk[n][0] = 1; for (let k = 1; k <= n; k++) Cnk[n][k] = Cnk[n - 1][k - 1] + Cnk[n - 1][k]; }
  const cnkTable = new Uint16Array(169);
  for (let n = 0; n <= 12; n++) for (let k = 0; k <= 12; k++) cnkTable[n * 13 + k] = Cnk[n][k];
  fillMemory(ex.mem, T, { cnkTable: () => cnkTable });
  const api = {
    finget(cp, ep, sp) { return ex.finget(cp, ep, sp); },
    solveFirst(cube, budget) {
      setTarget(ex.mem, cube);
      ex.budget.value = BigInt(Math.max(0, Math.floor(budget.left)));
      const r = ex.solveFirst();
      budget.left = Number(ex.budget.value);
      return r < 0 ? null : readOut(ex.mem);
    },
    tryTotal(cube, limit, budget, start = 0, pair = 0) {
      setTarget(ex.mem, cube);
      ex.pair.value = pair;
      ex.alt.value = 0;
      ex.budget.value = BigInt(Math.max(0, Math.floor(budget.left)));
      const r = ex.tryTotal(limit, start | 0);
      budget.left = Number(ex.budget.value);
      return r === 1 ? { moves: readOut(ex.mem), alt: ex.alt.value !== 0 } : r === 0 ? 'proof' : 'budget';
    },
  };
  return api;
}

function initWasm() {
  try {
    wasmEngine = createWasmEngine({
      pruneCS, pruneES, twistMove, flipMove, sliceMove, cpMove, epMove, spMove, MOVES,
      symOf: symOfT, repIdxOf: repIdxOfT,
      flipA: flipAAll, flipB: flipBAll, sliceSym: sliceSymAll,
      symIdIndex,
      finSize: FIN_SIZE,
    });
  } catch { wasmEngine = null; }
}

// Search dispatch: WASM when available, the JS implementation otherwise.
function solveFirst(cube, budget) {
  const before = budget.left;
  const result = wasmEngine !== null ? wasmEngine.solveFirst(cube, budget) : solveFirstJS(cube, budget);
  addCharge(before - Math.max(0, budget.left));
  return result;
}
function tryTotal(cube, limit, budget, start = 0, pair = 0) {
  const before = budget.left;
  const result = wasmEngine !== null ? wasmEngine.tryTotal(cube, limit, budget, start, pair) : tryTotalJS(cube, limit, budget, start);
  addCharge(before - Math.max(0, budget.left));
  return result;
}

// ---------------------------------------------------------------------------
// Deep phase (v3). The breadth rounds above rotate small caps across all 48
// views; on the hardest cubes a shave lives deep in one view's tree, and a
// small cap always cuts the search before that layer completes (measured:
// v2's smaller-cap variant scored worse for exactly this reason). So after
// the breadth rounds, cubes still holding long incumbents get dedicated
// deep runs: one view at a time, one target (incumbent length - 1), a cap
// large enough to finish deep layers, views ordered by their phase-1 bound
// (strongest bound first). Eligibility and order are driven by the runtime
// incumbent lengths only — nothing is tuned to specific cubes, so the same
// mechanism allocates work on any fresh set from the same generator.
// ---------------------------------------------------------------------------

const DEEP_CAP1 = envBudget('RUBIK_B_CAP1', 1_700_000);
const DEEP_CAP2 = envBudget('RUBIK_B_CAP2', 4_000_000);

// Round-4 instrumentation (env-gated, no behavioural effect when off):
// per-attempt deep-phase accounting on stderr when RUBIK_DEBUG=1.
const DEBUG_DEEP = process.env.RUBIK_DEBUG === '1';

// View classes (rounds 3-4): the 48 views form 6 classes x 8 lanes,
// grouped by the axis pair the rotation sends to U/D (the rotation's
// back-map entries for U and D) times the inverse flag. Lanes of a class
// share d1 and phase-1 endpoint sets but traverse differently-priced
// trees.
const CLASS_KEY_OF = [];
for (let cvi = 0; cvi < 48; cvi++) {
  const cback = ROTATIONS[cvi >> 1].back;
  CLASS_KEY_OF.push([cback[0], cback[3]].sort().join('') + ((cvi & 1) ? 'i' : 'n'));
}
const CLASS_ORDER = [...new Set(CLASS_KEY_OF)].sort();
const CLASS_ID_OF = CLASS_KEY_OF.map((k) => CLASS_ORDER.indexOf(k));

// One deep sweep: every eligible cube (incumbent length >= minLen) is
// served once, worst first. Serving a cube walks its views in descending
// phase-1-bound order at target = incumbent - 1, each view allowed up to
// `cap` nodes, until one view finds a shorter solution or the walk runs
// out of views. A cube that finds is not served again in this sweep —
// the next sweep (larger cap, or lower minLen) may come back for the
// next move. Views already proven exhausted at the target (by any phase)
// are skipped in every sweep; views that merely ate a cap are retried
// by the next, larger-cap sweep.
function deepSweep(jobs, budgetNodes, minLen, cap) {
  let pool = budgetNodes;
  const served = new Set();
  while (pool > 0) {
    let pick = -1;
    for (let i = 0; i < jobs.length; i++) {
      const st = jobs[i].state;
      if (!st || st.done || st.best === null || st.len < minLen || served.has(i)) continue;
      if (pick === -1 || st.len > jobs[pick].state.len) pick = i;
    }
    if (pick === -1) break;
    served.add(pick);
    const job = jobs[pick], st = job.state;
    const target = st.len - 1;
    const ranked = st.variants
      .map((v, vi) => ({ vi, h: phase1Bound(v.c) }))
      .sort((a, b) => b.h - a.h || a.vi - b.vi);
    // V-A class round-robin: the same lanes in the same within-class
    // order as the control's descending-bound walk, but interleaved one
    // lane per class in rotation, so every class is served before any
    // class receives a second lane.
    const byClass = CLASS_ORDER.map(() => []);
    for (const o of ranked) byClass[CLASS_ID_OF[o.vi]].push(o.vi);
    const order = [];
    for (let k = 0; ; k++) {
      let any = false;
      for (let c = 0; c < byClass.length; c++) {
        if (k < byClass[c].length) { order.push(byClass[c][k]); any = true; }
      }
      if (!any) break;
    }
    for (const vi of order) {
      if (pool <= 0) break;
      if (st.proven.has(vi)) continue;
      const v = st.variants[vi];
      const given = Math.min(cap, pool);
      const budget = { left: given };
      const r = tryTotal(v.c, target, budget, v.p1 || 0);
      const spentNow = given - Math.max(0, budget.left);
      pool -= spentNow;
      st.deepSpent = (st.deepSpent || 0) + spentNow;
      if (DEBUG_DEEP) console.error(`[deep] ${job.id} sweep(minLen=${minLen},cap=${cap}) target=${target} vi=${vi} class=${CLASS_KEY_OF[vi]} spent=${spentNow} cubeDeepTotal=${st.deepSpent} result=${typeof r === 'object' ? 'found' : r}`);
      if (typeof r === 'object') {
        const cand = merged(mapSolution(v, r.moves));
        if (isSolved(applyMoves(job.cube, cand)) && cand.length < st.len) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear(); // new target length: old proofs do not apply
          if (st.len <= st.lb) st.done = true;
          break; // served: one shave per cube per sweep
        }
        st.proven.add(vi); // completed search, no improvement: exhausted
      } else if (r === 'proof') {
        st.proven.add(vi);
        if (st.proven.size >= st.variants.length) { st.done = true; break; }
      }
      // 'budget': the view ate its cap with no verdict — walk on; the
      // next sweep's larger cap may retry it.
    }
  }
  return pool;
}

// v6: polish rounds, strictly APPENDED after every v5 phase. The v5
// pipeline runs completely untouched first, so every cube reproduces
// its v5 length exactly; these rounds then attack target =
// incumbent - 1 with fresh budget and can only replace a solution
// with a strictly shorter, verified one. Per-cube lengths are
// therefore monotone in this phase — every set's score can only
// rise — which is exactly the guarantee the holdout bars want.
// Rounds serve one improveCube attempt per live cube, worst first
// (the v3 discipline: the longest incumbents carry the most score),
// the view cursor rotating inside each attempt; a cube that proves
// its target across all views retires. This phase also fixes a
// scheduling starvation measured in v5: the deep sweeps serve one
// cube to exhaustion at a time, so a set's second-longest cube (the
// practice 18s) could see zero target-17 nodes while a sibling view
// walk burned the pool. Node-count budgets: deterministic, as ever.
function polishRounds(jobs, budgetNodes, cap) {
  let pool = budgetNodes;
  const tried = new Set();
  while (pool > 0) {
    let pick = -1;
    for (let i = 0; i < jobs.length; i++) {
      const st = jobs[i].state;
      if (!st || st.done || st.best === null || tried.has(i)) continue;
      if (pick === -1 || st.len > jobs[pick].state.len) pick = i;
    }
    if (pick === -1) {
      // Every live cube has had its attempt at the current lengths:
      // start a fresh round (shuffles and proofs reset the order).
      if (!tried.size) break; // no live cube, even at the start of a round
      tried.clear();
      continue;
    }
    tried.add(pick);
    const { spent } = improveCube(jobs[pick].cube, jobs[pick].state, Math.min(cap, pool));
    pool -= spent;
  }
  return pool;
}

// v7: class focus, strictly appended after every earlier phase. The
// earlier phases walk views and caps breadth-first, which is right for
// the cheap shaves but cannot reach a deep split: measured on practice
// i008 at target 17, phase-1 depths 9..13 complete in ~1.5M nodes
// together while depth 14 alone costs more than 8M, and the view that
// holds the 17 needs ~11M before its depth-14 walk finds it. So this
// phase serves one cube at a time, worst incumbent first, walking that
// cube's classes in ascending phase-1-bound order (the class closest to
// the subgroup first: at target length T its deep splits are the
// shallowest) with a cap sized to finish a deep layer. A class that
// completes without a find is marked proven for the current target (and,
// by the class equivalence, for its seven sibling views); a class that
// eats its cap is marked cut and the cube moves on, so no class is
// re-searched from scratch until the incumbent changes. Only strictly
// shorter, verified solutions are accepted: the score can rise, never
// fall.
function classFocus(jobs, budgetNodes, cap) {
  let pool = budgetNodes;
  const pickable = (i) => {
    const st = jobs[i].state;
    if (!st || st.done || st.best === null) return false;
    const target = st.len - 1;
    if (!st.rank) {
      st.rank = st.variants
        .map((v, vi) => ({ vi, h: phase1Bound(v.c) }))
        .sort((a, b) => a.h - b.h || a.vi - b.vi);
    }
    if (st.cutTarget !== target) { st.cut = new Set(); st.cutTarget = target; }
    for (const o of st.rank) if (!st.proven.has(o.vi) && !st.cut.has(o.vi)) return true;
    return false;
  };
  // Worst cube first and served until it retires: a cube's classes are
  // walked in order (a cut class is not retried at this target), because a
  // deep shave needs one class's tree finished, not six trees sampled.
  while (pool > 0) {
    for (;;) {
      let pick = -1;
      for (let i = 0; i < jobs.length; i++) {
        if (!pickable(i)) continue;
        if (pick === -1 || jobs[i].state.len > jobs[pick].state.len) pick = i;
      }
      if (pick === -1 || pool <= 0) return pool;
      const job = jobs[pick], st = job.state;
      const target = st.len - 1;
      let vi = -1;
      for (const o of st.rank) if (!st.proven.has(o.vi) && !st.cut.has(o.vi)) { vi = o.vi; break; }
      if (vi === -1) continue;
      const given = Math.min(cap, pool);
      const budget = { left: given };
      const v = st.variants[vi];
      const r = tryTotal(v.c, target, budget, v.p1 || 0);
      const spent = given - Math.max(0, budget.left);
      pool -= spent;
      if (DEBUG_DEEP) console.error(`[focus] ${job.id} target=${target} vi=${vi} spent=${spent} result=${typeof r === 'object' ? 'found' : r}`);
      if (typeof r === 'object') {
        const cand = merged(mapSolution(v, r.moves));
        if (isSolved(applyMoves(job.cube, cand)) && cand.length < st.len) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear();
          st.rank = null;
          if (st.len <= st.lb) st.done = true;
          continue;
        }
        st.proven.add(vi); // completed search, no improvement
        continue;
      }
      if (r === 'proof') {
        st.proven.add(vi);
        if (st.proven.size >= st.variants.length) st.done = true;
      } else {
        st.cut.add(vi); // cap spent at this class: move to the next one
      }
    }
  }
  return pool;
}

// v8: appended lane lottery. The six class representatives are sufficient
// for a COMPLETE proof of a target, but a bounded search is not a proof:
// sibling rotations traverse the same solution splits in a different move
// order, and a shave can sit a few hundred thousand nodes into one lane
// while its representative needs tens of millions. A small round-robin
// over all 48 lanes with a compact cap catches those early lanes without
// displacing any earlier phase. Only verified strict shaves are accepted.
function laneSweep(jobs, budgetNodes, cap) {
  let pool = budgetNodes;
  let maxLen = 0;
  for (const job of jobs) if (job.state && job.state.best !== null) maxLen = Math.max(maxLen, job.state.len);
  const classLanes = CLASS_ORDER.map(() => []);
  for (let vi = 0; vi < 48; vi++) classLanes[CLASS_ID_OF[vi]].push(vi);
  while (pool > 0) {
    let any = false;
    for (let vi = 0; vi < 48 && pool > 0; vi++) {
      for (let i = 0; i < jobs.length && pool > 0; i++) {
        const st = jobs[i].state;
        if (!st || st.done || st.best === null || st.len < maxLen || !st.allViews) continue;
        const target = st.len - 1;
        if (st.laneTarget !== target) { st.laneUsed = new Set(); st.laneTarget = target; }
        if (st.laneUsed.has(vi)) continue;
        any = true;
        const v = st.allViews[vi];
        const given = Math.min(cap, pool);
        const budget = { left: given };
        const r = tryTotal(v.c, target, budget, v.p1 || 0);
        const spent = given - Math.max(0, budget.left);
        pool -= spent;
        if (DEBUG_DEEP) console.error(`[lane] ${jobs[i].id} target=${target} vi=${vi} class=${CLASS_KEY_OF[vi]} spent=${spent} result=${typeof r === 'object' ? 'found' : r}`);
        if (typeof r === 'object') {
          const cand = merged(mapSolution(v, r.moves));
          if (isSolved(applyMoves(jobs[i].cube, cand)) && cand.length < st.len) {
            st.best = cand;
            st.len = cand.length;
            st.laneUsed = new Set();
            st.laneTarget = null;
            st.lastLane = vi;
            st.proven.clear();
            if (st.len <= st.lb) st.done = true;
          } else {
            st.laneUsed.add(vi);
          }
          continue;
        }
        if (r === 'proof') {
          for (const lvi of classLanes[CLASS_ID_OF[vi]]) st.laneUsed.add(lvi);
        } else {
          st.laneUsed.add(vi);
        }
      }
    }
    if (!any) break;
  }
  return pool;
}

// The deep lane searches for a two-move improvement (incumbent - 2), not
// merely another one-move shave.  A fixed, very deep search can find such a
// solution, but it may also spend almost the whole shared pool proving that
// no improvement exists.  Instead, give each promising short prefix its own
// bounded search.  The prefix is part of the answer, so the remaining search
// is limited to target - 1 moves.
//
// The six axis/inverse views and the eight prefixes form 48 independent but
// related trees.  Their exact phase-1 lower bounds rank the trees without
// assuming anything about a particular cube: a lower phase-1 bound leaves
// more of the total length for the finish and tends to expose the split
// earlier. Both each lane and the entire set have hard node ceilings;
// exhausting a lane never increases the shared pool.
function deepLane(jobs, budgetNodes, laneCap) {
  let pool = budgetNodes;
  const ordered = jobs
    .map((job, index) => ({ job, index }))
    .filter(({ job }) => job.state && job.state.best !== null)
    .sort((a, b) => b.job.state.len - a.job.state.len || a.index - b.index);
  // A compact mix of turns and half turns on the four side faces.  Together
  // with the six views this covers the useful short prefixes while avoiding
  // searches that differ only by an immediately cancelled move.
  const prefixes = [3, 5, 6, 8, 12, 14, 15, 17];
  for (const { job } of ordered) {
    if (pool <= 0) break;
    const st = job.state;
    const target = st.len - 2;
    if (target < DEEPLANE_MIN_TARGET) break;

    const lanes = [];
    for (let vi = 0; vi < st.variants.length; vi++) {
      for (const m of prefixes) {
        const c = mul(MOVES[m], st.variants[vi].c);
        lanes.push({ vi, m, c, h: phase1Bound(c) });
      }
    }
    lanes.sort((a, b) => a.h - b.h || b.vi - a.vi || a.m - b.m);

    let foundLane = false;
    for (const lane of lanes) {
      if (pool <= 0) break;
      const v = st.variants[lane.vi];
      const given = Math.min(laneCap, pool);
      const budget = { left: given };
      const r = tryTotal(lane.c, target - 1, budget, lane.h);
      const spent = given - Math.max(0, budget.left);
      pool -= spent;
      if (typeof r === 'object') {
        const cand = merged(mapSolution(v, r.moves.concat(lane.m)));
        // The prefix counts as one move, so only a result of at most target
        // is the promised two-move improvement.
        if (cand.length <= target && cand.length < st.len &&
            isSolved(applyMoves(job.cube, cand))) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear();
          if (st.len <= st.lb) st.done = true;
          foundLane = true;
          if (DEBUG_DEEP) console.error(`[deep-lane] ${job.id} target=${target} vi=${lane.vi} prefix=${lane.m} h=${lane.h} spent=${spent} pool=${pool} result=found`);
          break;
        }
      }
      if (DEBUG_DEEP) console.error(`[deep-lane] ${job.id} target=${target} vi=${lane.vi} prefix=${lane.m} h=${lane.h} spent=${spent} pool=${pool} result=${typeof r === 'object' ? 'found' : r}`);
    }

    // If the prefix lottery completed without consuming the whole pool, use
    // the remainder for the original single-view deep search.  This is a
    // robustness fallback for prefixes outside the compact set; the shared
    // pool still bounds the entire lane.
    if (!foundLane && pool > 0 && st.len - 2 >= DEEPLANE_MIN_TARGET) {
      const v = st.variants[3];
      const given = Math.min(laneCap, pool);
      const budget = { left: given };
      const r = tryTotal(v.c, st.len - 2, budget, v.p1 || 0);
      const spent = given - Math.max(0, budget.left);
      pool -= spent;
      if (typeof r === 'object') {
        const cand = merged(mapSolution(v, r.moves));
        if (cand.length <= st.len - 2 && cand.length < st.len &&
            isSolved(applyMoves(job.cube, cand))) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear();
          if (st.len <= st.lb) st.done = true;
        }
      }
      if (DEBUG_DEEP) console.error(`[deep-lane] ${job.id} fallback target=${st.len - 2} vi=3 spent=${spent} pool=${pool} result=${typeof r === 'object' ? 'found' : r}`);
    }
  }
  return pool;
}

// Round 2: lowering the original deep-lane guard to 16 burned its whole
// 24M pool without a find. Two pre-turns expose different subgroup splits:
// for c = N*M*cube a solution S maps back to S*N*M; for c = M*cube*N it
// maps back to N*S*M. Both cost two moves before boundary simplification.
// The cheaper target-16 tier uses the former; the latter also catches
// inexpensive one-move shaves. Neither spends the target-17 lane's pool.
//
// Serve one lane per cube per round, worst incumbent first, index breaking
// ties. In particular, a failed target-16 hunt must not consume every node
// before another cube gets a turn. No per-cube fallback exhausts the pool.
function preTurnLottery(jobs, budgetNodes, laneCap, improvement, split) {
  if (!budgetNodes) return 0;
  let pool = budgetNodes;
  const withTurn = (base, n) => split ? mul(base, MOVES[n]) : mul(MOVES[n], base);
  const ordered = jobs
    .map((job, index) => ({ job, index }))
    .filter(({ job }) => job.state && job.state.best !== null && !job.state.done && job.state.len >= 18)
    .sort((a, b) => b.job.state.len - a.job.state.len || a.index - b.index);
  // Quarter turns keep the two-left-turn sweep compact. The two-ended
  // sweep also samples half turns.
  const prefixes = split ? [3, 4, 5, 6, 7, 8, 12, 13, 14, 15, 16, 17] :
    [3, 5, 6, 8, 12, 14, 15, 17];
  const work = ordered.map(({ job }) => {
    const st = job.state, target = st.len - improvement;
    const lanes = [];
    if (target >= 16) for (let vi = 0; vi < st.variants.length; vi++) {
      for (const m of prefixes) {
        const base = mul(MOVES[m], st.variants[vi].c);
        for (const n of prefixes) {
          // On one side, same-face turns collapse and opposite faces
          // commute. Don't spend two full lane caps on an identical root.
          if (!split && (moveFace(m) === moveFace(n) ||
              (moveFace(m) % 3 === moveFace(n) % 3 && m > n))) continue;
          // Rank the roots, not thousands of live cubie-array copies.
          // Rematerialize only the prefix actually selected for search.
          lanes.push({ vi, m, n, h: phase1Bound(withTurn(base, n)) });
        }
      }
    }
    // Stable generation order breaks the final tie (the second pre-turn).
    lanes.sort((a, b) => a.h - b.h || b.vi - a.vi || a.m - b.m || a.n - b.n);
    return { job, target, lanes, found: false };
  });
  for (let k = 0; pool > 0; k++) {
    let any = false;
    for (const w of work) {
      if (pool <= 0) break;
      if (w.found || k >= w.lanes.length) continue;
      any = true;
      const { job, target } = w, st = job.state;
      const lane = w.lanes[k], v = st.variants[lane.vi];
      const given = Math.min(pool, laneCap), budget = { left: given };
      const root = withTurn(mul(MOVES[lane.m], v.c), lane.n);
      const r = tryTotal(root, target - 2, budget, lane.h);
      const spent = given - Math.max(0, budget.left);
      pool -= spent;
      if (typeof r === 'object') {
        const moves = split ? [lane.n].concat(r.moves, lane.m) : r.moves.concat(lane.n, lane.m);
        const cand = merged(mapSolution(v, moves));
        if (cand.length <= target && cand.length < st.len && isSolved(applyMoves(job.cube, cand))) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear();
          if (st.len <= st.lb) st.done = true;
          w.found = true;
        }
      }
      // A proof here applies only to this transformed cube and target;
      // never retire an original view on the strength of a pre-turn lane.
      if (DEBUG_DEEP) console.error(`[pre-turn] ${job.id} target=${target} split=${split} vi=${lane.vi} prefix=${lane.m},${lane.n} h=${lane.h} spent=${spent} pool=${pool} result=${w.found ? 'found' : r}`);
    }
    if (!any) break;
  }
  return pool;
}

// Round 3: partial searches of the six class representatives do not exhaust
// their sibling rotations' move orders. Append a bounded sweep of all 48
// rotation/inverse views at incumbent - 1, including 17-move incumbents that
// the pre-turn lotteries leave alone. Favor productive or fresh views,
// using the strongest phase-1 bound first within each tier.
// One shared pool bounds the no-find case; each cube receives one view per
// round, worst incumbent first with input index breaking ties. A find serves
// that cube for this sweep, so it cannot monopolize the remaining pool.
function viewSweep(jobs, budgetNodes, cap) {
  let pool = budgetNodes;
  const work = jobs
    .map((job, index) => ({ job, index }))
    .filter(({ job }) => job.state && !job.state.done && job.state.best !== null &&
      job.state.len >= 17 && job.state.allViews)
    .sort((a, b) => b.job.state.len - a.job.state.len || a.index - b.index)
    .map(({ job }) => ({
      job, target: job.state.len - 1, found: false,
      lanes: job.state.allViews.map((v, vi) => ({ v, vi }))
        // Revisit a productive lane at the tighter target, then prefer
        // fresh sibling move orders to the six already-searched roots.
        .sort((a, b) => Number(b.vi === job.state.lastLane) - Number(a.vi === job.state.lastLane) ||
          Number(a.vi < job.state.variants.length) - Number(b.vi < job.state.variants.length) ||
          b.v.p1 - a.v.p1 || a.vi - b.vi),
    }));
  for (let k = 0; k < 48 && pool > 0; k++) {
    for (const w of work) {
      if (pool <= 0) break;
      if (w.found) continue;
      const { job, target } = w, st = job.state, { v, vi } = w.lanes[k];
      const given = Math.min(cap, pool), budget = { left: given };
      const r = tryTotal(v.c, target, budget, v.p1 || 0);
      const spent = given - Math.max(0, budget.left);
      pool -= spent;
      if (typeof r === 'object') {
        const cand = merged(mapSolution(v, r.moves));
        if (cand.length <= target && cand.length < st.len && isSolved(applyMoves(job.cube, cand))) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear();
          if (st.len <= st.lb) st.done = true;
          w.found = true;
        }
      }
      // Do not mix allViews indices with the six representative indices in
      // st.proven. In particular, hitting a cap says nothing about a class.
      if (DEBUG_DEEP) console.error(`[view-sweep] ${job.id} target=${target} vi=${vi} spent=${spent} pool=${pool} result=${w.found ? 'found' : r}`);
    }
  }
  return pool;
}

// Give survivors of the plain sweep a different split: F*c and F'*c
// have the same phase-1 tree. At a leaf, pair 2 tests both subgroup
// finishes. Start with the census's cheapest rotation, then its inverse
// view; serve one lane per cube before spending a second cap on a miss.
function pairedSweep(jobs, pool, cap) {
  if (!wasmEngine || !pool) return;
  const work = jobs.filter(({ state: st }) => st?.allViews && !st.done && st.best && st.len >= 18)
    .sort((a, b) => b.state.len - a.state.len);
  const m = 6, pair = 2;
  for (const vi of [28, 29]) {
    for (const job of work) {
      if (!pool) return;
      const st = job.state;
      if (st.done || st.len < 18) continue;
      const target = st.len - 1, v = st.allViews[vi];
      const root = mul(MOVES[m], v.c), h = phase1Bound(root);
      const given = Math.min(pool, cap), budget = { left: given };
      const r = tryTotal(root, target - 1, budget, h, pair);
      const spent = given - Math.max(0, budget.left);
      pool -= spent;
      if (typeof r === 'object') {
        // If (P*c)*S = 1, S*P solves c. Pay for the actual sibling
        // before mapping back (especially important for inverse views).
        const cand = merged(mapSolution(v, r.moves.concat(r.alt ? m + 2 : m)));
        if (cand.length <= target && isSolved(applyMoves(job.cube, cand))) {
          st.best = cand;
          st.len = cand.length;
          st.proven.clear();
          if (st.len <= st.lb) st.done = true;
        }
      }
      if (DEBUG_DEEP) console.error(`[paired] ${job.id} target=${target} vi=${vi} prefix=${m} pair=${pair} h=${h} spent=${spent} result=${typeof r === 'object' ? (st.len <= target ? 'found' : 'rejected') : r} alt=${r.alt || false}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Main: read every instance, solve, write every answer.
// ---------------------------------------------------------------------------

const DEEPLANE_MIN_TARGET = envBudget('RUBIK_B_DEEPLANE_MIN_TARGET', 17);
const FIRST_BUDGET = envBudget('RUBIK_B_FIRST', 180_000); // per lane, at most 5 lanes' spend per cube incl. fallback
const ATTEMPT_MIN = envBudget('RUBIK_B_ATTEMPT', 95_000);
const BREADTH_POOL = envBudget('RUBIK_B_BREADTH', 26_000_000);
const DEEP_POOL = envBudget('RUBIK_B_DEEP', 7_500_000);

// Breadth improvement (v2's scheme): always attack the currently longest
// solution, one attempt of at most max(ATTEMPT_MIN, pool/64) nodes, views
// rotating inside the attempt. Returns the unspent remainder of the budget.
// v3 adds one guard: the rounds stop after DRY_LIMIT consecutive nodes
// without a single shave anywhere. Measured on the practice set, v2's
// rounds did all their work in the first ~46M nodes and then rotated
// through ~84M more without one find — those nodes are worth more in the
// deep phase, so the breadth phase hands them over instead of burning
// them. The limit sits far above any dry spell that preceded a find.
const DRY_LIMIT = envBudget('RUBIK_B_DRY', 4_200_000);

function breadthImprove(jobs, budgetNodes) {
  let pool = budgetNodes;
  let dry = 0;
  const hard = new Set();
  while (pool > 0) {
    let pick = -1;
    for (let i = 0; i < jobs.length; i++) {
      const st = jobs[i].state;
      if (!st || st.done || st.best === null || hard.has(i)) continue;
      if (pick === -1 || st.len > jobs[pick].state.len) pick = i;
    }
    if (pick === -1) {
      // Every live cube is marked hard: give them all another round.
      let anyLive = false;
      for (const job of jobs) if (job.state && !job.state.done && job.state.best !== null) anyLive = true;
      if (!anyLive) break;
      hard.clear();
      continue;
    }
    const cap = Math.min(pool, Math.max(ATTEMPT_MIN, pool >> 6));
    const { spent, outcome } = improveCube(jobs[pick].cube, jobs[pick].state, cap);
    pool -= spent;
    if (outcome === 'found') dry = 0;
    else {
      dry += spent;
      if (dry > DRY_LIMIT) break;
    }
    if (outcome === 'budget') hard.add(pick); // ate its cap with no verdict
  }
  return pool;
}

// Court configurations are env-overridable so the pre-registered
// budget variants (rubik-work12/config-log.md) run without editing
// the file; the defaults are the shipped configuration.
// A left move changes which coset phase 1 is trying to reach. If
// (P * cube) * A * B = 1, then A * B * P solves cube. This lets a
// short subgroup run *inside* the solution serve as phase 2, rather
// than requiring a long subgroup run at either end.
function preMoveSweep(jobs, pool, cap) {
  const work = [];
  for (const job of jobs) {
    const st = job.state;
    if (!st?.best || st.done) continue;
    for (const v of st.variants) {
      for (const m of [3, 5, 6, 8, 12, 14, 15, 17]) {
        const c = mul(MOVES[m], v.c);
        work.push({job, v, m, c, h: phase1Bound(c)});
      }
    }
  }
  work.sort((a,b) => b.job.state.len - a.job.state.len || a.h - b.h);
  for (const {job, v, m, c, h} of work) {
    if (pool <= 0) break;
    const st = job.state;
    const given = Math.min(pool, cap), budget = {left: given};
    const r = tryTotal(c, st.len - 2, budget, h);
    pool -= given - Math.max(0, budget.left);
    if (typeof r !== 'object') continue;
    const cand = merged(mapSolution(v, r.moves.concat(m)));
    if (cand.length < st.len && isSolved(applyMoves(job.cube, cand))) {
      st.best = cand;
      st.len = cand.length;
    }
  }
}

function envBudget(name, dflt) {
  const v = Math.floor(Number(process.env[name]));
  return Number.isSafeInteger(v) && v > 0 ? v : dflt;
}

function main() {
  try { searchMemory = new WebAssembly.Memory({ initial: Y.PAGES, maximum: Y.PAGES }); }
  catch { /* JS-only fallback builds ordinary typed arrays */ }
  buildTables();
  buildFinishMap();
  if (process.env.RUBIK_VERIFY === '1') {
    // Kitty's proof contract, re-run in the machinery's new home
    // before anything searches: the finish map against independent
    // exact distances. A failed gate exits before any search runs.
    if (!verifyFinishMap()) { console.error('FINISH-MAP GATE FAILED'); process.exit(1); }
  }
  initWasm();
  if (wasmEngine !== null) {
    // Spot-check the WASM copy of the finish map against the JS map
    // before the JS copy is dropped: 2,000 sampled subgroup states.
    const rnd = mulberry32(20261201);
    let checked = 0, agree = true;
    for (let i = 0; i < 2000 && agree; i++) {
      let c = IDENTITY, prevFace = -1;
      const len = (rnd() * 17) | 0;
      for (let j = 0; j < len; j++) {
        const opts = ALLOWED2_M[prevFace + 1];
        const m = opts[(rnd() * opts.length) | 0];
        c = mul(c, MOVES[m]);
        prevFace = moveFace(m);
      }
      const cp = permCoord(c.cp, 8), ep = permCoord(c.ep, 8);
      const sp = permCoord([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 4);
      const key = (cp * 40320 + ep) * 24 + sp;
      if (wasmEngine.finget(cp, ep, sp) !== finGet(key)) agree = false;
      else checked++;
    }
    if (!agree) {
      console.error('WASM FINGET MISMATCH — falling back to the JS engine');
      wasmEngine = null;
    } else {
      console.error(`wasm finget spot-check: ${checked} states agree`);
    }
  }
  finKeyLo = null; finLen = null; // search uses the module's views
  // First solutions come first; unusually expensive initial solves are
  // paid for by reducing discretionary work, not by extending the wall.
  const setCap = envBudget('RUBIK_B_TOTAL', wasmEngine ? 150_000_000 : 12_000_000);
  const grant = nodes => Math.min(nodes, Math.max(0, setCap - CHARGED_NODES));
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  const jobs = [];
  for (const id of ids) {
    let cube = null;
    try {
      cube = parseFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    } catch { cube = null; }
    jobs.push({ id, cube, state: null });
  }
  // First solutions for everyone before any shaving: a set that answers all
  // ten beats a set with nine brilliant answers and one blank.
  const firstCap = Math.min(FIRST_BUDGET, Math.floor(setCap / (5 * Math.max(1, jobs.length))));
  for (const job of jobs) {
    if (job.cube === null) { job.state = { best: [], len: 0, lb: 0, done: true }; continue; }
    const st = solveCube(job.cube, firstCap);
    job.state = st === null ? { best: null, len: Infinity, lb: 0, done: true } : st;
  }
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] first=${PHASE_NODES.first || 0}`);
  NODE_PHASE = 'existing';
  // Improvement in three acts: breadth rounds (v2's rotating small caps),
  // then deep sweeps for the cubes still holding the longest incumbents —
  // a small-cap sweep and a large-cap sweep at 19+, then the same pair at
  // 18+ — then any leftover returns to breadth rounds. One shared node
  // economy: each phase hands its unspent nodes to the next.
  const stage = (name) => { if (DEBUG_DEEP) console.error(`[stage] ${name} ${jobs.map((j) => j.state ? j.state.len : 'x').join(',')}`); };
  stage('first');
  let phaseBefore = CHARGED_NODES;
  let pool = breadthImprove(jobs, grant(BREADTH_POOL));
  if (DEBUG_DEEP) console.error(`[phase-nodes] breadth=${CHARGED_NODES - phaseBefore}`);
  stage('breadth');
  phaseBefore = CHARGED_NODES;
  pool = deepSweep(jobs, grant(DEEP_POOL + pool), 19, DEEP_CAP1);
  if (DEBUG_DEEP) console.error(`[phase-nodes] deep19a=${CHARGED_NODES - phaseBefore}`);
  stage('deep19a');
  phaseBefore = CHARGED_NODES;
  pool = deepSweep(jobs, pool, 19, DEEP_CAP2);
  if (DEBUG_DEEP) console.error(`[phase-nodes] deep19b=${CHARGED_NODES - phaseBefore}`);
  stage('deep19b');
  phaseBefore = CHARGED_NODES;
  pool = deepSweep(jobs, pool, 18, DEEP_CAP1);
  if (DEBUG_DEEP) console.error(`[phase-nodes] deep18a=${CHARGED_NODES - phaseBefore}`);
  stage('deep18a');
  phaseBefore = CHARGED_NODES;
  pool = deepSweep(jobs, pool, 18, DEEP_CAP2);
  if (DEBUG_DEEP) console.error(`[phase-nodes] deep18b=${CHARGED_NODES - phaseBefore}`);
  stage('deep18b');
  phaseBefore = CHARGED_NODES;
  breadthImprove(jobs, pool);
  if (DEBUG_DEEP) console.error(`[phase-nodes] breadth2=${CHARGED_NODES - phaseBefore}`);
  stage('breadth2');
  // Small extra breadth round before spending the focused reserve.
  phaseBefore = CHARGED_NODES;
  polishRounds(jobs, grant(envBudget('RUBIK_B_POLISH', 400_000)), envBudget('RUBIK_B_POLISH_CAP', 125_000));
  if (DEBUG_DEEP) console.error(`[phase-nodes] polish=${CHARGED_NODES - phaseBefore}`);
  stage('polish');
  phaseBefore = CHARGED_NODES;
  classFocus(jobs, grant(envBudget('RUBIK_B_FOCUS', 50_000_000)), envBudget('RUBIK_B_FOCUS_CAP', 3_000_000));
  if (DEBUG_DEEP) console.error(`[phase-nodes] focus=${CHARGED_NODES - phaseBefore}`);
  stage('focus');
  phaseBefore = CHARGED_NODES;
  laneSweep(jobs, grant(envBudget('RUBIK_B_LANES', 2_000_000)), envBudget('RUBIK_B_LANE_CAP', 195_000));
  if (DEBUG_DEEP) console.error(`[phase-nodes] lanes=${CHARGED_NODES - phaseBefore}`);
  stage('lanes');
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] existing=${PHASE_NODES.existing || 0}`);
  NODE_PHASE = 'deeplane';
  deepLane(jobs, grant(envBudget('RUBIK_B_DEEPLANE', 2_600_000)), envBudget('RUBIK_B_DEEPLANE_CAP', 185_000));
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] deeplane=${PHASE_NODES.deeplane || 0}`);
  // One pre-turn pool shared across all three lotteries. A later tier
  // receives any unspent nodes; none receives a per-cube allowance.
  let preTurnPool = grant(envBudget('RUBIK_B_PRETURN', 5_500_000));
  NODE_PHASE = 'target16';
  const target16Given = Math.min(preTurnPool, envBudget('RUBIK_B_TARGET16', 2_100_000));
  preTurnPool -= target16Given - preTurnLottery(jobs, target16Given, 16_000, 2, false);
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] target16=${PHASE_NODES.target16 || 0}`);
  NODE_PHASE = 'twoended';
  const splitGiven = Math.min(preTurnPool, envBudget('RUBIK_B_TWOENDED', 600_000));
  preTurnPool -= splitGiven - preTurnLottery(jobs, splitGiven, 18_000, 1, true);
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] twoended=${PHASE_NODES.twoended || 0}`);
  NODE_PHASE = 'preturn';
  preTurnLottery(jobs, preTurnPool, 8_000, 1, false);
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] preturn=${PHASE_NODES.preturn || 0}`);
  NODE_PHASE = 'views';
  viewSweep(jobs, grant(envBudget('RUBIK_B_VIEWS', 6_000_000)), envBudget('RUBIK_B_VIEW_CAP', 550_000));
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] views=${PHASE_NODES.views || 0}`);
  stage('views');
  // Reallocate dry tails: 0.5M from pre-turns and 1M from plain views.
  NODE_PHASE = 'paired';
  pairedSweep(jobs, grant(envBudget('RUBIK_B_PAIRED', 3_000_000)), envBudget('RUBIK_B_PAIRED_CAP', 750_000));
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] paired=${PHASE_NODES.paired || 0}`);
  stage('paired');
  if (DEBUG_DEEP) for (const job of jobs) console.error(`[deep-total] ${job.id} len=${job.state ? job.state.len : 'null'} deepSpent=${(job.state && job.state.deepSpent) || 0}`);
  if (process.env.RUBIK_NODE_REPORT === '1') console.error(`[nodes] total=${CHARGED_NODES}`);
  const NAMES = ['', '2', "'"];
  for (const job of jobs) {
    mkdirSync(join(O, job.id), { recursive: true });
    const moves = job.state && job.state.best ? job.state.best : [];
    const text = moves.map((m) => FACES[moveFace(m)] + NAMES[m % 3]).join(' ');
    writeFileSync(join(O, job.id, 'solution.txt'), text === '' ? '\n' : text + '\n');
  }
}

main();
