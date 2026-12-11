import { assign, setup, type SnapshotFrom } from 'xstate';

// View mode: which view is active, and what each view shows. Pure.
export type View = '3d' | '2d' | 'walk' | 'dollhouse';
export type Layers = { ceiling: boolean; labels: boolean; measurements: boolean };

/** Height in metres the dollhouse view cuts walls at, so every room shows at once. */
export const CUT_HEIGHT = 1;
const PLAN_WALL_HEIGHT = .1;
/** Height the 3D view lowers the walls in front of the rooms to. */
export const STUB_HEIGHT = .1;

export function visibility(view: View, chosen: Layers) {
  const walk = view === 'walk', plan = view === '2d', cut = view === 'dollhouse';
  // Walking forces the ceiling on and hides annotation; the plan never draws a ceiling.
  // The dollhouse never draws a ceiling, soffits or opening fills above its cut.
  const layers = { ceiling: (chosen.ceiling || walk) && !cut, labels: chosen.labels && !walk, measurements: chosen.measurements && !walk };
  return { layers, ceilingMesh: layers.ceiling && !plan, interior: !plan, soffits: !plan && !cut, openingFills: !plan && !cut,
    wallTop: plan ? PLAN_WALL_HEIGHT : cut ? CUT_HEIGHT : null, planWalls: plan, grid: !walk, cutaway: view === '3d' };
}

export type Vec3 = [number, number, number];
export type Pose = { position: Vec3; target: Vec3 };
/** Where each orbit view starts. The walk view starts at WALK_START in walk-motion. */
export const OVERVIEW_POSE: Pose = { position: [11, 10, 13], target: [3.8, 0, 3] };
export const PLAN_POSE: Pose = { position: [3.8, 14, 3], target: [3.8, 0, 3] };
export const DOLLHOUSE_POSE: Pose = { position: [6, 11, 11], target: [3.8, 0, 3] };

/** An orbit pose looking steeply down into part of the Space, for the editor's room focus. */
export function closeUpPose([x, z]: [number, number], extent: number): Pose {
  const away = extent * 2 + 1; // the preview pane is narrow, so a room needs some distance to fit
  return { position: [x + away * .4, away * 1.5, z + away * .8], target: [x, .6, z] };
}

type ViewEvent =
  | { type: 'SELECT_3D' } | { type: 'SELECT_2D' } | { type: 'SELECT_DOLLHOUSE' }
  | { type: 'ENTER_WALK'; overview?: Pose } | { type: 'EXIT_WALK' } | { type: 'RESET_WALK' };

/**
 * Transitions between view modes. Walking remembers which orbit view it was entered from
 * (history state), and entering from the overview keeps that camera pose for the return.
 */
export const viewMachine = setup({
  types: {} as { context: { overview: Pose; walkResets: number }; events: ViewEvent },
}).createMachine({
  id: 'view',
  context: { overview: OVERVIEW_POSE, walkResets: 0 },
  initial: 'orbit',
  on: { SELECT_3D: '.orbit.overview', SELECT_2D: '.orbit.plan', SELECT_DOLLHOUSE: '.orbit.dollhouse' },
  states: {
    orbit: {
      initial: 'overview',
      states: {
        overview: { on: { ENTER_WALK: { target: '#view.walk', actions: assign({ overview: ({ context, event }) => event.overview ?? context.overview }) } } },
        plan: { on: { ENTER_WALK: '#view.walk' } },
        dollhouse: { on: { ENTER_WALK: '#view.walk' } },
        previous: { type: 'history' },
      },
    },
    walk: {
      on: {
        EXIT_WALK: 'orbit.previous',
        RESET_WALK: { actions: assign({ walkResets: ({ context }) => context.walkResets + 1 }) },
      },
    },
  },
});

export const viewOf = (snapshot: SnapshotFrom<typeof viewMachine>): View =>
  snapshot.matches('walk') ? 'walk' : snapshot.matches({ orbit: 'plan' }) ? '2d' : snapshot.matches({ orbit: 'dollhouse' }) ? 'dollhouse' : '3d';
