# Handoff: #75, design round 2 (paused 2026-12-09)

Map #76. #73 (PR #77) and #74 (PR #78) are merged. Only #75 is left.

## State of this branch (`feat/75-round-2`, not for merge as is)
- `data/designs/round2-split-rooms.json` is strategy A. It is work in progress and fails the checker. The living room is fine (zoning 1.00, orientation 1.00). The bedroom fails: "No 0.6 m path to bed / wardrobe".
- `docs/agents/wip/round2-designs.py` generates the round 2 files (palettes, moods, placements). Run it from the repo root.
- `docs/agents/wip/round2-bedroom-search.mjs` searches bedroom layouts:
  ```
  node docs/agents/wip/round2-bedroom-search.mjs <repo> round2-split-rooms
  ```
- Because this Design fails, `npm run test:cli` (`designs-cli.test.mjs`) fails on this branch until it passes or is removed.

## What was learned
- One check takes about 0.2 s. Brute-force grids of thousands of combinations are too slow, so keep searches to roughly 300 candidates or fewer.
- Bedroom geometry, interior faces: west x≈0.09, north z≈3.08, south z≈5.78. The built-in wardrobe fixture covers x 3.43–3.99, z 3.95–4.95. The door is on the east wall (x 4.05, z 3.05–3.85).
- The room is 2.7 m deep, which is exactly a 1.40 m bed plus 0.60 m access on both sides. A bed with its head on the west wall therefore leaves no space to the north or south.
- Of the shells searched, only one passes without a desk: bed `bed-double-140` at [1.07, 4.45] rot 270 with wardrobe-120 at [3.35, 5.47] rot 180 (the example's shell). The search found no passing spot for a 1.0 m desk plus chair with that shell.
- Options to try next:
  - a) A narrower desk: the catalogue has no desk under 1.0 m, and the program needs ≥1.0×0.5, so instead try the desk tucked at the bed foot (x 2.05–3.43) with the chair facing east.
  - b) Strategy B (wall bed `bed-wall-140`) frees the bedroom by day, so it is likely the easiest bedroom-desk layout. Do B first.
  - c) If no bedroom desk fits in any layout, report that to the owner: it would mean the split-desk program can't be met in practice.
- Living room for A works: desk-100 at [2.56, 0.33] rot 0 (side-lit by the glazing), sofa-2 at [4.4, 1.6] rot 180 facing the TV, a drop-leaf table on the east wall with 2 folding chairs, plus the mirror and rail extras.

## Remaining for #75
1. Strategies:
   - A, split rooms: needs a bedroom fit.
   - B, day-office bedroom with a wall bed.
   - C, fold-flat: fold-down desks in separate rooms, drop-leaf dining.
2. Each: `proposed`, passes `npm run designs -- check`, at most 2 extras, and notes giving zones, main path and strategy (follow `.claude/skills/design-round`).
3. Compare with round 1 on zoning, free floor and orientation. Round 1 today: japandi 1.00/0.68/0.85, mid-century 0.60/0.67/0.68, scandi 1.00/0.68/1.00.
4. Set round 1 to `rejected`, with notes: cramped, poor zoning, awkward flow, odd orientations.
5. Run the gates, take a Design mode screenshot per proposal, open the PR, and merge after CI. Delete `docs/agents/wip/` before merging.
