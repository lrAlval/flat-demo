import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { ApartmentModel } from './apartment-model';
import { catalogue, heightOf, pieceSize, type Design, type Placement } from './designs';
import { MoodLighting } from './devices-scene';
import type { Selection } from './editor-state';
import { ApartmentScene, picker, SELECTED, type Picking } from './scene';
import { studyPalette, useTheme } from './theme';
import { DOLLHOUSE_POSE, visibility } from './view-mode';

type Vec3 = [number, number, number];
const STALE = '#c0503a', LEG = .04, TOP = .04;
const TABLE_USES = ['workstation', 'dining-2', 'coffee-table', 'balcony-table'];

/** A Design's furniture as dimensioned primitives (ADR 0006 v1), coloured from its palette. Stale pieces show red. */
export function DesignScene({ design, stale, selected = null, picking }: { design: Design; stale: Set<string>; selected?: Selection; picking?: Picking }) {
  return <group name="design">
    {design.placements.map(p => <Piece key={p.id} placement={p} events={picker(picking, 'piece', p.id)}
      color={selected?.kind === 'piece' && selected.id === p.id ? SELECTED : stale.has(p.id) ? STALE : p.focal ? design.palette.accent : design.palette.secondary} />)}
  </group>;
}

/** One piece in its own frame: width along x, depth along z, front towards +z. */
function Piece({ placement: p, color, events }: { placement: Placement; color: string; events: ReturnType<typeof picker> }) {
  const item = catalogue.item(p.item), [w, d, h] = pieceSize(p, catalogue);
  const box = (key: string, position: Vec3, size: Vec3, c = color) => <mesh key={key} position={position}>
    <boxGeometry args={size} /><meshStandardMaterial color={c} />
  </mesh>;
  const shape = item.uses.some(u => TABLE_USES.includes(u))
    ? [box('top', [0, h - TOP / 2, 0], [w, TOP, d]),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => box(`leg${sx}${sz}`, [sx * (w / 2 - LEG), (h - TOP) / 2, sz * (d / 2 - LEG)], [LEG, h - TOP, LEG]))]
    : item.uses.includes('seating-2')
      ? [box('seat', [0, h * .25, .05], [w, h * .5, d - .1]), box('back', [0, h / 2, -d / 2 + .1], [w, h, .2]),
        ...[-1, 1].map(s => box(`arm${s}`, [s * (w / 2 - .08), h * .35, 0], [.16, h * .7, d]))]
      : item.uses.includes('bed-double')
        ? [box('base', [0, h * .35, 0], [w, h * .7, d]), box('mattress', [0, h * .85, .05], [w - .04, h * .3, d - .12], '#f4f1ea'),
          box('head', [0, h + .2, -d / 2 + .04], [w, .9, .08])]
        : item.uses.includes('desk-seat') || item.uses.includes('dining-seat')
          ? [box('seat', [0, .45, 0], [w, .05, d]), box('back', [0, (.45 + h) / 2, -d / 2 + .03], [w, h - .45, .05]),
            box('stem', [0, .22, 0], [.05, .44, .05])]
          : [box('body', [0, h / 2, 0], [w, h, d])];
  // Our rotation turns +x towards +z; three.js turns the other way about +y.
  return <group name={`piece-${p.id}`} {...events} position={[p.position[0], heightOf(p, catalogue), p.position[1]]} rotation={[0, -p.rotation * Math.PI / 180, 0]}>{shape}</group>;
}

/** A second, read-only view of another Design beside the main one, for side-by-side comparison in Design mode. */
export function ComparePane({ design, model }: { design: Design; model: ApartmentModel }) {
  const { dark } = useTheme(), visible = visibility('dollhouse', { ceiling: false, labels: false, measurements: false });
  return <section className="compare-pane" aria-label={`Compare: ${design.name}`}>
    <div className="view-heading"><span>COMPARE</span><b>{design.name}</b></div>
    <Canvas dpr={[1, 2]} camera={{ position: DOLLHOUSE_POSE.position as [number, number, number], fov: 45 }}>
      <MoodLighting ambient={1} palette={studyPalette(dark)} grid={false} />
      <ApartmentScene model={model} visible={visible} finish={design.palette} />
      <DesignScene design={design} stale={new Set()} />
      <OrbitControls target={DOLLHOUSE_POSE.target as [number, number, number]} makeDefault />
    </Canvas>
  </section>;
}
