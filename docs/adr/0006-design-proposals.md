# ADR 0006: Design proposals for a tiny flat

Status: accepted (#47).

The flat is 41.64 m² for a couple who both work from home. Small-space fit is the core problem, not an edge case.

## Decision
- **Hybrid engine.** Agents, using the reviewed interior-design skills, write Designs as files. A pure, deterministic checker in `src/` decides physical correctness. Agents choose the style; code decides whether it fits.
- **v1 scope.** Furniture layout per room plus a finishes palette, rendered as dimensioned primitives. Decor, textures and Blender assets (#29) come later.
- **Data.**
  - `data/furniture.json` is a catalogue of generic real-size pieces, tagged `multifunctional`, `storage` and `fold-away`.
  - `data/program.json` lists each room's required and optional uses.
  - `data/designs/<id>.json` holds placements (catalogue item, room id, world position and rotation), a palette, a per-mood palette with light levels, a status (`proposed`, `kept`, `rejected` or `chosen`) and notes.
- **Anchoring.** Placements name a room id and world coordinates, like `devices.json`. After any structure edit the checker re-runs and flags stale pieces; it never moves them.
- **Hard rejects.** The checker rejects a Design for any of these failures:
  - A piece is outside its room, or overlaps walls, fixtures, other pieces, or a soffit it is taller than.
  - A door swing or the sliding window is blocked.
  - A simulated device is covered, or the TV's sightline is blocked.
  - Circulation fails: a 0.75 m path from the entrance to every room door, or a 0.60 m path beside beds and in front of seats and storage. It is checked by flood-fill on a 5 cm grid.
  - A required program use is missing.
- **Scorecard (not rejecting).** 60-30-10 colour shares, a declared focal point per room, the multifunction ratio, and the optional program uses met.
- **Program v1.**
  - Living: two separate desks of at least 1.0 × 0.5 m with 0.75 m chair zones, not back to back; a sofa for 2 facing the TV; dining for 2.
  - Bedroom: a double bed of at least 1.40 × 1.90 m with 0.60 m access on both sides, and a wardrobe of at least 1.2 m.
  - Kitchen: a 0.75 m aisle.
  - Bathroom: the door stays clear.
  - Balcony: the sliding door opens fully.
- **Iteration.** Agents propose 3 deliberately different Designs per round. The owner keeps, rejects, or mixes per room plus palette, with notes that steer the next round. Every mix is re-checked.
- **Moods.** A Design overrides the mood palette and light levels for every mood. Devices and camera framing stay in `moods.json`, and the twin contract is unchanged.
- **Where it runs.** Design mode, next to Live and Edit, lets anyone view and compare Designs. Keep, reject, mix and choose write only through the dev save middleware (ADR 0005). Live shows the chosen Design.

## Amendment (2026-12-09, #76)
Round 1 was impractical: the living room was cramped, zoning poor, flow awkward and orientations odd.
- **Program.** The flat needs 2 workstations, at least 1 in the living room; the second may go in the bedroom. Bed and wardrobe access stay hard rules.
- **Method.** Agents set zones and main paths first, then place a minimal set: the required pieces plus at most 2 extras. A round's 3 proposals use different minimal strategies.
- **Bedroom (#75).** A search showed that a 1.0 m desk, the bed with 0.60 m access, a 1.2 m wardrobe and paths can't all fit in the 2.7 m deep bedroom. Owner decision: the bedroom may take a compact desk (0.80 × 0.45 m), the extra wardrobe becomes optional (the built-in one remains), and the built-in wardrobe's front must stay clear (`keepClear` in the program).
- **Scorecard.** Adds zoning, free floor, path directness and orientation as separate lines, never rejecting. Optional uses show neutrally as extras (#74).

## Amendment (2026-12-11, #109)
The owner found agents' Designs weak on furniture, and wants suggestions without an agent. [ADR 0009](0009-layout-generator.md) adds a generator in the app. Agents may still propose Designs; the checker judges both.

## Consequences
- Extend the save allowlist to `data/designs/*.json`.
- Re-check Designs whenever the Space changes.
