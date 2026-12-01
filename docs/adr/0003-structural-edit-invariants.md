# 3. Structural edits: keep invariants, reject what breaks them

Status: accepted (#9, part of #15)

Invariants after every edit:
- Vertices are shared by ID. Moving one updates every room polygon, wall and soffit that references it.
- Every room polygon is simple, has positive area, and the rooms partition the perimeter.
- Openings stay on their wall: their offset and width are clamped to the wall's length.
- Soffits reference existing wall endpoints and stay inside a room.

Minimal repair only: clamping openings is the one automatic fix.
Any other edit that would break an invariant is rejected with a message, and the Space stays unchanged.

Rooms stay authored, not derived (#8):
- Adding a wall splits a room only when the wall runs vertex to vertex inside that room. The two new polygons are authored from the split.
- Deleting a wall shared by two rooms merges them after confirmation. A wall that bounds the perimeter cannot be deleted.
