import { createContext, useContext, useMemo, useState } from 'react';
import { Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { apartment, polygonContains, type ApartmentModel, type Opening, type Soffit, type Wall } from './apartment-model';
import type { ThreeEvent } from '@react-three/fiber';
import { frontWalls } from './cutaway';
import { floorFinish, wallFinish } from './floor-finish';
import { fixtureParts } from './fixture-parts';
import { PartsModel } from './furniture-model';
import type { MenuTarget } from './edit-menu';
import type { ItemKind, Selection } from './editor-state';
import { STUB_HEIGHT, type visibility } from './view-mode';

type Vec3 = [number, number, number];
const { frameWidth, frameDepth } = apartment.measurements.defaults;
// The model being drawn: the shipped Space, or the editor's draft (ADR 0005).
const Model = createContext<ApartmentModel>(apartment);
const FRAME_COLOR = '#608e99';
export const SELECTED = '#2c6fd6';

/** The Apartment model drawn as meshes, filtered by what the current view mode shows. */
/** How the editor hears about items in the 3D view: clicked, or right-clicked for a menu. */
export type Picking = { onPick(selection: Selection): void; onMenu(target: MenuTarget): void; /** The left button went down on this item, which may start a drag. */ onGrab(item: NonNullable<Selection>, e: ThreeEvent<PointerEvent>): void } | undefined;
type ItemEvents = { onClick(e: ThreeEvent<MouseEvent>): void; onPointerDown(e: ThreeEvent<PointerEvent>): void } | undefined;
/** A press that travels further than this, in pixels, moves the camera and is not a click. */
const CLICK_PIXELS = 6;

/** In Edit, a click on an item selects it, a drag may move it, and a right-click opens its menu; other drags orbit and pan. */
export const picker = (picking: Picking, kind: ItemKind, id: string): ItemEvents => picking && {
  onClick: e => {
    if (e.delta > CLICK_PIXELS) return;
    e.stopPropagation();
    picking.onPick({ kind, id });
  },
  // Platforms disagree on whether `contextmenu` fires on press or release, so a right-click is told from a pan here.
  onPointerDown: e => {
    e.stopPropagation(); // what stands behind this item is not pressed
    if (e.button === 0) return picking.onGrab({ kind, id }, e);
    if (e.button !== 2) return;
    const { clientX: x, clientY: y } = e.nativeEvent, at: [number, number] = [e.point.x, e.point.z];
    addEventListener('pointerup', up => { if (Math.hypot(up.clientX - x, up.clientY - y) <= CLICK_PIXELS) picking.onMenu({ selection: { kind, id }, at, x, y }); }, { once: true });
  },
};

/** Floor and wall colours from a Design (ADR 0006); without one, rooms keep their plan colours. */
export type Finish = { floor: string; walls: string; /** Feature walls, in textured plaster. */ feature?: string[] } | null;

type SceneProps = { visible: ReturnType<typeof visibility>; selected?: Selection; picking?: Picking; finish?: Finish; /** The room the camera went to. */ focus?: string | null; /** A room was double-clicked. */ onFocus?(room: string): void };

export function ApartmentScene({ model = apartment, ...props }: { model?: ApartmentModel } & SceneProps) {
  return <Model.Provider value={model}><Structure {...props} /></Model.Provider>;
}

/** The walls in front of the rooms as the camera moves, kept as state so that a lowered wall is also out of the pointer's way. */
function useFrontWalls(active: boolean, focus: string | null): string[] {
  const apartment = useContext(Model), [front, setFront] = useState('');
  useFrame(({ camera }) => setFront(active ? frontWalls(apartment, [camera.position.x, camera.position.z], focus).join() : ''));
  return useMemo(() => front.split(','), [front]);
}

function Structure({ visible, selected = null, picking, finish = null, focus = null, onFocus }: SceneProps) {
  const apartment = useContext(Model), data = apartment.measurements, front = useFrontWalls(visible.cutaway, focus);
  const is = (kind: string, id: string) => selected?.kind === kind && selected.id === id;
  const outline = apartment.polygon([...data.perimeter, data.perimeter[0]]).map(([x, z]): Vec3 => [x, .015, z]);
  return <group>
    {data.rooms.map(room => <Slab key={room.id} polygon={room.polygon} color={is('room', room.id) ? SELECTED : finish?.floor ?? room.color} map={floorFinish(room.id)} events={{ ...picker(picking, 'room', room.id), onDoubleClick: () => onFocus?.(room.id) }} />)}
    {data.walls.map(wall => ({ wall, lowered: front.includes(wall.id) && !is('wall', wall.id) })).map(({ wall, lowered }) => <WallMesh key={wall.id} wall={wall} top={lowered ? STUB_HEIGHT : visible.wallTop} fills={visible.openingFills && !lowered} selected={is('wall', wall.id)} finish={finish?.walls} feature={!!finish?.feature?.includes(wall.id)} events={picker(picking, 'wall', wall.id)} picking={picking} />)}
    {visible.interior && data.fixtures.map(fixture => <group key={fixture.id} {...picker(picking, 'fixture', fixture.id)}><Fixture fixture={fixture} selected={is('fixture', fixture.id)} /></group>)}
    {visible.soffits && <group name="soffits">{data.soffits.map(soffit => <group key={soffit.id} {...picker(picking, 'soffit', soffit.id)}><SoffitMesh soffit={soffit} selected={is('soffit', soffit.id)} /></group>)}</group>}
    {visible.ceilingMesh && <group name="ceiling">
      {data.rooms.map(room => <Slab key={room.id} polygon={room.polygon} y={room.ceiling.height} color="#faf7ef" />)}
    </group>}
    <Line points={outline} color="#6d756c" lineWidth={1} />
    {selected?.kind === 'vertex' && <VertexMarker id={selected.id} />}
    {selected?.kind === 'opening' && <OpeningMarker id={selected.id} />}
  </group>;
}

function Box({ position, size, color, map }: { position: number[]; size: number[]; color: string; map?: THREE.Texture }) {
  return <mesh position={position as Vec3} castShadow receiveShadow>
    <boxGeometry args={size as Vec3} />
    <meshStandardMaterial color={color} map={map} />
  </mesh>;
}

function Slab({ polygon, y = 0, color, map, events }: { polygon: string[]; y?: number; color: string; map?: THREE.Texture; events?: Partial<NonNullable<ItemEvents>> & { onDoubleClick?(): void } }) {
  const apartment = useContext(Model);
  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    apartment.polygon(polygon).forEach(([x, z], i) => i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z));
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, [polygon, apartment]);
  return <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} castShadow={y > 0} receiveShadow {...events}>
    <meshStandardMaterial color={color} map={map} side={THREE.DoubleSide} />
  </mesh>;
}

function SoffitMesh({ soffit, selected }: { soffit: Soffit; selected: boolean }) {
  const apartment = useContext(Model);
  const { min, max } = apartment.soffitBox(soffit);
  return <Box position={min.map((v, i) => (v + max[i]) / 2)} size={min.map((v, i) => max[i] - v)} color={selected ? SELECTED : '#e7e3db'} />;
}

/** A post through a selected vertex, full ceiling height. */
function VertexMarker({ id }: { id: string }) {
  const apartment = useContext(Model);
  const [x, z] = apartment.point(id);
  return <mesh name="selected-vertex" position={[x, 1.2, z]}>
    <cylinderGeometry args={[.06, .06, 2.4, 12]} />
    <meshStandardMaterial color={SELECTED} />
  </mesh>;
}

/** A translucent box filling a selected opening, so it reads in 3D whatever its fill. */
function OpeningMarker({ id }: { id: string }) {
  const apartment = useContext(Model), data = apartment.measurements;
  const o = data.openings.find(o => o.id === id)!, wall = data.walls.find(w => w.id === o.wall)!, axis = apartment.wallAxis(wall);
  return <group position={[axis.a[0], 0, axis.a[1]]} rotation={[0, -axis.angle, 0]}>
    <mesh position={[o.offset + o.width / 2, o.sill + o.height / 2, 0]}>
      <boxGeometry args={[o.width, o.height, wall.thickness + .04]} />
      <meshStandardMaterial color={SELECTED} transparent opacity={.45} />
    </mesh>
  </group>;
}

function Fixture({ fixture, selected }: { fixture: ApartmentModel['measurements']['fixtures'][number]; selected: boolean }) {
  const apartment = useContext(Model), { parts, turn } = useMemo(() => fixtureParts(fixture, apartment), [fixture, apartment]);
  const { position: [x, y, z], size: [, h] } = fixture;
  return <group position={[x, y - h / 2, z]} rotation={[0, turn, 0]}><PartsModel parts={parts} colours={{ main: '#e6e2d8', fabric: '#e6e2d8', tint: selected ? SELECTED : undefined }} /></group>;
}

/** A wall in its own frame: x runs along the wall from vertex a, y is up. */
function WallMesh({ wall, top: cut, fills, selected, finish, feature, events, picking }: { wall: Wall; top: number | null; fills: boolean; selected: boolean; finish?: string; feature: boolean; events?: ItemEvents; picking?: Picking }) {
  const apartment = useContext(Model), axis = apartment.wallAxis(wall);
  const top = cut ?? wall.height;
  const plain = finish ?? (wall.id.startsWith('exterior') ? '#e7e3db' : '#f6f2eb');
  const color = selected ? SELECTED : feature ? '#' + new THREE.Color(plain).lerp(new THREE.Color('#000000'), .25).getHexString() : plain, map = feature && !selected ? wallFinish() : undefined;
  const block = (key: string, start: number, end: number, bottom: number, height: number) =>
    end - start < .001 || height - bottom < .001 ? null
      : <Box key={key} position={[(start + end) / 2, (height + bottom) / 2, 0]} size={[end - start, height - bottom, wall.thickness]} color={color} map={map} />;
  return <group name={`wall-${wall.id}`} position={[axis.a[0], 0, axis.a[1]]} rotation={[0, -axis.angle, 0]} {...events}>
    {apartment.wallRuns(wall).map(run => block('run' + run.start, run.start, run.end, 0, top))}
    {apartment.openingsOf(wall).map(o => <group key={o.id}>
      {block('below', o.offset, o.offset + o.width, 0, Math.min(top, o.sill))}
      {block('above', o.offset, o.offset + o.width, o.sill + o.height, top)}
      {fills && <group {...picker(picking, 'opening', o.id)}><OpeningFill opening={o} wall={wall} /></group>}
    </group>)}
  </group>;
}

/** What fills an opening: a frame with glass for windows and glazed doors, or a cased doorway with its leaf. */
function OpeningFill({ opening: o, wall }: { opening: Opening; wall: Wall }) {
  const apartment = useContext(Model), glazed = apartment.openingsOf(wall).some(other => other.type === 'window');
  if (o.type === 'door' && !glazed) return <Doorway opening={o} wall={wall} />;
  const f = frameWidth, midY = o.sill + o.height / 2;
  return <>
    <group>
      {[o.offset + f / 2, o.offset + o.width - f / 2].map(x => <Box key={x} position={[x, midY, 0]} size={[f, o.height, frameDepth]} color={FRAME_COLOR} />)}
      {[o.sill + f / 2, o.sill + o.height - f / 2].map(y => <Box key={y} position={[o.offset + o.width / 2, y, 0]} size={[o.width, f, frameDepth]} color={FRAME_COLOR} />)}
    </group>
    {o.type === 'window' ? <Glazing opening={o} /> : <SlidingLeaf opening={o} wall={wall} />}
  </>;
}

const DOOR_COLOR = '#b08a62', CASING = .05, LEAF = .04, AJAR = 80 * Math.PI / 180;
/** Which way a door swings is not recorded: it is drawn opening into the second room it connects, and shut when it leads outside. */
function Doorway({ opening: o, wall }: { opening: Opening; wall: Wall }) {
  const apartment = useContext(Model), { angle, at } = apartment.wallAxis(wall), [x, z] = at(o.offset + o.width / 2), deep = wall.thickness + .03;
  const [from, into] = o.connects ?? [], room = apartment.measurements.rooms.find(r => r.id === into);
  const side = room && polygonContains(apartment.polygon(room.polygon), [x - Math.sin(angle) * .3, z + Math.cos(angle) * .3]) ? 1 : -1;
  const wide = o.width - CASING * 2, high = o.height - CASING;
  return <group name={`door-${o.id}`}>
    {[o.offset + CASING / 2, o.offset + o.width - CASING / 2].map(x => <Box key={x} position={[x, o.sill + o.height / 2, 0]} size={[CASING, o.height, deep]} color={DOOR_COLOR} />)}
    <Box position={[o.offset + o.width / 2, o.sill + o.height - CASING / 2, 0]} size={[o.width, CASING, deep]} color={DOOR_COLOR} />
    {/* An opening within one room is a cased passage without a door. */}
    {from !== into && <group position={[o.offset + CASING, o.sill, side * wall.thickness / 2]} rotation={[0, from === 'outside' ? 0 : -side * AJAR, 0]}>
      <Box position={[wide / 2, high / 2, 0]} size={[wide, high, LEAF]} color={DOOR_COLOR} />
      {[-1, 1].map(face => <Box key={face} position={[wide - .09, 1, face * (LEAF / 2 + .025)]} size={[.12, .02, .03]} color="#c9ccca" />)}
    </group>}
  </group>;
}

/** The glazed door, drawn slid open over the glass beside it. */
function SlidingLeaf({ opening: o, wall }: { opening: Opening; wall: Wall }) {
  const apartment = useContext(Model), before = o.offset > apartment.wallAxis(wall).length - o.offset - o.width;
  return <Glazing opening={{ ...o, offset: o.offset + (before ? -1 : 1) * o.width * .85 }} slid />;
}

/** One fixed pane, or overlapping framed sliding panels offset in depth. */
function Glazing({ opening: o, slid = false }: { opening: Opening; slid?: boolean }) {
  const sliding = o.operation === 'sliding', panels = sliding ? o.panels! : 1, f = frameWidth;
  const width = o.width / panels + (panels > 1 ? f / 2 : 0);
  return <group name={sliding ? 'bedroom-sliding-window' : undefined}>
    {Array.from({ length: panels }, (_, i) => {
      const x = o.offset + (panels > 1 ? width / 2 + i * (o.width - width) / (panels - 1) : o.width / 2);
      const z = panels > 1 ? (i - .5) * frameDepth : slid ? frameDepth : 0;
      return <group key={i} position={[x, o.sill + o.height / 2, z]}>
        <mesh>
          <boxGeometry args={[width, o.height, .012]} />
          <meshStandardMaterial color="#a8d1db" transparent opacity={.22} />
        </mesh>
        {(panels > 1 || slid) && [-1, 1].map(side => <Box key={'stile' + side} position={[side * (width - f) / 2, 0, 0]} size={[f, o.height, frameDepth]} color={FRAME_COLOR} />)}
        {(panels > 1 || slid) && [-1, 1].map(side => <Box key={'rail' + side} position={[0, side * (o.height - f) / 2, 0]} size={[width, f, frameDepth]} color={FRAME_COLOR} />)}
      </group>;
    })}
  </group>;
}
