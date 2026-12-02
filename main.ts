// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
//
// Method: exact line solving (forward/backward DP over block placements),
// propagated to a fixed point; single-cell probing; then depth-first search
// branching on a whole line's placements (when a line has few of them) or on
// a single cell. Deterministic: every budget is counted in work units (line
// solves), never in wall-clock time; no randomness, no clock, no environment
// reads. Reads only /input (or MAKEFUN_INPUT_DIR), writes only /output
// (or MAKEFUN_OUTPUT_DIR). Plain JavaScript in a .ts file (erasable syntax).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------- work accounting (line solves) ----------
let work = 0;
let workCap = 0;
let nodes = 0;
let nodeCap = 0;

// ---------- scratch buffers for the line solver ----------
// Allocated once per puzzle, sized to the longest line / longest clue list.
let fwd;
let bwd;
let preF;
let preE;
let canEmpty;
let fillMark;
function allocScratch(maxLen, maxK) {
  fwd = new Uint8Array((maxK + 1) * (maxLen + 1));
  bwd = new Uint8Array((maxK + 1) * (maxLen + 2));
  preF = new Int32Array(maxLen + 1);
  preE = new Int32Array(maxLen + 1);
  canEmpty = new Uint8Array(maxLen);
  fillMark = new Int32Array(maxLen + 1);
}

// ---------- puzzle parsing ----------
// puzzle.txt: "<width> <height>", then one clue line per row, then one per
// column; an empty line's clue is "0".
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const parts = lines[0].split(' ');
  const W = Number(parts[0]);
  const H = Number(parts[1]);
  const parse = (s) => (s === '0' ? [] : s.split(' ').map(Number));
  const rows = [];
  const cols = [];
  for (let y = 0; y < H; y++) rows.push(parse(lines[1 + y]));
  for (let x = 0; x < W; x++) cols.push(parse(lines[1 + H + x]));
  return { W, H, rows, cols };
}

// ---------- exact line solving ----------
// Solve one line exactly: `line` holds UNKNOWN/FILLED/EMPTY cells, `clue` the
// block lengths. Writes every cell all consistent placements agree on into
// `out` (UNKNOWN where they disagree). Returns false on contradiction.
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  // The DP tables are reused across calls: clear them, because the loops
  // below do not write every entry they read (fwd[j][0] for j >= 1 and
  // bwd[j][L] for j < k are read but never written).
  fwd.fill(0);
  bwd.fill(0);
  for (let i = 0; i < L; i++) {
    preF[i + 1] = preF[i] + (line[i] === FILLED ? 1 : 0);
    preE[i + 1] = preE[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noF = (a, b) => preF[b] - preF[a] === 0;
  const noE = (a, b) => preE[b] - preE[a] === 0;
  const W1 = L + 1;
  // fwd[j * W1 + i]: blocks 0..j-1 fit in [0, i).
  for (let i = 0; i <= L; i++) fwd[i] = noF(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noE(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  // bwd[j * W2 + i]: blocks j..k-1 fit in [i, L).
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noF(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noE(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  for (let c = 0; c < L; c++) {
    canEmpty[c] = 0;
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let c = 0; c <= L; c++) fillMark[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noE(s, s + len)) continue;
      const left =
        j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1
          ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ---------- propagation to a fixed point ----------
// `rowDirty`/`colDirty` mark the lines to (re)solve first; propagation marks
// further lines dirty as cells change. Returns 'solved', 'stuck' or
// 'contradiction'. 'stuck' also when the work cap is hit.
function propagate(p, grid, rowDirty, colDirty) {
  const W = p.W;
  const H = p.H;
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      if (++work > workCap) return 'stuck';
      if (!solveLine(rowBuf, p.rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      if (++work > workCap) return 'stuck';
      if (!solveLine(colBuf, p.cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(p, grid) ? 'solved' : 'contradiction';
}

function allDirty(p) {
  return {
    rows: new Uint8Array(p.H).fill(1),
    cols: new Uint8Array(p.W).fill(1),
  };
}

// Whether a complete grid satisfies every clue.
function verify(p, grid) {
  const W = p.W;
  const H = p.H;
  const clueOf = (cells) => {
    const o = [];
    let r = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === FILLED) r++;
      else if (r > 0) {
        o.push(r);
        r = 0;
      }
    }
    if (r > 0) o.push(r);
    return o;
  };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(clueOf(grid.subarray(y * W, (y + 1) * W)), p.rows[y])) return false;
  }
  const col = new Int8Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!same(clueOf(col), p.cols[x])) return false;
  }
  return true;
}

// ---------- single-cell probing ----------
// Try every unknown cell both ways (with propagation on a copy); a value
// that contradicts is ruled out, and cells both trials agree on are set.
// Repeats until a full pass moves nothing. Returns the propagation status.
function probe(p, grid) {
  const W = p.W;
  const H = p.H;
  const d = allDirty(p);
  let r = propagate(p, grid, d.rows, d.cols);
  if (r !== 'stuck' || work > workCap) return r;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work > workCap) return 'stuck';
      const y = (cell / W) | 0;
      const x = cell % W;
      const trials = [];
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        const dr = new Uint8Array(H);
        const dc = new Uint8Array(W);
        dr[y] = 1;
        dc[x] = 1;
        trials.push({ g, st: propagate(p, g, dr, dc) });
      }
      const a = trials[0];
      const b = trials[1];
      if (a.st === 'solved') {
        grid.set(a.g);
        return 'solved';
      }
      if (b.st === 'solved') {
        grid.set(b.g);
        return 'solved';
      }
      if (a.st === 'contradiction' && b.st === 'contradiction') return 'contradiction';
      if (a.st === 'contradiction') {
        grid.set(b.g);
        moved = true;
      } else if (b.st === 'contradiction') {
        grid.set(a.g);
        moved = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.g[i] !== UNKNOWN && a.g[i] === b.g[i]) {
            grid[i] = a.g[i];
            moved = true;
          }
        }
      }
    }
  }
  return 'stuck';
}

// ---------- placement enumeration ----------
// All placements of a line's blocks consistent with its known cells, up to
// `cap` of them. A placement is an Int8Array of FILLED/EMPTY. Enumeration
// stops as soon as `cap` placements are found, so a huge count costs little.
function placements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const out = [];
  const cur = new Int8Array(L).fill(EMPTY);
  const minLen = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) {
    minLen[j] = minLen[j + 1] + clue[j] + (j < k - 1 ? 1 : 0);
  }
  const rec = (j, pos) => {
    if (out.length >= cap) return;
    if (j === k) {
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    for (let s = pos; s + len <= L && s + minLen[j] <= L; s++) {
      if (s > pos && line[s - 1] === FILLED) break;
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (line[i] === FILLED) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      for (let i = s; i < s + len; i++) {
        if (line[i] === EMPTY) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (j < k - 1 && s + len < L && line[s + len] === FILLED) continue;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      rec(j + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
      if (out.length >= cap) return;
      if (line[s] === FILLED) break;
    }
  };
  rec(0, 0);
  return out;
}

// ---------- depth-first search ----------
// Branch on the line with the fewest placements (2..32 of them); if no line
// qualifies, branch on one unknown cell of the sparsest line. Each branch
// propagates from only the lines the branch touched.
function dfs(p, grid) {
  nodes++;
  if (nodes > nodeCap || work > workCap) return null;
  const d = allDirty(p);
  const st = propagate(p, grid, d.rows, d.cols);
  if (st === 'contradiction' || work > workCap) return null;
  if (st === 'solved') return grid;
  const W = p.W;
  const H = p.H;
  // Best line to branch on: fewest placements (2..32). Only lines with few
  // unknown cells can have that few placements, so skip the rest outright:
  // on the big tier no line qualifies and this keeps a node cheap.
  let best = null;
  const rowBuf = new Int8Array(W);
  const colBuf = new Int8Array(H);
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) {
      rowBuf[x] = grid[y * W + x];
      if (rowBuf[x] === UNKNOWN) unk++;
    }
    if (unk === 0 || unk > 16) continue;
    if (best !== null && unk >= best.unk) continue;
    const pls = placements(rowBuf, p.rows[y], 33);
    if (pls.length < 2 || pls.length > 32) continue;
    if (best === null || pls.length < best.pls.length) {
      best = { isRow: true, idx: y, pls, unk };
    }
  }
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) {
      colBuf[y] = grid[y * W + x];
      if (colBuf[y] === UNKNOWN) unk++;
    }
    if (unk === 0 || unk > 16) continue;
    if (best !== null && unk >= best.unk) continue;
    const pls = placements(colBuf, p.cols[x], 33);
    if (pls.length < 2 || pls.length > 32) continue;
    if (best === null || pls.length < best.pls.length) {
      best = { isRow: false, idx: x, pls, unk };
    }
  }
  if (best !== null) {
    for (const pl of best.pls) {
      if (nodes > nodeCap || work > workCap) return null;
      const g = grid.slice();
      if (best.isRow) {
        const y0 = best.idx * W;
        for (let x = 0; x < W; x++) {
          if (pl[x] === FILLED) g[y0 + x] = FILLED;
          else if (g[y0 + x] === UNKNOWN) g[y0 + x] = EMPTY;
        }
      } else {
        for (let y = 0; y < H; y++) {
          if (pl[y] === FILLED) g[y * W + best.idx] = FILLED;
          else if (g[y * W + best.idx] === UNKNOWN) g[y * W + best.idx] = EMPTY;
        }
      }
      const r = dfs(p, g);
      if (r !== null) return r;
    }
    return null;
  }
  // Fallback: branch on one unknown cell of the sparsest line.
  let bx = -1;
  let by = -1;
  let bu = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let fx = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (fx < 0) fx = x;
      }
    }
    if (n > 0 && n < bu) {
      bu = n;
      bx = fx;
      by = y;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let fy = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (fy < 0) fy = y;
      }
    }
    if (n > 0 && n < bu) {
      bu = n;
      bx = x;
      by = fy;
    }
  }
  if (bx < 0) return null;
  for (const v of [FILLED, EMPTY]) {
    if (nodes > nodeCap || work > workCap) return null;
    const g = grid.slice();
    g[by * W + bx] = v;
    const r = dfs(p, g);
    if (r !== null) return r;
  }
  return null;
}

// ---------- one puzzle ----------
// Returns { grid, solved }. Budgets are per puzzle, counted in line solves.
function solvePuzzle(p, budget) {
  const maxLen = Math.max(p.W, p.H);
  let maxK = 0;
  for (const c of p.rows) maxK = Math.max(maxK, c.length);
  for (const c of p.cols) maxK = Math.max(maxK, c.length);
  allocScratch(maxLen, maxK);
  work = 0;
  nodes = 0;
  workCap = budget;
  nodeCap = 200000;
  const grid = new Int8Array(p.W * p.H);
  const d = allDirty(p);
  let st = propagate(p, grid, d.rows, d.cols);
  if (st === 'solved') return { grid, solved: true };
  if (st === 'contradiction') return { grid, solved: false };
  // Probing pays on the smaller tiers, where line solving leaves few cells;
  // on the big tier it barely moves, so skip it there.
  if (Math.max(p.W, p.H) <= 50) {
    st = probe(p, grid);
    if (st === 'solved') return { grid, solved: true };
    if (st === 'contradiction') return { grid, solved: false };
  }
  const r = dfs(p, grid);
  if (r !== null) return { grid: r, solved: true };
  return { grid, solved: false };
}

function gridText(p, grid) {
  const lines = [];
  for (let y = 0; y < p.H; y++) {
    let s = '';
    for (let x = 0; x < p.W; x++) {
      s += grid[y * p.W + x] === FILLED ? '#' : '.';
    }
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

// ---------- main ----------
// Budgets (line solves) by puzzle area: the small tiers solve with little
// work, the middle tier needs probing, the big tier gets a bounded attempt.
function budgetFor(p) {
  const area = p.W * p.H;
  if (area <= 1000) return 300000;
  if (area <= 2600) return 600000;
  return 40000;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
for (const id of ids) {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid } = solvePuzzle(p, budgetFor(p));
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(p, grid));
}
