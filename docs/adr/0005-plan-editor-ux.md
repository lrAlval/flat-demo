# 5. Plan editor UX

Status: accepted (#12, part of #15). Prototype: `prototype/plan-editor/` (#20), promoted into `src/` and removed in #46.

Entry:
- The editor is the twin's Edit mode (Live/Edit toggle, #26), not a view in the view machine.
- The Edit button exists only under `npm run dev`; the deployed build shows Live only, because saving needs the dev middleware (#11).
- Edit hides the view buttons (3D, 2D, dollhouse, walk); they return in Live.

Layout:
- Split view: the plan takes most of the canvas, with a live 3D orbit pane (about a third) that can be collapsed or swapped.
- The inspector replaces the sidebar body in Edit. Undo, redo and Save sit at the top.
- Desktop only for v1.

Selection and tools:
- One selected item: vertex, wall, opening, room or soffit. Hover priority follows ADR 0002. Esc deselects. Clicking in 3D selects the same item.
- Toolbar plus keys: Select V, Wall W (chained drawing, Esc stops), Door D, Window N. Delete follows ADR 0003.
- Handles: vertex handles, a wall midpoint handle that moves the wall parallel to itself, and opening ends that slide along their wall. Live dimensions and the snap target show while dragging. An invalid edit turns red and snaps back on release.
- Heights are typed in the inspector only; no 3D height dragging in v1.
- Amended by #102: unlocked furniture and fixtures also drag along the floor in 3D, with the plan's snapping, and an arrow over the selected piece raises or lowers it. Arrow keys move the selection 1 cm, or 10 cm with Shift. A knob on the plan turns a piece to any angle. Each gesture is one undo step.

Provenance and validation:
- Each inspector field has a badge with its source as a tooltip. Edited items are dashed on the plan. Editing a verified value asks for confirmation (ADR 0004).
- A status strip shows error and warning counts. Save is disabled while there are errors. Clicking a message selects the item. Markers show on the plan.

Draft and saving:
- The draft lives in memory, survives view and mode changes, and is marked unsaved. Live renders the draft with an "Unsaved changes" marker.
- Ctrl+Z, Ctrl+Shift+Z and Ctrl+S; a beforeunload warning while unsaved.
- Save writes only `data/measurements.json`.

Derived data and devices:
- Perimeter, wall runs, room bound labels and dimensions recompute from the draft on every edit. Printed values (the 41.64 m2 total) stay fixed references; drift only warns (ADR 0004).
- The editor never rewrites `data/devices.json`. Deleting an opening that blinds reference is rejected with a message; a device left outside its room is a warning.
