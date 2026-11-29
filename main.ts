// main.ts — a Rubik's Cube solver for make.fun's "Build the best Rubik's
// Cube solver" bounty. A Kociemba two-phase search, implemented from scratch
// in this file: cubie model, coordinates, pruning tables built at start-up
// by breadth-first search, and a node-budgeted depth-first search. No wall
// clock, no randomness, no network: the same input always yields the same
// bytes.
//
// Input: /input/<id>/cube.txt (54-letter facelet string, Kociemba order).
// Output: /output/<id>/solution.txt, moves separated by spaces, half-turn
// metric. One wall budget of 60 s covers the whole set of 10 cubes, so the
// search is budgeted by nodes, never by time.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800];

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR,
// DF, DL, DB, FR, FL, BL, BR. These are the cube's own numbering.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations and orientation deltas. A move is
// a quarter turn of the face as seen looking at it. Applying move m to a cube:
//   newCp[to] = cp[m.cp[to]];  newCo[to] = (co[m.cp[to]] + m.co[to]) % 3
//   newEp[to] = ep[m.ep[to]];  newEo[to] = (eo[m.ep[to]] + m.eo[to]) % 2
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet layout (Kociemba order: faces U, R, F, D, L, B, nine facelets each,
// read row by row as the face is seen from outside, U up for R, F, L and B).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The cube a facelet string names, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---- Coordinates ----
// twist: corner orientations as a base-3 number over the first 7 corners.
// flip: edge orientations as bits over the first 11 edges.
// slice: which 4 of the 12 edge positions hold the middle-slice edges
// (FR, FL, BL, BR), as a combination index; the solved combination is 494.
// cp: corner permutation as a factorial (Lehmer) index, 0..40319.
// ep8: permutation of the 8 U/D edges among the U/D positions, 0..40319.
// sp: permutation of the 4 slice edges among the slice positions, 0..23.
const SLICE_GOAL = 494;

function binom(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function coToTwist(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function twistToCo(t, co) {
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
}
function eoToFlip(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + eo[i];
  return v;
}
function flipToEo(v, eo) {
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; s += eo[i]; v = (v / 2) | 0; }
  eo[11] = s % 2;
}
function epToSlice(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}
function sliceToPos(s) {
  let d = 11; while (binom(d, 4) > s) d--;
  let rem = s - binom(d, 4);
  let c = d - 1; while (binom(c, 3) > rem) c--;
  rem -= binom(c, 3);
  let b = c - 1; while (binom(b, 2) > rem) b--;
  rem -= binom(b, 2);
  return [rem, b, c, d];
}
function permIndex(a, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function indexToPerm(idx, n, out) {
  const elems = [];
  for (let i = 0; i < n; i++) elems.push(i);
  let x = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (x / f) | 0;
    out[i] = elems.splice(q, 1)[0];
    x -= q * f;
  }
  return out;
}

// ---- The 18 moves ----
// Move number m: face (m/3)|0, power m%3 (0 quarter, 1 half, 2 counter).
// Composing two corner/edge moves: apply a, then b.
function composeMove(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    cp[to] = a.cp[b.cp[to]];
    co[to] = (a.co[b.cp[to]] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    ep[to] = a.ep[b.ep[to]];
    eo[to] = (a.eo[b.ep[to]] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}
const MOVES = [];
for (let f = 0; f < 6; f++) {
  let m = BASIC[f];
  for (let p = 0; p < 3; p++) {
    MOVES.push(m);
    m = composeMove(m, BASIC[f]);
  }
}
// Inverse move numbers: quarter <-> counter-quarter, half is its own.
const INV = [];
for (let m = 0; m < 18; m++) INV.push(((m / 3) | 0) * 3 + [2, 1, 0][m % 3]);
// The 10 moves of the phase-2 subgroup G1: U, D quarter/half/counter and the
// half turns of R, L, F, B.
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const ALL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- Move tables and pruning tables (built once at start-up) ----
// A move table maps a coordinate value to its value after a move. Pruning
// tables hold, for each coordinate value, the fewest moves that reach the
// solved value (breadth-first search from solved over the table).

const _co = new Array(8), _eo = new Array(12), _cp = new Array(8), _ep = new Array(12);
const _pos = new Array(4);

// twist/flip/slice move tables over all 18 moves.
const TW_MOVE = new Uint16Array(2187 * 18);
const FL_MOVE = new Uint16Array(2048 * 18);
const SL_MOVE = new Uint16Array(495 * 18);
for (let t = 0; t < 2187; t++) {
  twistToCo(t, _co);
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    let nt = 0;
    for (let to = 0; to < 7; to++) nt = nt * 3 + ((_co[mv.cp[to]] + mv.co[to]) % 3);
    TW_MOVE[t * 18 + m] = nt;
  }
}
for (let v = 0; v < 2048; v++) {
  flipToEo(v, _eo);
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    let nf = 0;
    for (let to = 0; to < 11; to++) nf = nf * 2 + ((_eo[mv.ep[to]] + mv.eo[to]) % 2);
    FL_MOVE[v * 18 + m] = nf;
  }
}
for (let s = 0; s < 495; s++) {
  const pos = sliceToPos(s);
  // Canonical edge array: slice edges at pos, the other edges in order.
  const ep = new Array(12);
  let k = 0;
  const sliceSet = new Set(pos);
  for (let p = 0; p < 12; p++) ep[p] = sliceSet.has(p) ? 8 + pos.indexOf(p) : k++;
  for (let m = 0; m < 18; m++) {
    const mv = MOVES[m];
    for (let to = 0; to < 12; to++) _ep[to] = ep[mv.ep[to]];
    SL_MOVE[s * 18 + m] = epToSlice(_ep);
  }
}

// Phase-2 move tables over the 10 G1 moves (columns follow G1_MOVES order).
const CP_MOVE = new Uint16Array(40320 * 10);
const EP_MOVE = new Uint16Array(40320 * 10);
const SP_MOVE = new Uint8Array(24 * 10);
for (let v = 0; v < 40320; v++) {
  indexToPerm(v, 8, _cp);
  for (let g = 0; g < 10; g++) {
    const mv = MOVES[G1_MOVES[g]];
    for (let to = 0; to < 8; to++) _ep[to] = _cp[mv.cp[to]];
    CP_MOVE[v * 10 + g] = permIndex(_ep, 8);
  }
}
for (let v = 0; v < 40320; v++) {
  indexToPerm(v, 8, _cp);
  for (let p = 0; p < 8; p++) _ep[p] = _cp[p];
  for (let p = 8; p < 12; p++) _ep[p] = p;
  for (let g = 0; g < 10; g++) {
    const mv = MOVES[G1_MOVES[g]];
    const ne = new Array(12);
    for (let to = 0; to < 12; to++) ne[to] = _ep[mv.ep[to]];
    EP_MOVE[v * 10 + g] = permIndex(ne, 8);
  }
}
for (let v = 0; v < 24; v++) {
  indexToPerm(v, 4, _cp);
  for (let p = 0; p < 8; p++) _ep[p] = p;
  for (let p = 0; p < 4; p++) _ep[8 + p] = _cp[p] + 8;
  for (let g = 0; g < 10; g++) {
    const mv = MOVES[G1_MOVES[g]];
    const ne = new Array(12);
    for (let to = 0; to < 12; to++) ne[to] = _ep[mv.ep[to]];
    const sp = [ne[8] - 8, ne[9] - 8, ne[10] - 8, ne[11] - 8];
    SP_MOVE[v * 10 + g] = permIndex(sp, 4);
  }
}

// Breadth-first distances from the solved value over a move table.
function buildPrune(table, n, stride, goal) {
  const dist = new Int8Array(n).fill(-1);
  dist[goal] = 0;
  const queue = new Int32Array(n);
  queue[0] = goal;
  let head = 0, tail = 1;
  while (head < tail) {
    const v = queue[head++];
    const d = dist[v] + 1;
    const base = v * stride;
    for (let j = 0; j < stride; j++) {
      const w = table[base + j];
      if (dist[w] < 0) { dist[w] = d; queue[tail++] = w; }
    }
  }
  return dist;
}
const TW_P = buildPrune(TW_MOVE, 2187, 18, 0);
const FL_P = buildPrune(FL_MOVE, 2048, 18, 0);
const SL_P = buildPrune(SL_MOVE, 495, 18, SLICE_GOAL);
const CP_P = buildPrune(CP_MOVE, 40320, 10, 0);
const EP_P = buildPrune(EP_MOVE, 40320, 10, 0);
const SP_P = buildPrune(SP_MOVE, 24, 10, 0);

// Combined phase-2 tables: corner-permutation x slice-permutation and
// edge-permutation x slice-permutation. Solving two coordinates together
// costs at least as much as solving either alone, so these distances are
// tighter lower bounds than max(CP, EP, SP) and reject bad G1 states far
// earlier. Each has 40320 x 24 = 967680 entries; built by BFS at start-up
// from the single-coordinate move tables, so no large table is stored in
// the repo.
function buildCombinedPrune(moveA, moveB, nA, nB) {
  const n = nA * nB;
  const dist = new Int8Array(n).fill(-1);
  dist[0] = 0;
  const queue = new Int32Array(n);
  queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const v = queue[head++];
    const a = (v / nB) | 0, b = v % nB;
    const d = dist[v] + 1;
    const baseA = a * 10, baseB = b * 10;
    for (let g = 0; g < 10; g++) {
      const w = moveA[baseA + g] * nB + moveB[baseB + g];
      if (dist[w] < 0) { dist[w] = d; queue[tail++] = w; }
    }
  }
  return dist;
}
const CP_SP_P = buildCombinedPrune(CP_MOVE, SP_MOVE, 40320, 24);
const EP_SP_P = buildCombinedPrune(EP_MOVE, SP_MOVE, 40320, 24);

// Combined phase-1 tables: twist x slice and flip x slice. The single
// coordinates have tiny diameters (twist 6, flip 7, slice 5), so
// max(TW, FL, SL) underestimates the true phase-1 distance by many moves
// (a cube whose bound is 4 can need 10+ moves to G1) and the phase-1
// search drowns. Solving two coordinates together is a far tighter lower
// bound. Built by BFS at start-up from the single-coordinate move tables.
function buildCombinedPrune18(moveA, moveB, nA, nB, goalA, goalB) {
  const n = nA * nB;
  const dist = new Int8Array(n).fill(-1);
  const goal = goalA * nB + goalB;
  dist[goal] = 0;
  const queue = new Int32Array(n);
  queue[0] = goal;
  let head = 0, tail = 1;
  while (head < tail) {
    const v = queue[head++];
    const a = (v / nB) | 0, b = v % nB;
    const d = dist[v] + 1;
    const baseA = a * 18, baseB = b * 18;
    for (let m = 0; m < 18; m++) {
      const w = moveA[baseA + m] * nB + moveB[baseB + m];
      if (dist[w] < 0) { dist[w] = d; queue[tail++] = w; }
    }
  }
  return dist;
}
const TW_SL_P = buildCombinedPrune18(TW_MOVE, SL_MOVE, 2187, 495, 0, SLICE_GOAL);
const FL_SL_P = buildCombinedPrune18(FL_MOVE, SL_MOVE, 2048, 495, 0, SLICE_GOAL);

// ---- Search ----
// Two-phase (Kociemba) search: each phase gets its own depth limit. Phase 1
// uses all 18 moves and the twist/flip/slice tables to reach the subgroup
// G1 (all corners and edges oriented, slice edges in the middle layer);
// phase 2 uses only the 10 G1 moves and the corner/edge/slice permutation
// tables to finish. A single depth-first search over the whole move
// sequence does not work here: the phase-1 bound only counts the moves to
// G1, so it barely prunes, and the search drowns exploring phase-1 paths
// far deeper than any useful phase-1 length (it could not even undo a
// one-move scramble in a million nodes). Splitting the depth limit per
// phase is what makes the search find a solution in thousands of nodes.
// A move is never repeated on the same face twice in a row. The budget is
// a fixed node count, never the clock, so two runs write the same bytes.

const PER_CUBE_NODES = 10000000;
// Work allowed for one phase-2 attempt from a single G1 state. A bad G1
// state (one whose true phase-2 distance exceeds the remaining depth) would
// otherwise swallow the whole cube budget proving that, while other G1
// states nearby solve quickly; abandoning it early is what keeps the search
// moving. A good state is found in far fewer nodes than this.
const PER_G1_NODES = 1000000;

let cp = new Array(8);
let ep = new Array(12);
let tw = 0, fl = 0, sl = 0;
let path = [];   // phase-1 moves
let path2 = [];  // phase-2 moves
let nodeCount = 0, nodeLimit = 0, aborted = false, dfs2Deadline = 0;
const _tcp = new Array(8), _tep = new Array(12);

function applyMove(m) {
  const mv = MOVES[m];
  for (let to = 0; to < 8; to++) _tcp[to] = cp[mv.cp[to]];
  for (let to = 0; to < 8; to++) cp[to] = _tcp[to];
  for (let to = 0; to < 12; to++) _tep[to] = ep[mv.ep[to]];
  for (let to = 0; to < 12; to++) ep[to] = _tep[to];
  tw = TW_MOVE[tw * 18 + m];
  fl = FL_MOVE[fl * 18 + m];
  sl = SL_MOVE[sl * 18 + m];
}

// Phase 2: solve from a G1 state within maxDepth G1 moves.
function dfs2(depth, maxDepth, prevFace) {
  if (aborted) return false;
  if (nodeCount > dfs2Deadline) return false;
  nodeCount++;
  if (nodeCount > nodeLimit) { aborted = true; return false; }
  const cpi = permIndex(cp, 8);
  const epi = permIndex(ep, 8);
  const spi = permIndex([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8], 4);
  if (cpi === 0 && epi === 0 && spi === 0) return true;
  const bound = Math.max(CP_SP_P[cpi * 24 + spi], EP_SP_P[epi * 24 + spi]);
  if (depth + bound > maxDepth) return false;
  if (depth === maxDepth) return false;
  for (let i = 0; i < 10; i++) {
    const m = G1_MOVES[i];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    applyMove(m);
    path2.push(m);
    if (dfs2(depth + 1, maxDepth, f)) return true;
    path2.pop();
    applyMove(INV[m]);
    if (aborted) return false;
  }
  return false;
}

// Phase 1: reach G1 within maxDepth1 moves; on reaching G1, finish with
// phase 2 inside the remaining total budget. Leaving G1 again is never
// useful, so a G1 state whose phase 2 fails is a dead end for this leg.
function dfs1(depth, maxDepth1, prevFace, totalTarget) {
  if (aborted) return false;
  nodeCount++;
  if (nodeCount > nodeLimit) { aborted = true; return false; }
  const b1 = Math.max(TW_SL_P[tw * 495 + sl], FL_SL_P[fl * 495 + sl]);
  if (b1 === 0) {
    path2 = [];
    dfs2Deadline = nodeCount + PER_G1_NODES;
    return dfs2(0, totalTarget - depth, -1);
  }
  if (depth + b1 > maxDepth1) return false;
  if (depth === maxDepth1) return false;
  for (let i = 0; i < 18; i++) {
    const f = (i / 3) | 0;
    if (f === prevFace) continue;
    applyMove(i);
    path.push(i);
    if (dfs1(depth + 1, maxDepth1, f, totalTarget)) return true;
    path.pop();
    applyMove(INV[i]);
    if (aborted) return false;
  }
  return false;
}

function setState(cube) {
  for (let i = 0; i < 8; i++) cp[i] = cube.cp[i];
  for (let i = 0; i < 12; i++) ep[i] = cube.ep[i];
  tw = coToTwist(cube.co);
  fl = eoToFlip(cube.eo);
  sl = epToSlice(cube.ep);
}

function solveCube(cube) {
  nodeCount = 0;
  nodeLimit = PER_CUBE_NODES;
  aborted = false;
  let best = null;
  const targets = [22, 21, 20, 19, 18, 17];
  for (let i = 0; i < targets.length; i++) {
    const T = targets[i];
    if (nodeCount >= nodeLimit) break;
    setState(cube);
    const rootB1 = Math.max(TW_SL_P[tw * 495 + sl], FL_SL_P[fl * 495 + sl]);
    let found = false;
    const d1max = Math.min(T, 14);
    const d1order = [];
    for (let d = Math.max(rootB1, 9); d <= d1max; d++) d1order.push(d);
    for (let d = Math.max(rootB1, 9) - 1; d >= rootB1; d--) d1order.push(d);
    for (let k = 0; k < d1order.length && !found; k++) {
      const d1 = d1order[k];
      if (nodeCount >= nodeLimit) break;
      setState(cube);
      path = [];
      path2 = [];
      if (dfs1(0, d1, -1, T)) {
        found = true;
        best = path.concat(path2);
      } else if (aborted) {
        break;
      }
    }
    if (!found) break;
  }
  return best;
}

// ---- Run ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  mkdirSync(join(O, id), { recursive: true });
  if (cube === null) {
    writeFileSync(join(O, id, 'solution.txt'), '\n');
    continue;
  }
  const moves = solveCube(cube);
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
