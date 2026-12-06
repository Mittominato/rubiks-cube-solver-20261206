# Rubik's Cube Solver — Kociemba Two-Phase

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Mittominato/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Mittominato/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for the make.fun bounty
[rubiks-cube-solver-01-run-20261206](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) —
"Build the best Rubik's Cube solver, 6 December 2026" ($150, no entry fee).

`main.ts` (Node 22, stdlib only) solves all 10 cubes of a set in one run,
writing a move string for each to `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.
It is a Kociemba two-phase solver written from scratch in this session:
a cubie model (corner/edge permutation + orientation), pruning tables
built at startup by breadth-first search, phase 1 (IDA* over corner twist,
edge flip and slice-edge positions into the subgroup G1), then phase 2
(IDA* inside G1 over corner permutation, UD-edge permutation and
slice-edge permutation, using only the ten G1 moves). No network, no clock,
no randomness: search budgets are counted in nodes, so two runs on the
same set write byte-identical output (verified by running twice and
comparing every file).

## Practice-set results

Graded locally with the kit
(`node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process`):

| Instance | Scramble | Par | Solution | Points |
|----------|----------|-----|----------|--------|
| i001 | 18 | 16 | 20 moves | 712 |
| i002 | 16 | 14 | 20 moves | 592 |
| i003 | 17 | 15 | 20 moves | 650 |
| i004 | 16 | 14 | 21 moves | 556 |
| i005 | 18 | 16 | 19 moves | 767 |
| i006 | 16 | 14 | 20 moves | 592 |
| i007 | 18 | 16 | 21 moves | 664 |
| i008 | 17 | 15 | 18 moves | 756 |
| i009 | 17 | 15 | 19 moves | 699 |
| i010 | 17 | 15 | 20 moves | 650 |

**Practice score: 663,744** (house baseline two-phase 1.0.0: 585,405).
Mean solution length 19.8 moves. Each execution took about 10 s of the
60 s wall budget.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `$MAKEFUN_INPUT_DIR/<id>/cube.txt` (or `/input/<id>/cube.txt`) and
writes `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (or `/output/<id>/`).
Requires only Node.js 22+ (tested with Node v24.22.1); no packages to
install, no dependencies beyond the Node standard library.

## License

MIT — see [LICENSE](LICENSE).
