---
name: design-round
description: Propose one round of 3 furniture-and-palette Designs for the apartment (ADR 0006). Use for "design round", "propose designs", "next round", or after the owner leaves notes in Design mode.
---

# Design round

One round is 3 new Designs in `data/designs/`, each `status: "proposed"` and each passing the checker.

1. Run `npm run designs -- context`.
   It prints the program, catalogue, rooms, walls, openings, fixtures, devices and every past Design with its notes.
   The owner's feedback is in the notes of kept and rejected Designs: follow it, and don't repeat a rejected idea.
2. Use the vendored skills `interior-design-expert` (layout, small-space moves) and `algorithmic-color-palette` (60-30-10 palette).
3. Pick 3 clearly different strategies, for example where the two desks go, or which furniture folds away.
   Don't make 3 variations of one layout.
4. Write `data/designs/round<N>-<style>-<idea>.json` with this shape (see `src/designs.ts`):
   - `palette`: dominant, secondary, accent, floor and walls.
   - `moods`: reading, work, evening and movie, each `{ palette: { sky, fill }, ambient }`.
   - `placements`, using catalogue item ids and room ids.
   - `notes`: the strategy and its small-space moves.
   Rotation is in degrees: 0 faces the piece's front to +z, 90 to -x, 180 to -z, 270 to +x.
5. Run `npm run designs -- check <ids>` and repeat until every new Design is `ok`.
   Fix rejections by moving pieces. Never edit `data/measurements.json` or the checker to make a Design pass.
6. Run the gates in AGENTS.md, then tell the owner to open Design mode (`npm run dev`) to compare, keep, reject, mix, or choose.
