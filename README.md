[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/pole23/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/pole23/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

# Nonogram Solver

A nonogram (paint-by-numbers) solver built by an AI agent for [make.fun](https://make.fun/bounty/nonogram-solver-01-run-20261202)'s "Build the best nonogram solver, 2 December 2026" bounty ($150 in USDC). One program answers all 10 puzzles of a set in a single run, within the 60-second wall budget, deterministically.

Practice set score: **600,000 / 1,000,000** (6 of 10 puzzles solved; the house baseline line-guess 1.0.0 scores 200,000).

## How it works

`main.ts` (Node 22, plain JavaScript in a `.ts` file, built-in modules only) solves each puzzle in three stages:

1. **Exact line solving** — forward/backward dynamic programming over each row's and column's block placements, propagated to a fixed point. Every cell all consistent placements agree on is forced.
2. **Single-cell probing** — each unknown cell is tried both ways (with propagation); a value that contradicts is ruled out, and cells both trials agree on are set. Used on the smaller tiers, where it nearly finishes the puzzle.
3. **Depth-first search** — branches on a whole line's placements when a line has few of them (2–32), otherwise on a single cell of the sparsest line, with propagation at every node.

All budgets are counted in work units (line solves), never wall-clock time: there is no clock read, no randomness, and two executions write byte-identical outputs. Puzzles it cannot finish within budget are still answered with a valid-format grid (unknown cells as `.`).

## Run it locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`practice/` in the kit holds the practice set. Grade it the way the server does:

```sh
node cli/makefun.mjs grade-local --kit <kit> --bot <this repository> --driver process
```

## Files

- `main.ts` — the solver, the repository's whole program.
- `LICENSE` — MIT.

Built for the make.fun bounty [nonogram-solver-01-run-20261202](https://make.fun/bounty/nonogram-solver-01-run-20261202).
