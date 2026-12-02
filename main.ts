// Nonogram solver for make.fun — nonogram-solver-01-run-20261202.
// One program answers a whole set of 10 puzzles in a single run.
// Method (written from scratch for this entry):
//   1. Exact line solving by dynamic programming: for every row/column,
//      forward/backward feasibility tables over the clue blocks tell which
//      cells are filled in EVERY consistent placement and which are empty
//      in EVERY consistent placement; forced cells are fixed. The tables
//      live in reused flat scratch buffers (no per-call 2-D allocation),
//      which keeps a search node cheap.
//   2. Propagation to a fixed point over all rows and columns (queue based;
//      only lines touched by a change are re-solved).
//   3. Search when propagation stalls: among lines with few unknown cells,
//      count consistent placements (capped DP) and branch on the line with
//      the fewest; try each of its placements in turn. Lines with too many
//      placements fall back to single-cell branching. Depth-first,
//      deterministic order (filled first), bounded by a fixed node budget
//      counted in search nodes only — never by the wall clock — so two
//      runs write identical bytes.
//   4. No network, no randomness, no clock reads. Output is always a
//      well-formed grid, even if the node budget runs out (best effort).
// Input:  /input/<id>/puzzle.txt  ("W H", then H row clues, then W column
//         clues; an empty clue is the line "0").
// Output: /output/<id>/solution.txt ('#' filled, '.' empty, one line a row).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = -1;
const EMPTY = 0;
const FILLED = 1;

// Reused flat scratch buffers for the DP tables. lineSolve / countPlacements
// run strictly one at a time (no reentrancy), so sharing is safe. Sized for
// lines far longer than the competition's 70-cell maximum.
const SCRATCH_N = 128;
const SCRATCH_K = 128;
const _fwd = new Uint8Array((SCRATCH_N + 1) * (SCRATCH_K + 1));
const _bwd = new Uint8Array((SCRATCH_N + 1) * (SCRATCH_K + 1));
const _cnt = new Uint16Array((SCRATCH_N + 1) * (SCRATCH_K + 1));

// ---------------------------------------------------------------- parsing
function parsePuzzle(text) {
  // Positional parsing: first line "W H", then height row lines,
  // then width column lines. A clue line "0" means no blocks.
  const raw = text.split('\n');
  let p = 0;
  while (p < raw.length && raw[p].trim() === '') p++;
  const [width, height] = raw[p++].trim().split(/\s+/).map(Number);
  const readClue = () => {
    const s = (raw[p++] ?? '').trim();
    if (s === '' || s === '0') return [];
    return s.split(/\s+/).map(Number);
  };
  const rowClues = [];
  for (let r = 0; r < height; r++) rowClues.push(readClue());
  const colClues = [];
  for (let c = 0; c < width; c++) colClues.push(readClue());
  return { width, height, rowClues, colClues };
}

// ------------------------------------------------------- exact line solver
// Returns an array of [index, value] cells forced by this line alone, or
// null when no placement of the clue blocks fits the known cells.
// line: array of UNKNOWN/EMPTY/FILLED, length n. clue: block lengths.
function lineSolve(line, clue) {
  const n = line.length;
  const k = clue.length;
  const S = k + 1; // row stride in the flat tables
  const fwd = _fwd;
  const bwd = _bwd;
  fwd.fill(0, 0, (n + 1) * S);
  bwd.fill(0, 0, (n + 1) * S);
  const canEmpty = (i) => line[i] !== FILLED;
  const canFill = (i) => line[i] !== EMPTY;
  const badFill = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) badFill[i + 1] = badFill[i] + (canFill(i) ? 0 : 1);
  const blockFits = (s, len) => badFill[s + len] - badFill[s] === 0;

  // fwd[i][j]: the first j blocks fit inside cells [0..i).
  fwd[0] = 1;
  for (let i = 1; i <= n; i++) {
    fwd[i * S] = fwd[(i - 1) * S] && canEmpty(i - 1) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      let ok = 0;
      if (canEmpty(i - 1) && fwd[(i - 1) * S + j]) ok = 1;
      const len = clue[j - 1];
      if (i >= len && blockFits(i - len, len)) {
        if (i - len === 0) {
          if (fwd[j - 1]) ok = 1;
        } else if (canEmpty(i - len - 1) && fwd[(i - len - 1) * S + j - 1]) {
          ok = 1;
        }
      }
      fwd[i * S + j] = ok;
    }
  }
  // bwd[i][j]: blocks j..k-1 fit inside cells [i..n).
  bwd[n * S + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    bwd[i * S + k] = canEmpty(i) && bwd[(i + 1) * S + k] ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      let ok = 0;
      if (canEmpty(i) && bwd[(i + 1) * S + j]) ok = 1;
      const len = clue[j];
      const e = i + len;
      if (e <= n && blockFits(i, len)) {
        if (e === n) {
          if (bwd[n * S + j + 1]) ok = 1;
        } else if (canEmpty(e) && bwd[(e + 1) * S + j + 1]) {
          ok = 1;
        }
      }
      bwd[i * S + j] = ok;
    }
  }
  if (!fwd[n * S + k]) return null;

  const forced = [];
  for (let p = 0; p < n; p++) {
    if (line[p] !== UNKNOWN) continue;
    // Can cell p be filled in some consistent placement?
    let maybeFilled = false;
    for (let j = 0; j < k && !maybeFilled; j++) {
      const len = clue[j];
      for (let s = Math.max(0, p - len + 1); s <= p && !maybeFilled; s++) {
        const e = s + len;
        if (e > n || !blockFits(s, len)) continue;
        const pre = s === 0 ? j === 0 : canEmpty(s - 1) && fwd[(s - 1) * S + j];
        if (!pre) continue;
        const suf = e === n ? j === k - 1 : canEmpty(e) && bwd[(e + 1) * S + j + 1];
        if (suf) maybeFilled = true;
      }
    }
    // Can cell p be empty in some consistent placement?
    let maybeEmpty = false;
    if (canEmpty(p)) {
      for (let j = 0; j <= k && !maybeEmpty; j++) {
        if (fwd[p * S + j] && bwd[(p + 1) * S + j]) maybeEmpty = true;
      }
    }
    if (!maybeFilled && !maybeEmpty) return null;
    if (!maybeEmpty) forced.push([p, FILLED]);
    else if (!maybeFilled) forced.push([p, EMPTY]);
  }
  return forced;
}

// Count consistent placements of a line, capped at cap+1 (cap reached means
// "too many to enumerate"). Same feasibility DP, counting instead of booleans.
function countPlacements(line, clue, cap) {
  const n = line.length;
  const k = clue.length;
  const S = k + 1;
  const dp = _cnt;
  dp.fill(0, 0, (n + 1) * S);
  const canEmpty = (i) => line[i] !== FILLED;
  const canFill = (i) => line[i] !== EMPTY;
  const badFill = new Array(n + 1).fill(0);
  for (let i = 0; i < n; i++) badFill[i + 1] = badFill[i] + (canFill(i) ? 0 : 1);
  const blockFits = (s, len) => badFill[s + len] - badFill[s] === 0;
  const add = (a, b) => (a + b > cap ? cap + 1 : a + b);
  dp[0] = 1;
  for (let i = 1; i <= n; i++) {
    dp[i * S] = canEmpty(i - 1) ? dp[(i - 1) * S] : 0;
    for (let j = 1; j <= k; j++) {
      let v = 0;
      if (canEmpty(i - 1)) v = add(v, dp[(i - 1) * S + j]);
      const len = clue[j - 1];
      if (i >= len && blockFits(i - len, len)) {
        if (i - len === 0) v = add(v, dp[j - 1]);
        else if (canEmpty(i - len - 1)) v = add(v, dp[(i - len - 1) * S + j - 1]);
      }
      dp[i * S + j] = v;
    }
  }
  return dp[n * S + k];
}

// Enumerate every consistent placement of a line as a full 0/1 array.
// Only called when countPlacements already said the count is small.
function enumeratePlacements(line, clue) {
  const n = line.length;
  const k = clue.length;
  const out = [];
  const cur = new Array(n).fill(EMPTY);
  const place = (block, pos) => {
    if (block === k) {
      for (let i = pos; i < n; i++) {
        if (line[i] === FILLED) return;
        cur[i] = EMPTY;
      }
      out.push(cur.slice());
      return;
    }
    const len = clue[block];
    let rest = 0;
    for (let b = block + 1; b < k; b++) rest += clue[b] + 1;
    for (let s = pos; s + len + rest <= n; s++) {
      let ok = true;
      for (let t = s; t < s + len; t++) if (line[t] === EMPTY) { ok = false; break; }
      if (!ok) continue; // this start fails; a later start may still work
      for (let t = pos; t < s; t++) {
        if (line[t] === FILLED) { ok = false; break; }
        cur[t] = EMPTY;
      }
      if (!ok) continue;
      for (let t = s; t < s + len; t++) cur[t] = FILLED;
      if (s + len < n) {
        if (line[s + len] === FILLED) continue;
        cur[s + len] = EMPTY;
      }
      place(block + 1, s + len + 1);
    }
  };
  place(0, 0);
  return out;
}

// ------------------------------------------------------------ propagation
// Propagate line solving to a fixed point. grid is modified in place.
// seedRows/seedCols (arrays of indexes, or null for "all lines") say which
// lines may have become solvable; only those are queued at the start, and a
// line is re-queued only when a crossing cell changes. This keeps a search
// node cheap: branching on one row only re-solves the columns it touches.
// Returns false on contradiction, true otherwise.
function propagate(grid, width, height, rowClues, colClues, seedRows, seedCols) {
  const rowQ = [];
  const colQ = [];
  const rowIn = new Array(height).fill(false);
  const colIn = new Array(width).fill(false);
  const rows0 = seedRows === null ? [...Array(height).keys()] : seedRows;
  const cols0 = seedCols === null ? [...Array(width).keys()] : seedCols;
  for (const r of rows0) { if (!rowIn[r]) { rowIn[r] = true; rowQ.push(r); } }
  for (const c of cols0) { if (!colIn[c]) { colIn[c] = true; colQ.push(c); } }
  const rowLine = new Array(width);
  const colLine = new Array(height);
  while (rowQ.length > 0 || colQ.length > 0) {
    while (rowQ.length > 0) {
      const r = rowQ.pop();
      rowIn[r] = false;
      for (let c = 0; c < width; c++) rowLine[c] = grid[r * width + c];
      const forced = lineSolve(rowLine, rowClues[r]);
      if (forced === null) return false;
      for (const [p, v] of forced) {
        if (grid[r * width + p] === UNKNOWN) {
          grid[r * width + p] = v;
          if (!colIn[p]) { colIn[p] = true; colQ.push(p); }
        }
      }
    }
    while (colQ.length > 0) {
      const c = colQ.pop();
      colIn[c] = false;
      for (let r = 0; r < height; r++) colLine[r] = grid[r * width + c];
      const forced = lineSolve(colLine, colClues[c]);
      if (forced === null) return false;
      for (const [p, v] of forced) {
        if (grid[p * width + c] === UNKNOWN) {
          grid[p * width + c] = v;
          if (!rowIn[p]) { rowIn[p] = true; rowQ.push(p); }
        }
      }
    }
  }
  return true;
}

function isComplete(grid) {
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return false;
  return true;
}

// ------------------------------------------------------------------ search
const MAX_PLACEMENTS_TO_BRANCH = 128;
const MAX_UNKNOWN_FOR_COUNT = 12;
const NODES_PER_PUZZLE = 8000;

// Depth-first search on a propagated grid. budget = { nodes } shared across
// the whole set; every recursive call spends one node. seedRows/seedCols say
// which lines the caller changed (null = all, only for the root call).
// Returns a solved grid or null (contradiction, or budget exhausted).
function search(grid, width, height, rowClues, colClues, budget, seedRows, seedCols) {
  if (budget.nodes <= 0) return null;
  budget.nodes--;
  if (!propagate(grid, width, height, rowClues, colClues, seedRows, seedCols)) return null;
  if (isComplete(grid)) return grid;

  // Branching line: among lines with few unknown cells, the one with the
  // fewest consistent placements. Counting placements is only done for
  // those shortlisted lines, so choosing stays cheap.
  let best = null; // { isRow, index, count, line }
  let dead = false;
  let fallback = null; // { isRow, index, unknown, line } fewest unknowns
  const scan = (isRow, index, get) => {
    const len = isRow ? width : height;
    const line = new Array(len);
    let unknown = 0;
    for (let i = 0; i < len; i++) {
      line[i] = get(i);
      if (line[i] === UNKNOWN) unknown++;
    }
    if (unknown === 0) return;
    if (fallback === null || unknown < fallback.unknown) {
      fallback = { isRow, index, unknown, line };
    }
    if (unknown <= MAX_UNKNOWN_FOR_COUNT) {
      const clue = isRow ? rowClues[index] : colClues[index];
      const count = countPlacements(line, clue, MAX_PLACEMENTS_TO_BRANCH);
      if (count === 0) { dead = true; return; }
      if (best === null || count < best.count) {
        best = { isRow, index, count, line };
      }
    }
  };
  for (let r = 0; r < height; r++) scan(true, r, (c) => grid[r * width + c]);
  if (!dead) {
    for (let c = 0; c < width; c++) scan(false, c, (r) => grid[r * width + c]);
  }
  if (dead) return null;
  if (best === null) {
    // No line shortlisted: branch on a single cell of the line with the
    // fewest unknown cells.
    if (fallback === null) return grid; // paranoia: no unknown cells left
    best = { isRow: fallback.isRow, index: fallback.index, count: Infinity, line: fallback.line };
  }

  const clue = best.isRow ? rowClues[best.index] : colClues[best.index];
  if (best.count <= MAX_PLACEMENTS_TO_BRANCH) {
    const placements = enumeratePlacements(best.line, clue);
    for (const placement of placements) {
      const next = grid.slice();
      if (best.isRow) {
        for (let c = 0; c < width; c++) next[best.index * width + c] = placement[c];
        const solved = search(next, width, height, rowClues, colClues, budget, [], [...Array(width).keys()]);
        if (solved !== null) return solved;
      } else {
        for (let r = 0; r < height; r++) next[r * width + best.index] = placement[r];
        const solved = search(next, width, height, rowClues, colClues, budget, [...Array(height).keys()], []);
        if (solved !== null) return solved;
      }
      if (budget.nodes <= 0) return null;
    }
    return null;
  }
  // Too many placements to enumerate: branch on one cell of this line.
  let cell = -1;
  for (let i = 0; i < best.line.length; i++) {
    if (best.line[i] === UNKNOWN) { cell = i; break; }
  }
  for (const value of [FILLED, EMPTY]) {
    const next = grid.slice();
    if (best.isRow) {
      next[best.index * width + cell] = value;
      const solved = search(next, width, height, rowClues, colClues, budget, [], [cell]);
      if (solved !== null) return solved;
    } else {
      next[cell * width + best.index] = value;
      const solved = search(next, width, height, rowClues, colClues, budget, [cell], []);
      if (solved !== null) return solved;
    }
    if (budget.nodes <= 0) return null;
  }
  return null;
}

function solvePuzzle(puzzle, budget) {
  const { width, height, rowClues, colClues } = puzzle;
  const grid = new Int8Array(width * height).fill(UNKNOWN);
  const allowance = Math.min(budget.nodes, NODES_PER_PUZZLE);
  const perPuzzle = { nodes: allowance };
  const solved = search(grid, width, height, rowClues, colClues, perPuzzle, null, null);
  budget.nodes -= allowance - perPuzzle.nodes;
  if (solved !== null) return solved;
  // Best effort: propagate once more from scratch and fill the rest empty,
  // so the answer is always a well-formed grid.
  const fallback = new Int8Array(width * height).fill(UNKNOWN);
  propagate(fallback, width, height, rowClues, colClues, null, null);
  for (let i = 0; i < fallback.length; i++) if (fallback[i] === UNKNOWN) fallback[i] = EMPTY;
  return fallback;
}

// ------------------------------------------------------------------- driver
function pickOutputDir() {
  const candidates = [];
  if (process.env.MAKEFUN_OUTPUT_DIR) candidates.push(process.env.MAKEFUN_OUTPUT_DIR);
  candidates.push('/output', './output');
  for (const dir of candidates) {
    try {
      mkdirSync(dir, { recursive: true });
      return dir;
    } catch {
      // try the next candidate
    }
  }
  throw new Error('no writable output directory');
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = pickOutputDir();
  const ids = readdirSync(inputDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const budget = { nodes: NODES_PER_PUZZLE * 10 };
  for (const id of ids) {
    const puzzle = parsePuzzle(readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8'));
    const solved = solvePuzzle(puzzle, budget);
    const rows = [];
    for (let r = 0; r < puzzle.height; r++) {
      let line = '';
      for (let c = 0; c < puzzle.width; c++) {
        line += solved[r * puzzle.width + c] === FILLED ? '#' : '.';
      }
      rows.push(line);
    }
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), rows.join('\n') + '\n');
  }
}

main();
