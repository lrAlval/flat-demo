import { useEffect, useRef, type RefObject } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { MAX_SNAP, type Selection } from './editor-state';
import { SNAP_PIXELS } from './plan-snap';

type Item = NonNullable<Selection>;
/** Along the floor, or straight up and down. */
type Way = 'floor' | 'up';
export type Grab = (item: Item, e: ThreeEvent<PointerEvent>, way: Way) => void;
export type SceneMove = { item: Item; /** Metres along x, y and z since the press. */ by: [number, number, number]; snap: number; free: boolean };
/** A press moves an item only once the pointer has travelled this far, in pixels, so a click never edits. */
const HOLD_PIXELS = 3;
const UP = new THREE.Vector3(0, 1, 0);

/** Drags an item through the 3D view once `grab` is called with the press on it. The camera holds still meanwhile. */
export function SceneDrag({ grab, onMove, onDrop }: { grab: RefObject<Grab | null>; onMove(move: SceneMove): void; onDrop(): void }) {
  const { camera, gl, controls } = useThree(), latest = useRef({ onMove, onDrop }), stop = useRef<(() => void) | null>(null);
  latest.current = { onMove, onDrop };
  useEffect(() => {
    grab.current = (item, e, way) => {
      stop.current?.();
      const orbit = controls as unknown as { enabled: boolean } | null, from = e.point.clone(), { clientX, clientY, pointerId } = e.nativeEvent;
      // The pointer is followed on a plane through the grabbed point: level for the floor, upright and facing the camera for height.
      const normal = way === 'floor' ? UP : camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, from), ray = new THREE.Raycaster(), at = new THREE.Vector3();
      const fov = (camera as THREE.PerspectiveCamera).fov * Math.PI / 180, pixel = 2 * camera.position.distanceTo(from) * Math.tan(fov / 2) / gl.domElement.clientHeight;
      let held = true;
      if (orbit) orbit.enabled = false;
      const move = (p: PointerEvent) => {
        if (p.pointerId !== pointerId || (held && Math.hypot(p.clientX - clientX, p.clientY - clientY) < HOLD_PIXELS)) return;
        held = false;
        const r = gl.domElement.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2((p.clientX - r.left) / r.width * 2 - 1, 1 - (p.clientY - r.top) / r.height * 2), camera);
        if (!ray.ray.intersectPlane(plane, at)) return; // pointing above the horizon
        const by = at.clone().sub(from);
        latest.current.onMove({ item, by: way === 'floor' ? [by.x, 0, by.z] : [0, by.y, 0], snap: Math.min(MAX_SNAP, SNAP_PIXELS * pixel), free: p.altKey });
      };
      const end = () => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
        if (orbit) orbit.enabled = true;
        stop.current = null;
        if (!held) latest.current.onDrop();
      };
      addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
      stop.current = end;
    };
    return () => { stop.current?.(); grab.current = null; };
  }, [camera, gl, controls, grab]);
  return null;
}

/** An arrow over the selected piece: drag it to raise or lower the piece. It shows through walls. */
export function RaiseHandle({ at, onGrab }: { at: [number, number, number]; onGrab(e: ThreeEvent<PointerEvent>): void }) {
  const material = <meshBasicMaterial color="#e0961f" depthTest={false} transparent />;
  return <group name="raise-handle" position={at} onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); onGrab(e); }} onClick={e => e.stopPropagation()}>
    <mesh position={[0, .2, 0]} renderOrder={2}><coneGeometry args={[.1, .18, 16]} />{material}</mesh>
    <mesh position={[0, .05, 0]} rotation={[Math.PI, 0, 0]} renderOrder={2}><coneGeometry args={[.1, .1, 16]} />{material}</mesh>
  </group>;
}
