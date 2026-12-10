# 7. Edits always land

Status: accepted (#83). Amends ADRs 0002, 0003, 0004, 0005 and 0006.

The editor refused any edit that broke a rule, and walls could only join two existing corners of one room.
Simple changes were painful. The owner's flat is the owner's to change, so the editor now helps instead of refusing.

## Decision
- **Conflicts (amends 0003).**
  - Every edit lands. A pure repair step fixes what it can and reports what it changed.
  - What it cannot fix stays in the draft and is marked. One undo reverts the edit and its repairs.
- **Walls (amends 0003).**
  - A wall runs from any point to any point. Corners are created, and walls split where they meet or cross.
  - Partial walls are allowed. Rooms stay authored: one divides only when a new wall completes a chain between two points of its outline.
  - Soffits may span rooms, as a beam passes over a partition, but stay inside the flat.
- **Depth.** A stretch of wall can be pushed or pulled, full height, into a niche or built-out.
- **Outer walls.** Editable. A warning appears when the flat grows past its original outline.
- **Deleting (amends 0003, 0005).**
  - No confirmation boxes; a message says what went and offers Undo.
  - A wall takes its openings with it. Deleting an outer wall, or one that borders more than two rooms, leaves an open edge.
  - Devices over a deleted opening are a warning. `data/devices.json` is still never written.
- **Verified values (amends 0004).** Editing one marks it `edited` without asking.
- **Saving (amends 0004, 0005).**
  - Structure errors still block Save. Furniture, fixture and walkway problems are warnings.
  - The browser keeps the unsaved draft. Save writes the Space and the owner's layout.
- **Furniture and fixtures (amends 0005, 0006).**
  - Both are edited on the plan. Furniture edits go to the owner's own Design, "My layout"; proposals are never changed.
  - Agent proposals must still pass every hard rule. The owner's layout need not.
  - A wall edit moves the pieces it hits to the nearest free spot in their room. With no spot they stay and are marked. Fixtures never move by themselves.
- **Snapping (amends 0002).** The snap distance is measured on screen, so it tightens as the plan zooms in, and is capped at 0.12 m to keep the I-J and K-L pairs apart. The 1 cm grid, Shift and Alt are unchanged.
- **View.** The plan zooms, pans and focuses a room; the 3D preview follows the focused room.

## Consequences
- Validation judges; it no longer gates edits.
- An edited Space may lack a room or fixture that the program or a device names, so loading must tolerate that.
