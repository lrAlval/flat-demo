# 8. Locks

Status: accepted (#100). Amends ADR 0007: an edit to a locked item does not land.

Walls, doors and fixtures rarely change once the flat is right, yet a stray drag could move them.

## Decision
- **Structure lock.** Walls, openings, rooms, soffits and fixtures start locked, and one switch locks or unlocks them all. Single items can differ from it; using the switch clears those exceptions.
- **Furniture.** Each piece has its own lock, off by default.
- **Corners** have no lock of their own. One is locked while any wall on it is.
- **What a lock stops.** A locked item can be selected and copied, but not moved, resized, turned, swapped or deleted. The editor says why. Make way leaves locked furniture where it is and marks it.
- **What it does not stop.** Moving an unlocked wall still stretches the walls it meets and carries its doors. Deleting one that holds a locked door or window is refused.
- **Where it is kept.** Structure locks live in `data/measurements.json` (`locks`), furniture locks in the layout. Both are part of Undo, the kept draft and Save. A Space that says nothing is locked.

## Consequences
- The checker and agents' Designs are unaffected: locks only guard editing.
- The generator (#109) must plan around locked pieces.
