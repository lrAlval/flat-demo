# 9. Layout generator

Status: accepted (#109). Amends ADR 0006.

The owner wants furniture suggestions that know how the rooms are shaped and what a couple working from home needs, without an outside service.

## Decision
- **In the app, by rule.** `src/generate.ts` is pure and has no randomness: the same Space, layout and locks give the same options. It runs in a web worker from the plan editor, so only with the dev server.
- **Needs in order.** Essentials come first: bed, sofa facing the TV, two desks, dining for two, bathroom mirror and food storage. Then cooking, clothes and laundry, bathroom, arriving and cleaning. Clear paths are never traded for a piece.
- **Where pieces go.** Candidate places come from the standing runs, surfaces and zones of each room (`src/room-shape.ts`). A few partial layouts are followed at once, and the Design checker (ADR 0006) must find nothing new wrong with a piece for it to stay.
- **Scope.** One room or the whole flat. Locked pieces stay; optionally every current piece stays and only what is missing is added.
- **Options.** Up to three that differ, each from its own idea, such as a desk in each room. An idea the flat has no room for is named with the reason, not shown under a false name. Each option lists what did not fit and why.
- **Applying** one is a single undo step into My layout. Nothing is saved until Save.

## Consequences
- It searches a sample of places, not all of them, so "does not fit" means it found no place.
- New catalogue pieces are suggested only once a need in `NEEDS` names them.
