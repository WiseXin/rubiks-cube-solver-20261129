# Rubik's Cube solver

A fast, deterministic two-phase (Kociemba) solver for the 3×3 Rubik's Cube,
written from scratch in a single file. Built for make.fun's
“Build the best Rubik's Cube solver, 29 November 2026” bounty.

## Run

```sh
node main.ts
```

It reads `/input/<id>/cube.txt` (one 54-letter facelet string per instance,
Kociemba order U,R,F,D,L,B) and writes `/input`'s sibling
`/output/<id>/solution.txt` — a space-separated move string in the half-turn
metric (`U`, `U2`, `U'` each count as one move). Outside a container, set
`MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` to the input and output
directories. Node 22, no dependencies, no network.

## How it works

The solver is a Kociemba two-phase search, implemented from the algorithm
itself (cubie model, coordinates, pruning tables, depth-first search), not
from any existing solver's code.

- **Model.** A cube is eight corners and twelve edges, each with a position
  and an orientation. Faces are read into that model from the facelet string.
- **Phase 1** uses all 18 moves to reach the subgroup G1: every corner and
  edge oriented and the four middle-layer edges in the middle layer.
- **Phase 2** uses only the 10 moves that stay inside G1 (quarter turns of U
  and D, half turns of R, L, F, B) to finish the cube.
- **Pruning.** Each phase is guided by breadth-first distance tables built
  at start-up: twist, flip and slice for phase 1; corner, edge and slice
  permutations for phase 2. The phase-1 bound combines two coordinates at a
  time (twist×slice, flip×slice) and the phase-2 bound combines
  corner×slice and edge×slice — a single coordinate's diameter is only 5–7
  moves, far too weak on its own, and the combined tables are what make the
  search find a solution instead of drowning. A per-G1-state node cap keeps
  one bad intermediate state from eating the whole budget.
- **Targets.** For each cube it tries total lengths 22, 21, 20, 19, 18, 17
  in turn and keeps the shortest solution found, under a fixed node budget
  per cube (never the clock), so two runs write byte-identical output.

## Measured results

On the bounty's practice set (10 scrambles of 16–18 moves, par 14–16) the
solver finds 17–22 move solutions, mean 20.2, in about 19 s for the whole
set on one CPU — roughly 636,000 of 1,000,000 by the bounty's scoring, above
the ~565,000 of the reference two-phase solver. On three freshly generated
10-cube sets it solved 10/10 each, means 19.6–20.2, scores 634,000–659,000.

## Files

- `main.ts` — the whole solver (entrypoint).
- `LICENSE` — MIT.
