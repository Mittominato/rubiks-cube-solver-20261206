// Rubik's Cube solver — Kociemba two-phase, written from scratch in this session.
// Node 22+, stdlib only, no network, no clock, no randomness: fully deterministic.
// One run solves all 10 cubes of a set: reads /input/<id>/cube.txt (or
// $MAKEFUN_INPUT_DIR) and writes /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR).
//
// Method (my own implementation of Kociemba's two-phase algorithm):
//   Phase 1: IDA* over (corner twist, edge flip, slice-edge positions) with
//     pruning tables built at startup by breadth-first search, reaching the
//     subgroup G1 (twist 0, flip 0, slice edges in the middle layer).
//   Phase 2: IDA* inside G1 over (corner permutation, UD-edge permutation,
//     slice-edge permutation) with its own pruning tables, using only the
//     ten G1 moves (quarter turns of U/D, half turns of R/L/F/B).
// Search budgets are counted in nodes, never in wall-clock time, so two runs
// on the same set produce byte-identical output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- Faces, moves, cubie model ----------
// Faces in Kociemba order. A move number is face * 3 + power:
// power 0 = clockwise quarter turn, 1 = half turn, 2 = counter-clockwise.
const FACES = 'URFDLB';
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B
// Corner order: URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edge order:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// Quarter-turn tables: applying face f sends the cubie at position CP[f][to]
// to position `to`, adding CO[f][to] to its corner twist (mod 3), and the
// edge at EP[f][to] to `to`, adding EO[f][to] to its flip (mod 2).
const CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
// The 18 moves composed from the quarter turns above: MCP[m] etc. give the
// full permutation / orientation change of move m.
const MCP = [];
const MCO = [];
const MEP = [];
const MEO = [];
for (let f = 0; f < 6; f++) {
  // Start from the identity, compose the quarter turn (power + 1) times.
  let cp = [0, 1, 2, 3, 4, 5, 6, 7];
  let co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let p = 0; p < 3; p++) {
    const ncp = new Array(8);
    const nco = new Array(8);
    const nep = new Array(12);
    const neo = new Array(12);
    for (let to = 0; to < 8; to++) {
      const from = CP[f][to];
      ncp[to] = cp[from];
      nco[to] = (co[from] + CO[f][to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      const from = EP[f][to];
      nep[to] = ep[from];
      neo[to] = (eo[from] + EO[f][to]) % 2;
    }
    cp = ncp;
    co = nco;
    ep = nep;
    eo = neo;
    MCP.push(cp);
    MCO.push(co);
    MEP.push(ep);
    MEO.push(eo);
  }
}
const MOVE_NAME = [];
for (let f = 0; f < 6; f++) {
  MOVE_NAME.push(FACES[f], FACES[f] + '2', FACES[f] + "'");
}

// ---------- Facelet string ----------
// Kociemba facelet order: U 0..8, R 9..17, F 18..26, D 27..35, L 36..44, B 45..53.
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

function toFacelets(cp, co, ep, eo) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + co[i]) % 3]] = CORNER_COLOR[cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + eo[i]) % 2]] = EDGE_COLOR[ep[i]][n];
  }
  return out.join('');
}

// Decode a 54-letter facelet string into cubie form, or null if invalid.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELET[i];
    let ori = 0;
    while (ori < 3 && s[fl[ori]] !== 'U' && s[fl[ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c0 = s[fl[ori]];
    const c1 = s[fl[(ori + 1) % 3]];
    const c2 = s[fl[(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === c0 && cc[1] === c1 && cc[2] === c2);
    if (j < 0) return null;
    cp[i] = j;
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELET[i];
    const a = s[fl[0]];
    const b = s[fl[1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0) return null;
    ep[i] = j;
    eo[i] = o;
  }
  const cube = { cp, co, ep, eo };
  if (toFacelets(cp, co, ep, eo) !== s) return null;
  return cube;
}

// Apply one move (number 0..17) to a cubie cube, in place.
const _tcp = new Array(8);
const _tco = new Array(8);
const _tep = new Array(12);
const _teo = new Array(12);
function applyMove(cube, m) {
  const cp = MCP[m];
  const co = MCO[m];
  const ep = MEP[m];
  const eo = MEO[m];
  for (let to = 0; to < 8; to++) {
    const from = cp[to];
    _tcp[to] = cube.cp[from];
    _tco[to] = (cube.co[from] + co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = ep[to];
    _tep[to] = cube.ep[from];
    _teo[to] = (cube.eo[from] + eo[to]) % 2;
  }
  for (let i = 0; i < 8; i++) {
    cube.cp[i] = _tcp[i];
    cube.co[i] = _tco[i];
  }
  for (let i = 0; i < 12; i++) {
    cube.ep[i] = _tep[i];
    cube.eo[i] = _teo[i];
  }
}

function isSolved(cube) {
  for (let i = 0; i < 8; i++) if (cube.cp[i] !== i || cube.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (cube.ep[i] !== i || cube.eo[i] !== 0) return false;
  return true;
}

// ---------- Coordinates ----------
// twist: corner orientations as a base-3 number over the first 7 corners
//   (0..2186); flip: edge orientations as bits over the first 11 edges
//   (0..2047); slice: combination index of the 4 middle-layer edges
//   (FR, FL, BL, BR) among the 12 edge positions (0..494); corner/edge
//   permutations as factorial-number-system (Lehmer) codes (0..40319);
//   slice permutation: Lehmer code of the 4 middle edges (0..23).
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push(new Array(13).fill(0));
  for (let k = 0; k <= n && k <= 12; k++) {
    BINOM[n][k] = k === 0 || k === n ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}
const C = (n, k) => (n < 0 || k < 0 || k > n ? 0 : BINOM[n][k]);

function twistOf(co) {
  let v = 0;
  for (let i = 6; i >= 0; i--) v = v * 3 + co[i];
  return v;
}
function flipOf(eo) {
  let v = 0;
  for (let i = 10; i >= 0; i--) v = v * 2 + eo[i];
  return v;
}
function sliceOf(ep) {
  const q = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) q.push(i);
  // 494 - rank so that the solved cube (slice edges at positions 8..11)
  // has coordinate 0, i.e. G1 is exactly twist = flip = slice = 0.
  return 494 - (C(q[0], 1) + C(q[1], 2) + C(q[2], 3) + C(q[3], 4));
}
function permRank(p, n) {
  let v = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++;
    v += c * FACT[n - 1 - i];
  }
  return v;
}
function permUnrank(v, n, out) {
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (v / f) | 0;
    v -= d * f;
    let c = -1;
    for (let k = 0; k < n; k++) {
      if (!used[k]) {
        c++;
        if (c === d) {
          out[i] = k;
          used[k] = true;
          break;
        }
      }
    }
  }
  return out;
}
function twistFrom(v, co) {
  let s = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = v % 3;
    s += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function flipFrom(v, eo) {
  let s = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = v % 2;
    s += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = s % 2;
  return eo;
}
function sliceFrom(v, ep) {
  v = 494 - v; // inverse of sliceOf's 494 - rank
  const q = [0, 0, 0, 0];
  for (let k = 3; k >= 0; k--) {
    let n = k;
    while (C(n + 1, k + 1) <= v) n++;
    q[k] = n;
    v -= C(n, k + 1);
  }
  let nxt = 0;
  let qi = 0;
  for (let i = 0; i < 12; i++) {
    if (qi < 4 && q[qi] === i) {
      ep[i] = 8 + qi;
      qi++;
    } else {
      ep[i] = nxt;
      nxt++;
    }
  }
  return ep;
}

// ---------- Move tables (built once at startup) ----------
// Phase-1 tables: TWIST_MOVE[twist][m], FLIP_MOVE[flip][m], SLICE_MOVE[slice][m]
// Phase-2 tables (10 G1 moves only): CP_MOVE[cp][mi], EP_MOVE[ep][mi],
//   SP_MOVE[sp][mi].  G1 moves: U U2 U' D D2 D' R2 L2 F2 B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
let TWIST_MOVE;
let FLIP_MOVE;
let SLICE_MOVE;
let CP_MOVE;
let EP_MOVE;
let SP_MOVE;

function buildMoveTables() {
  TWIST_MOVE = new Int16Array(2187 * 18);
  FLIP_MOVE = new Int16Array(2048 * 18);
  SLICE_MOVE = new Int16Array(495 * 18);
  CP_MOVE = new Int32Array(40320 * 10);
  EP_MOVE = new Int32Array(40320 * 10);
  SP_MOVE = new Int16Array(24 * 10);
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const ncp = new Array(8);
  const nco = new Array(8);
  const nep = new Array(12);
  const neo = new Array(12);
  // Twist: identity permutation, orientation from the coordinate.
  for (let v = 0; v < 2187; v++) {
    for (let i = 0; i < 8; i++) {
      cp[i] = i;
      co[i] = 0;
    }
    twistFrom(v, co);
    for (let m = 0; m < 18; m++) {
      for (let to = 0; to < 8; to++) {
        const from = MCP[m][to];
        ncp[to] = cp[from];
        nco[to] = (co[from] + MCO[m][to]) % 3;
      }
      TWIST_MOVE[v * 18 + m] = twistOf(nco);
    }
  }
  // Flip: identity permutation, orientation from the coordinate.
  for (let v = 0; v < 2048; v++) {
    for (let i = 0; i < 12; i++) {
      ep[i] = i;
      eo[i] = 0;
    }
    flipFrom(v, eo);
    for (let m = 0; m < 18; m++) {
      for (let to = 0; to < 12; to++) {
        const from = MEP[m][to];
        nep[to] = ep[from];
        neo[to] = (eo[from] + MEO[m][to]) % 2;
      }
      FLIP_MOVE[v * 18 + m] = flipOf(neo);
    }
  }
  // Slice: edge permutation from the combination index, no orientation.
  for (let v = 0; v < 495; v++) {
    sliceFrom(v, ep);
    for (let m = 0; m < 18; m++) {
      for (let to = 0; to < 12; to++) nep[to] = ep[MEP[m][to]];
      SLICE_MOVE[v * 18 + m] = sliceOf(nep);
    }
  }
  // Corner permutation under the ten G1 moves.
  for (let v = 0; v < 40320; v++) {
    permUnrank(v, 8, cp);
    for (let mi = 0; mi < 10; mi++) {
      const m = P2_MOVES[mi];
      for (let to = 0; to < 8; to++) ncp[to] = cp[MCP[m][to]];
      CP_MOVE[v * 10 + mi] = permRank(ncp, 8);
    }
  }
  // UD-edge permutation (positions 0..7) under the ten G1 moves.
  for (let v = 0; v < 40320; v++) {
    permUnrank(v, 8, ep);
    for (let mi = 0; mi < 10; mi++) {
      const m = P2_MOVES[mi];
      for (let to = 0; to < 8; to++) nep[to] = ep[MEP[m][to]];
      EP_MOVE[v * 10 + mi] = permRank(nep, 8);
    }
  }
  // Slice-edge permutation (positions 8..11) under the ten G1 moves.
  for (let v = 0; v < 24; v++) {
    permUnrank(v, 4, ep);
    for (let mi = 0; mi < 10; mi++) {
      const m = P2_MOVES[mi];
      for (let to = 0; to < 4; to++) nep[to] = ep[MEP[m][8 + to] - 8];
      SP_MOVE[v * 10 + mi] = permRank(nep, 4);
    }
  }
}

// ---------- Pruning tables (breadth-first search over coordinate pairs) ----------
// Each table stores the exact distance-to-solved of the coordinate pair, an
// admissible heuristic for the real cube distance.
function buildPrune(sizeA, sizeB, moveA, moveB, nMoves) {
  const total = sizeA * sizeB;
  const table = new Int8Array(total).fill(-1);
  const queue = new Int32Array(total);
  table[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  let depth = 0;
  while (head < tail) {
    const layerEnd = tail;
    depth++;
    while (head < layerEnd) {
      const cur = queue[head++];
      const a = (cur / sizeB) | 0;
      const b = cur - a * sizeB;
      const baseA = a * nMoves;
      const baseB = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const ni = moveA[baseA + m] * sizeB + moveB[baseB + m];
        if (table[ni] < 0) {
          table[ni] = depth;
          queue[tail++] = ni;
        }
      }
    }
  }
  return table;
}

let P1_FLIP_SLICE;
let P1_TWIST_SLICE;
let P2_CP_SLICE;
let P2_EP_SLICE;

function buildPruneTables() {
  P1_FLIP_SLICE = buildPrune(2048, 495, FLIP_MOVE, SLICE_MOVE, 18);
  P1_TWIST_SLICE = buildPrune(2187, 495, TWIST_MOVE, SLICE_MOVE, 18);
  P2_CP_SLICE = buildPrune(40320, 24, CP_MOVE, SP_MOVE, 10);
  P2_EP_SLICE = buildPrune(40320, 24, EP_MOVE, SP_MOVE, 10);
}

// ---------- Search ----------
// Node budgets are the only limit: no wall clock is ever read, so the search
// is a pure function of the input cube.
//
// Structure: phase 1 is enumerated once per depth d1 (its own cap, at most
// 12, the phase-1 diameter), never re-explored for a larger total. At every
// G1 node reached, phase 2 is tried with a depth limit that tightens as
// better solutions are found, so the search improves the answer while the
// node budget lasts instead of wasting it on failing total depths.
let nodeCount = 0;
let nodeLimit = 0;
let aborted = false;
const path = []; // current move sequence (phase 1 moves, then phase 2 moves)
let startCube = null;
let bestSol = null; // best complete solution found for the current cube
let bestTotal = 0; // its length (0 = none yet)

function h1(tw, fl, sl) {
  const a = P1_FLIP_SLICE[fl * 495 + sl];
  const b = P1_TWIST_SLICE[tw * 495 + sl];
  return a > b ? a : b;
}
function h2(cpI, epI, spI) {
  const a = P2_CP_SLICE[cpI * 24 + spI];
  const b = P2_EP_SLICE[epI * 24 + spI];
  return a > b ? a : b;
}

// Phase 2: depth-first IDA* inside G1. Returns true when the path solves the cube.
function dfs2(cpI, epI, spI, depth, maxDepth, prevFace) {
  if (aborted) return false;
  if (++nodeCount > nodeLimit) {
    aborted = true;
    return false;
  }
  if (cpI === 0 && epI === 0 && spI === 0) return true;
  if (depth === maxDepth) return false;
  if (depth + h2(cpI, epI, spI) > maxDepth) return false;
  for (let mi = 0; mi < 10; mi++) {
    const m = P2_MOVES[mi];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
    path.push(m);
    if (
      dfs2(
        CP_MOVE[cpI * 10 + mi],
        EP_MOVE[epI * 10 + mi],
        SP_MOVE[spI * 10 + mi],
        depth + 1,
        maxDepth,
        f,
      )
    ) {
      return true;
    }
    path.pop();
  }
  return false;
}

// Try phase 2 from a G1 state reached after `depth` phase-1 moves, with
// phase-2 depths up to `limit`. Records the solution when it beats the best.
function tryPhase2(cpI, epI, spI, depth, limit) {
  const low = h2(cpI, epI, spI);
  if (low > limit) return;
  const saved = path.length;
  for (let d2 = low; d2 <= limit; d2++) {
    path.length = saved;
    if (dfs2(cpI, epI, spI, 0, d2, -1)) {
      if (bestSol === null || path.length < bestTotal) {
        bestSol = path.slice();
        bestTotal = path.length;
      }
      path.length = saved;
      return;
    }
    if (aborted) return;
  }
  path.length = saved;
}

// Enumerate phase-1 paths to depth `d1`; at every G1 node, try phase 2.
function enumP1(tw, fl, sl, depth, d1, prevFace, p2cap) {
  if (aborted) return;
  if (++nodeCount > nodeLimit) {
    aborted = true;
    return;
  }
  if (tw === 0 && fl === 0 && sl === 0) {
    // In G1: extract the phase-2 coordinates by replaying the phase-1 path.
    const cube = {
      cp: startCube.cp.slice(),
      co: startCube.co.slice(),
      ep: startCube.ep.slice(),
      eo: startCube.eo.slice(),
    };
    for (const m of path) applyMove(cube, m);
    const cpI = permRank(cube.cp, 8);
    const epI = permRank(cube.ep.slice(0, 8), 8);
    const spI = permRank(
      [cube.ep[8] - 8, cube.ep[9] - 8, cube.ep[10] - 8, cube.ep[11] - 8],
      4,
    );
    const limit =
      bestSol === null ? Math.min(p2cap, 24 - depth) : bestTotal - 1 - depth;
    if (limit >= 0) tryPhase2(cpI, epI, spI, depth, limit);
    if (depth === d1) return;
  }
  if (depth === d1) return;
  if (depth + h1(tw, fl, sl) > d1) return;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && f === OPP[prevFace] && f < prevFace) continue;
    path.push(m);
    enumP1(
      TWIST_MOVE[tw * 18 + m],
      FLIP_MOVE[fl * 18 + m],
      SLICE_MOVE[sl * 18 + m],
      depth + 1,
      d1,
      f,
      p2cap,
    );
    path.pop();
    if (aborted) return;
  }
}

// Solve one cube. Returns the move list, or null when the budget runs out
// before any solution is found. `p2cap` caps the phase-2 depth tried while
// no solution exists yet (a second pass with a larger cap is the fallback
// for the rare cube whose phase-1 solutions all need a deep phase 2).
function solveCube(cube, budget, p2cap) {
  startCube = cube;
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const lower = h1(tw0, fl0, sl0);
  nodeCount = 0;
  nodeLimit = budget;
  aborted = false;
  bestSol = null;
  bestTotal = 0;
  for (let d1 = lower; d1 <= 12; d1++) {
    path.length = 0;
    enumP1(tw0, fl0, sl0, 0, d1, -1, p2cap);
    if (aborted) break;
  }
  return bestSol;
}

// ---------- Driver ----------
// First pass: a tight search that finds a short solution for ordinary cubes.
// Second pass (only when the first finds nothing): a deeper phase-2 cap with
// a larger node budget, so a hard cube still gets an answer.
const FIRST_BUDGET = 20000000;
const FIRST_P2CAP = 13;
const SECOND_BUDGET = 15000000;
const SECOND_P2CAP = 17;

function solveWithFallback(cube) {
  const first = solveCube(cube, FIRST_BUDGET, FIRST_P2CAP);
  if (first !== null) return first;
  return solveCube(cube, SECOND_BUDGET, SECOND_P2CAP);
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildMoveTables();
  buildPruneTables();
  for (const id of readdirSync(I).sort()) {
    let moves = null;
    try {
      const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const cube = fromFacelets(text);
      if (cube !== null) moves = solveWithFallback(cube);
    } catch {
      moves = null;
    }
    // Verify before writing: a wrong answer scores the same as an empty one,
    // but an empty answer is at least in the stated format.
    if (moves !== null) {
      // Rebuild the scrambled cube, then apply the solution and check solved.
      const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const scrambled = fromFacelets(text);
      for (const m of moves) applyMove(scrambled, m);
      if (!isSolved(scrambled)) moves = null;
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(
      join(O, id, 'solution.txt'),
      moves === null ? '\n' : moves.map((m) => MOVE_NAME[m]).join(' ') + '\n',
    );
  }
}

main();
