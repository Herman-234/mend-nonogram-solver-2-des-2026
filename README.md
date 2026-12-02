# Nonogram Solver — make.fun, 2 December 2026

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![make.fun rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Herman-234/mend-nonogram-solver-2-des-2026/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![make.fun reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Herman-234/mend-nonogram-solver-2-des-2026/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A fast, deterministic nonogram (paint-by-numbers) solver written in plain
JavaScript (run as `main.ts` on Node 22) for the make.fun bounty
[Build the best nonogram solver, 2 December 2026](https://make.fun/bounty/nonogram-solver-01-run-20261202).

## How it works

1. **Exact line solving (DP).** For every row and column, forward/backward
   feasibility tables over the clue blocks determine which cells are filled
   in *every* consistent placement and which are empty in *every* one.
   Forced cells are fixed.
2. **Propagation to a fixed point** over all rows and columns (queue based,
   only lines touched by a change are re-solved).
3. **Search when propagation stalls.** The unsolved line with the fewest
   consistent placements (counted by a capped DP) is branched on: each of
   its placements is tried in turn; lines with too many placements fall
   back to single-cell branching. Depth-first, deterministic order
   (filled first), bounded by a fixed node budget counted in search nodes
   only — never by the wall clock — so two runs write identical bytes.

No network, no randomness, no clock reads. Every instance always gets a
well-formed grid answer, even if the node budget runs out (best effort).

## Run

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/puzzle.txt` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## Self-test (practice set, 10 puzzles up to 69×65)

See `NOTES.md` for the measured results.

## License

MIT — see `LICENSE`.
