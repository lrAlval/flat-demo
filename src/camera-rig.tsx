import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import type { ApartmentModel } from './apartment-model';
import { DOLLHOUSE_POSE, PLAN_POSE, type Pose, type View } from './view-mode';
import { EYE_HEIGHT, WALK_START } from './walk-motion';
import { WalkCamera, type WalkInput } from './walkthrough';

/** Reads the live overview pose so the view machine can restore it after walking. */
export type CaptureOverview = () => Pose | undefined;

const GLIDE_SECONDS = .7;
/** A glide of the camera to a pose. `last` is where it left the camera, so that anything else moving it ends the glide. */
type Glide = { from: Pose; to: Pose; time: number; last: THREE.Vector3 };

/** The camera and controls for each view mode: orbit perspective, top-down plan, or eye-level walk. */
export function CameraRig({ model, view, overview, walkResets, input, capture, focus }: {
  model: ApartmentModel; view: View; overview: Pose; walkResets: number; input: RefObject<WalkInput>; capture: RefObject<CaptureOverview | null>; focus: Pose | null;
}) {
  const camera = useRef<THREE.PerspectiveCamera>(null);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const glide = useRef<Glide | null>(null);
  // A mood's focus or a room's frames the orbit views; the plan and walk keep their own cameras.
  useEffect(() => {
    glide.current = null;
    if (!focus || !camera.current || !controls.current) return;
    const { position } = camera.current, { target } = controls.current;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      position.set(...focus.position);
      target.set(...focus.target);
      controls.current.update();
    } else glide.current = { from: { position: position.toArray(), target: target.toArray() }, to: focus, time: 0, last: position.clone() };
  }, [focus]);
  useFrame((_, seconds) => {
    const move = glide.current;
    if (!move || !camera.current || !controls.current) return;
    if (camera.current.position.distanceTo(move.last) > .05) { glide.current = null; return; }
    move.time = Math.min(1, move.time + seconds / GLIDE_SECONDS);
    const eased = 1 - (1 - move.time) ** 3, between = (a: number[], b: number[]) => a.map((n, i) => n + (b[i] - n) * eased) as Pose['position'];
    camera.current.position.set(...between(move.from.position, move.to.position));
    controls.current.target.set(...between(move.from.target, move.to.target));
    controls.current.update();
    move.last.copy(camera.current.position);
    if (move.time === 1) glide.current = null;
  });
  useEffect(() => {
    capture.current = () => view === '3d' && camera.current && controls.current
      ? { position: camera.current.position.toArray(), target: controls.current.target.toArray() } : undefined;
  }, [capture, view]);
  if (view === 'walk') return <>
    <PerspectiveCamera key="walk" makeDefault position={[WALK_START[0], EYE_HEIGHT, WALK_START[1]]} fov={65} near={.04} />
    <WalkCamera model={model} input={input} reset={walkResets} />
  </>;
  const plan = view === '2d', pose = view === 'dollhouse' ? DOLLHOUSE_POSE : overview;
  return <>
    {plan
      ? <OrthographicCamera key="plan" makeDefault position={PLAN_POSE.position} up={[0, 0, -1]} zoom={68} />
      : <PerspectiveCamera key={view} ref={camera} makeDefault position={pose.position} fov={43} />}
    {/* The dollhouse stays above the floor so the cut walls never hide the rooms. */}
    <OrbitControls ref={controls} onStart={() => { glide.current = null; }} makeDefault key={view} target={plan ? PLAN_POSE.target : pose.target}
      enableRotate={!plan} minDistance={1.5} maxDistance={30} minZoom={25} maxZoom={180} maxPolarAngle={view === 'dollhouse' ? 1.2 : Math.PI} />
  </>;
}
