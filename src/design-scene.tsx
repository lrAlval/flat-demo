import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { ApartmentModel } from './apartment-model';
import { catalogue, heightOf, pieceSize, type Design, type Placement } from './designs';
import { MoodLighting } from './devices-scene';
import { FurnitureModel, type Colours } from './furniture-model';
import type { Selection } from './editor-state';
import { ApartmentScene, picker, SELECTED, type Picking } from './scene';
import { materialsOf } from './styles';
import { studyPalette, useTheme } from './theme';
import { DOLLHOUSE_POSE, visibility } from './view-mode';

const STALE = '#c0503a';

/** A Design's furniture, built at its real size (#104) and coloured from its palette: wood in the secondary colour, upholstery and the room's focal piece in the accent. Stale pieces show red. */
export function DesignScene({ design, stale, selected = null, picking }: { design: Design; stale: Set<string>; selected?: Selection; picking?: Picking }) {
  return <group name="design">
    {design.placements.map(p => <Piece key={p.id} placement={p} events={picker(picking, 'piece', p.id)}
      colours={{ main: p.focal ? design.palette.accent : design.palette.secondary, fabric: design.palette.accent, materials: materialsOf(design), tint: selected?.kind === 'piece' && selected.id === p.id ? SELECTED : stale.has(p.id) ? STALE : undefined }} />)}
  </group>;
}

/** One piece in its own frame: width along x, depth along z, front towards +z. */
function Piece({ placement: p, colours, events }: { placement: Placement; colours: Colours; events: ReturnType<typeof picker> }) {
    // Our rotation turns +x towards +z; three.js turns the other way about +y.
  return <group name={`piece-${p.id}`} {...events} position={[p.position[0], heightOf(p, catalogue), p.position[1]]} rotation={[0, -p.rotation * Math.PI / 180, 0]}><FurnitureModel model={catalogue.item(p.item).model} size={pieceSize(p, catalogue)} colours={colours} /></group>;
}

/** A second, read-only view of another Design beside the main one, for side-by-side comparison in Design mode. */
export function ComparePane({ design, model }: { design: Design; model: ApartmentModel }) {
  const { dark } = useTheme(), visible = visibility('dollhouse', { ceiling: false, labels: false, measurements: false });
  return <section className="compare-pane" aria-label={`Compare: ${design.name}`}>
    <div className="view-heading"><span>COMPARE</span><b>{design.name}</b></div>
    <Canvas shadows dpr={[1, 2]} camera={{ position: DOLLHOUSE_POSE.position as [number, number, number], fov: 45 }}>
      <MoodLighting ambient={1} palette={studyPalette(dark)} grid={false} />
      <ApartmentScene model={model} visible={visible} finish={design.palette} />
      <DesignScene design={design} stale={new Set()} />
      <OrbitControls target={DOLLHOUSE_POSE.target as [number, number, number]} makeDefault />
    </Canvas>
  </section>;
}
