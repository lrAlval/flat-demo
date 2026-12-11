# Glossary

- **Apartment model** - `data/measurements.json` resolved into world-space geometry: vertex points, wall axes and solid runs between openings, soffit boxes, room polygons and bounds. Lives in `src/apartment-model.ts`; rendering, walk collision, overlays and validation all read geometry through it.
- **Wall run** - a full-height solid stretch of a wall between openings. Rendering cuts runs at every opening; walk collision cuts only at walkable doors.
- **Soffit box** - a soffit footprint extruded from its underside up to its room's ceiling.
- **View mode** - the single active view: `3d` (orbit perspective), `2d` (floor plan) or `walk` (eye-level walkthrough) or `dollhouse` (orbit view with walls cut at `CUT_HEIGHT`, 1 m, and no ceiling, soffits or opening fills). `src/view-mode.ts` derives what each view shows from the user's layer choices: walking forces the ceiling on and hides labels and measurements; the plan draws low walls with no ceiling, soffits or fixtures.
- **Twin contract** - the only interface between the 3D scene and the UI for the smart-home twin: `TwinState` and `TwinEvent` in `src/twin-contract.ts`. `reduceTwin` applies events and throws on invalid ones; agents send them through `window.apartment.send`.
- **Mode** - `live` (the twin: cutaway, devices, moods) or `edit` (the structure editor). Separate from the view mode.
- **Device** - a simulated smart-home device (light, speaker, TV, blinds) whose state lives in the twin contract. Records live in `data/devices.json` (positions `estimated`; blinds reference the openings they cover) and are checked by `src/devices.ts`; a real bridge would send the same `SET_DEVICE` events.
- **Mood** - a named preset (reading, work, movie, evening) that sets devices and a camera focus in one event; later device changes keep the mood. Moods are data in `data/moods.json` (checked by `src/moods.ts`) and also set the twin's `ambient` fill level and **palette** (`sky` background, `fill` light colour; grid lines derive from the sky).
- **validateMeasurements** - the one pure judgement of a Space (`src/validate-measurements.ts`): blocking errors (geometry invariants, heights, provenance status) and warnings (devices over missing openings or in missing rooms, a flat past its original outline, area drift from the printed 41.64 m2, edited values without a source, unreachable rooms, devices outside their room). Used by `npm run validate`, the editor and the save middleware (ADR 0004).

**Editor state**: the draft Space and the single selection in Edit mode (`src/editor-state.ts`). The draft is a copy; the shipped `measurements.json` changes only through Save.
**Selection**: at most one vertex, wall, opening, room or soffit, picked on the plan in ADR 0002's hover priority; Esc clears it.
**Structure operation**: a pure edit from `src/structure-ops.ts` (draw or delete a wall, add or delete a door or window). The editor settles the result and always lands it (ADR 0007).
**Room split / merge**: a wall that completes a chain between two points of a room's outline splits it into two authored rooms, the larger keeping its identity; deleting the only wall between two rooms merges them.
**Design**: a proposed interior in `data/designs/<id>.json` (ADR 0006). It has placements, a palette, a palette and ambient level per mood, a status (`proposed`, `kept`, `rejected` or `chosen`) and notes.
**Furniture catalogue**: `data/furniture.json`, generic real-size pieces with tags (`multifunctional`, `storage`, `fold-away`) and the uses they meet. Designs place only catalogue items.
**Program**: `data/program.json`, the uses each room must (required) or may (optional) hold for the couple. A use is met by catalogue items that list it.
**Placement**: one catalogue item in a Design: room id, world [x, z] position, rotation in degrees, optional focal flag.
**Design check**: `checkDesign` in `src/design-check.ts`. On a 5 cm grid it applies ADR 0006's hard rules (fit, openings, devices, circulation, program) and builds the scorecard. Pieces whose room is gone or no longer holds them are **stale**.
**Design mode**: the third mode, next to Live and Edit (ADR 0006). It shows the Design gallery, the previewed Design's verdict and scorecard, and a side-by-side compare pane. With the dev server it can also keep, reject, choose, add notes and mix (`src/design-actions.ts`).
**Wall-mounted piece**: a catalogue item with a `mount` height (bottom above the floor, in metres). It must hang with its back against a wall. It may pass over or under fixtures and furniture that don't overlap its height, it leaves the floor below free for walking, and it is reached from up to 0.6 m in front, for example across a counter.
**Rug**: a catalogue item with `rug: true`. It only has to lie within its room: furniture stands on it, people walk over it, and the checker and Move ignore it otherwise.
**Hanging piece**: a catalogue item with `hangs: true` and a `mount` height, such as a pendant lamp. It hangs from the ceiling, so it needs no wall behind it and no path in front of it, but still clears what stands below.
**Soft surface**: a seat or mattress (`surfaceHeight` below the piece's top). It carries only soft pieces (`soft`), such as cushions and throws, so a lamp is never put on a bed.
**Feature wall**: a wall a layout names in `featureWalls`, drawn in textured plaster a shade darker than the layout's wall colour. It belongs to the layout, not the Space, and colours both faces of the wall.
**Layout scores**: four practicality scores from the checker; they never reject a Design (ADR 0006 amendment).
- Zoning: whether a piece stands inside another zone's box.
- Free floor: the share of floor covered by open circles 0.6 m wide.
- Paths: walking detour from the entrance to each zone.
- Orientation: desks side-lit, the sofa not backing onto the entrance, the bed seeing its door.
**Plan frame**: the part of the Space the plan editor shows (`src/plan-frame.ts`), in metres. It follows the whole flat until the owner zooms, pans or focuses a room; a focused room is also framed in the 3D preview.
**Settle**: the repair after every edit (`src/settle.ts`): coinciding corners merge, and openings, wall heights and soffits are refitted. It reports its changes; what it cannot fix stays in the draft as a validation error.
**Open edge**: a stretch of room outline or perimeter without a wall, such as the one between living room and kitchen.
**Kept draft**: the unsaved draft in the browser's storage (`src/draft-store.ts`), restored on the next visit.
**Partial wall**: a wall with a loose end inside a room. It divides nothing until another wall, or dragging its end onto a wall, completes the chain.
**Alignment guide**: a line on the plan where the item being moved shares an edge or centre with something else in its room (`src/alignment.ts`). An item also stands flush against what is beside it.
**Lock**: keeps an item from being changed by mistake (ADR 0008, `src/locks.ts`). Structure and fixtures share the **structure lock**, on by default, with exceptions per item; each piece of furniture has its own. A corner is locked while one of its walls is.
**Edit menu**: the right-click menu of an item, the same in the plan and in 3D. `src/edit-menu.ts` lists the actions per item; the editor runs them.
**My layout**: the owner's hand-made Design (`my-layout`, then `my-layout-2`). The first furniture edit copies the Design in view into it; Save makes it the chosen Design. Its broken Design rules are warnings (ADR 0007).
**Make way**: after a Space edit, each piece it hit moves to the nearest free spot that keeps doors clear (`src/auto-move.ts`), in the same undo step. With no spot it stays and is marked. Fixtures never move.
**Stretch**: part of a wall, marked with the Push/pull tool and pushed sideways into a niche or built-out (`pushWall`). Doors and windows on it move along; short walls close its ends.
**Theme**: the look of the interface: Auto (follows the system), Light or Dark (`src/theme.ts`). Not a mood: a mood sets the twin's light and sky, and text over the 3D view follows that sky.
**Height of a piece**: metres from the floor to its underside (`heightOf`): where the owner put it, else the catalogue's `mount`, else 0.
**Furniture model**: how a catalogue item is drawn, built from plain parts at its real size (`src/furniture-parts.ts`). Legs, handles and boards keep their size when a piece is resized.
**Proposed addition**: a fitted catalogue item, such as a mirror or a cabinet, that the flat does not have today (`proposed`). Edit marks it apart from the existing fixtures.
**Fixture front**: the side a fixture is used from. It is worked out from the walls around it (`fixtureFront`), not measured.
**Front walls**: the walls between the orbiting camera and the rooms (`src/cutaway.ts`). The 3D view lowers them to a stub.
**Standing run**: a stretch of wall furniture can stand against, with its length and free height (`src/room-shape.ts`). Unlike a wall run it belongs to one room, and fixtures, doors, low windows and soffits shorten it.
**Walkway**: floor kept free: the 0.75 m way from the entrance to every room, door swings, and 0.60 m in front of fixtures.
**Zone**: part of a room's floor for one activity (entry, work, lounge, dining, sleep), worked out from the walls, openings, TV and room program. Never drawn by hand.
**Layout generator**: plans furniture for a room or the whole flat (ADR 0009, `src/generate.ts`). It meets **needs** in the owner's order, essentials first, and keeps locked pieces where they are.
**Suggested layout**: one option from the generator, with its plan, scores and the needs it could not meet. Using it is one undo step into My layout.
**Style**: colours and materials for a whole layout: Scandinavian, Japandi or mid-century (`src/styles.ts`). Changing it moves nothing.
**Surface**: something small things can stand on (`src/stacking.ts`): a catalogue item marked `surface`, or a low counter, cabinet or washer. Items marked `stacks` rest on the surface under their middle (`on`), take their height from its top and go where it goes.
**Custom piece**: a placement with its own `size` instead of its catalogue item's.
