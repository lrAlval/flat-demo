import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import type * as THREE from 'three';
import type { ApartmentModel } from './apartment-model';
import { DOLLHOUSE_POSE, PLAN_POSE, type Pose, type View } from './view-mode';
import { EYE_HEIGHT, WALK_START } from './walk-motion';
import { WalkCamera, type WalkInput } from './walkthrough';

/** Reads the live overview pose so the view machine can restore it after walking. */
export type CaptureOverview = () => Pose | undefined;

/** The camera and controls for each view mode: orbit perspective, top-down plan, or eye-level walk. */
export function CameraRig({ model, view, overview, walkResets, input, capture, focus }: {
  model: ApartmentModel; view: View; overview: Pose; walkResets: number; input: RefObject<WalkInput>; capture: RefObject<CaptureOverview | null>; focus: Pose | null;
}) {
  const camera = useRef<THREE.PerspectiveCamera>(null);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  // A mood's focus frames the orbit views; the plan and walk keep their own cameras.
  useEffect(() => {
    if (!focus || !camera.current || !controls.current) return;
    camera.current.position.set(...focus.position);
    controls.current.target.set(...focus.target);
    controls.current.update();
  }, [focus]);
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
    <OrbitControls ref={controls} makeDefault key={view} target={plan ? PLAN_POSE.target : pose.target}
      enableRotate={!plan} minDistance={1.5} maxDistance={30} minZoom={25} maxZoom={180} maxPolarAngle={view === 'dollhouse' ? 1.2 : Math.PI} />
  </>;
}
