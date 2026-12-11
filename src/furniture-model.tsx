import { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Materials } from './styles';
import { partsOf, type Finish, type ModelKind, type Part } from './furniture-parts';

// Draws the parts of a model (#104). Shapes are shared between pieces: one unit box, cylinder and sphere, scaled.
const BOX = new THREE.BoxGeometry(1, 1, 1), SPHERE = new THREE.SphereGeometry(.5, 16, 12);
const cylinders = new Map<number, THREE.CylinderGeometry>(), rounded = new Map<string, RoundedBoxGeometry>();
function kept<K, G>(cache: Map<K, G>, key: K, make: () => G): G {
  const found = cache.get(key) ?? make();
  cache.set(key, found);
  return found;
}
/** A rounded edge would stretch if scaled, so rounded boxes are kept per size. */
function shapeOf({ shape, size: [w, h, d], round = 0, taper = 1 }: Part): { geometry: THREE.BufferGeometry; scale: [number, number, number] } {
  if (shape === 'sphere') return { geometry: SPHERE, scale: [w, h, d] };
  // A tapered cylinder's widest end is its size, whichever end that is.
  if (shape === 'cylinder') return { geometry: kept(cylinders, taper, () => new THREE.CylinderGeometry(.5 * Math.min(1, taper), .5 / Math.max(1, taper), 1, 24)), scale: [w, h, d] };
  if (!round) return { geometry: BOX, scale: [w, h, d] };
  const radius = Math.min(round, w / 2 - .0005, h / 2 - .0005, d / 2 - .0005), key = [w, h, d, radius].map(n => n.toFixed(4)).join();
  return { geometry: kept(rounded, key, () => new RoundedBoxGeometry(w, h, d, 3, radius)), scale: [1, 1, 1] };
}

type Look = { color?: string; roughness?: number; metalness?: number; opacity?: number; emissive?: string };
// Little metalness: there is no environment to reflect, so true metal would draw black.
const LOOKS: Record<Finish, Look> = {
  main: { roughness: .65 }, panel: { roughness: .55 }, fabric: { roughness: .95 }, linen: { color: '#f2eee5', roughness: .95 }, metal: { color: '#9a9d9b', roughness: .4, metalness: .15 }, dark: { color: '#34383a', roughness: .6 },
  glass: { color: '#9fc0c8', roughness: .1, opacity: .45 }, mirror: { color: '#c9dde3', roughness: .08, metalness: .1 }, leaf: { color: '#5c7f52', roughness: .9 }, glow: { color: '#f3dfb6', roughness: .8, emissive: '#5a4420' }, ceramic: { color: '#f3f2ee', roughness: .25 },
  stone: { color: '#8a857d', roughness: .4 }, hollow: { color: '#b9c4c5', roughness: .3 }, weave: { roughness: 1 },
};
/** The colours of a piece: wood for its body, fabric for what is upholstered, and its style's materials. `tint` paints all of it, to mark it. */
export type Colours = { main: string; fabric: string; materials?: Materials; tint?: string };

export function FurnitureModel({ model, size, colours }: { model: ModelKind; size: readonly [number, number, number]; colours: Colours }) {
  const [w, d, h] = size, parts = useMemo(() => partsOf(model, [w, d, h]), [model, w, d, h]);
  return <PartsModel parts={parts} colours={colours} />;
}

/** The colour a part is drawn in, and the rest of its look. */
function lookOf({ finish }: Part, { main, fabric, materials, tint }: Colours) {
  const { opacity, color: own, ...look } = LOOKS[finish], color = materials && (finish === 'metal' || finish === 'linen') ? materials[finish] : own;
  if (materials && finish === 'main') look.roughness = materials.roughness;
  return { ...look, transparent: opacity !== undefined, opacity: opacity ?? 1, color: tint ?? (finish === 'main' ? main : finish === 'panel' ? lighter(main) : finish === 'fabric' ? fabric : finish === 'weave' ? darker(fabric) : color!) };
}
const lighter = (color: string) => '#' + new THREE.Color(color).lerp(new THREE.Color('#ffffff'), .22).getHexString();
const darker = (color: string) => '#' + new THREE.Color(color).lerp(new THREE.Color('#000000'), .3).getHexString();

/** The same model outside React, for pictures. */
export function buildModel(model: ModelKind, size: readonly number[], colours: Colours) {
  const group = new THREE.Group(), materials: THREE.Material[] = [];
  for (const part of partsOf(model, size)) {
    const { geometry, scale } = shapeOf(part), material = new THREE.MeshStandardMaterial(lookOf(part, colours)), mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(...scale);
    mesh.position.set(...part.at);
    mesh.rotation.set(...part.turn ?? [0, 0, 0]);
    materials.push(material);
    group.add(mesh);
  }
  return { model: group, dispose: () => materials.forEach(m => m.dispose()) };
}

export function PartsModel({ parts, colours }: { parts: Part[]; colours: Colours }) {
  return <>{parts.map((part, i) => {
    const { geometry, scale } = shapeOf(part), look = lookOf(part, colours);
    return <mesh key={i} geometry={geometry} scale={scale} position={part.at} rotation={part.turn} castShadow={!look.transparent} receiveShadow>
      <meshStandardMaterial {...look} />
    </mesh>;
  })}</>;
}
