---
name: design-round
description: Propose one round of 3 practical, minimal furniture-and-palette Designs for the apartment (ADR 0006 and its amendment). Use for "design round", "propose designs", "next round", or after the owner leaves notes in Design mode.
---

# Design round

One round is 3 new Designs in `data/designs/`, each `status: "proposed"` and each passing the checker.
Layout comes first. A Design that fits but is cramped, poorly zoned or awkward to walk through has failed, whatever its palette.

## 1. Read the flat and the feedback

Run `npm run designs -- context`.
It prints the program, catalogue, rooms, walls, openings, fixtures, devices and every past Design with its notes.
Rejected Designs' notes say what the owner disliked: never repeat it.

The program is a hard rule. In particular, the flat needs 2 workstations, at least 1 in the living room; the second may go in the bedroom as a compact desk (`desk-80`).
The bedroom is tight: only the bed with its head on the west wall leaves room for a desk, which goes in the south-east corner. A second wardrobe is optional, and the built-in wardrobe's doors must stay clear.

## 2. Choose 3 minimal strategies

Each Design is the program's required pieces plus at most 2 extras.
Decor (rugs, lamps, plants, floating shelves, mirror panels) doesn't count as an extra, but every piece of it must still pass the checker and leave the paths as they were.
The 3 Designs must differ in strategy, not only in style. For example:
- the desks are split between the living room and the bedroom, so calls happen in different rooms;
- one desk and the dining table share a zone, keeping the living room open;
- everything folds away (fold-down desks, drop-leaf table, wall bed).

## 3. Zone before you place

Write the zoning down before any coordinates. For each room:
- Name its zones (work, lounge, dining, sleep, storage), each with a rough rectangle in world metres.
- Draw the main path: entrance to each door and zone, at least 0.75 m wide and as straight as the walls allow.
- Keep each zone compact and in one place. Don't interleave zones, for example dining between the two desks.
- Leave the open floor in one usable area, not in slivers between pieces.

## 4. Place pieces into their zones

Orientation rules:
- Desks: a window at the side is best, facing the glass is acceptable, and a back to the window is worst (it backlights faces on video calls).
- Sofa: faces the TV and never has its back to the entrance.
- Bed: headboard on a wall, with a view of the bedroom door.
- Chairs: tucked into their desk or table zone, not into a path.

Rotation is in degrees: 0 faces the piece's front to +z, 90 to -x, 180 to -z, 270 to +x.
Wall-mounted catalogue items (`mount`) hang with their back against a wall and leave the floor free.

## 5. Write the file

Name it `data/designs/round<N>-<strategy>.json` (see `src/designs.ts` for the shape):
- `palette`: dominant, secondary, accent, floor and walls, using 60-30-10 (vendored skill `algorithmic-color-palette`).
- `moods`: reading, work, evening and movie, each `{ palette: { sky, fill }, ambient }`.
- `placements`, using catalogue item ids and room ids, with one `focal` piece per room that has floor furniture.
- `notes`: the strategy, then each room's zones and main path, then its small-space moves.

## 6. Check and review

Run `npm run designs -- check <ids>` and repeat until every new Design is `ok`.
Fix rejections by moving pieces within the zoning. If a piece can't fit, change the zoning, not the rules.
Never edit `data/measurements.json`, the program, or the checker to make a Design pass.

Before finishing, go through this checklist for each Design:
- [ ] Zones are compact, named in the notes, and not interleaved.
- [ ] The main path runs from the entrance to every door and zone without zig-zags.
- [ ] Desks are side-lit, or at least don't have their back to the window.
- [ ] The sofa faces the TV and doesn't back onto the entrance; the bed can see the door.
- [ ] There are at most 2 pieces beyond the program, and every piece earns its place.

Then run the gates in AGENTS.md and tell the owner to open Design mode (`npm run dev`) to compare, keep, reject, mix, or choose.
