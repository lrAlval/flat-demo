# 4. Validation for edited Spaces

Status: accepted (#13, part of #15)

- Status `edited` is valid alongside `estimated` for ceilings and soffits. Editing a `verified` value asks for confirmation and then downgrades it to `edited`.
- Blocking (the save is refused): the geometry invariants in ADR 0003, which are simple positive-area polygons, rooms partitioning the perimeter, openings within their wall and not overlapping, and heights within bounds.
- Warning only: the trace area more than 20% off the printed 41.64 m2, and a missing `source` on an `edited` value.
- The editor runs the pure `validateMeasurements(data)` (#11) live after each edit and again in the save middleware. `npm run validate` keeps failing on blocking errors only.
