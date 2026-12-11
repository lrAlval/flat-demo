import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import type { ApartmentModel } from './apartment-model';
import { DAYLIGHT_INTENSITY, devices, lightIntensity, openingFrame } from './devices';
import type { Blinds, Device, Light, Palette, Speaker, Tv } from './twin-contract';

type Vec3 = [number, number, number];
const WARM = new THREE.Color('#ffb46b'), COOL = new THREE.Color('#eef3ff');
/** Light color between 1800 K (warm) and 6500 K (cool). */
const kelvinColor = (k: number) => WARM.clone().lerp(COOL, (k - 1800) / (6500 - 1800));

const GRID_NEUTRAL = new THREE.Color('#808080');
/** Grid lines sit a step from the sky toward grey, so they stay quiet on light and dark skies alike. */
const gridLine = (sky: THREE.Color, step: number) => sky.clone().lerp(GRID_NEUTRAL, step);

/** The sun stands west of the flat, so daylight comes in over the balcony and through the windows. */
const MIDDLE: Vec3 = [3.8, 0, 3], SUN: Vec3 = [MIDDLE[0] - 6, 11, MIDDLE[2] - 4.5], REACH = 7;
const sunTarget = new THREE.Object3D();
sunTarget.position.set(...MIDDLE);
sunTarget.updateMatrixWorld();

/** The mood's sky, tinted fill light and floor grid (default palette = the daylight study look). */
export function MoodLighting({ ambient, palette, grid }: { ambient: number; palette: Palette; grid: boolean }) {
  const sky = new THREE.Color(palette.sky);
  return <>
    <color attach="background" args={[sky]} />
    <ambientLight color={palette.fill} intensity={1.4 * ambient} />
    <directionalLight color={palette.fill} position={SUN} target={sunTarget} intensity={2 * ambient} castShadow shadow-mapSize={[2048, 2048]} shadow-normalBias={.03} shadow-radius={4}>
      <orthographicCamera attach="shadow-camera" args={[-REACH, REACH, REACH, -REACH, 1, 30]} />
    </directionalLight>
    {grid && <gridHelper args={[20, 20, gridLine(sky, .24), gridLine(sky, .12)]} position={[4, -.05, 3]} />}
  </>;
}

/** Simulated devices as placeholder primitives, drawn from twin state. Clicking one picks it. */
export function DevicesScene({ model, states, blinds, onPick }: { model: ApartmentModel; states: Record<string, Device>; blinds: boolean; onPick(id: string): void }) {
  // A drag that orbits the camera is not a pick.
  const pick = (id: string) => (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); if (event.delta < 6) onPick(id); };
  return <group name="devices">
    {Object.entries(states).map(([id, device]) => {
      const at = devices.record(id).position as Vec3;
      if (device.kind === 'blinds' && !blinds) return null;
      return <group key={id} name={id} onClick={pick(id)}>{deviceMesh(id, at, device, model)}</group>;
    })}
  </group>;
}

function deviceMesh(id: string, at: Vec3, device: Device, model: ApartmentModel) {
  switch (device.kind) {
    case 'light': return <LightDevice key={id} at={at} light={device} />;
    case 'speaker': return <SpeakerDevice key={id} at={at} speaker={device} />;
    case 'tv': return <TvDevice key={id} at={at} tv={device} />;
    case 'blinds': return <BlindsDevice key={id} model={model} openings={devices.record(id).openings!} blinds={device} />;
  }
}

function LightDevice({ at, light }: { at: Vec3; light: Light }) {
  const color = kelvinColor(light.kelvin), intensity = lightIntensity(light);
  return <group position={at}>
    <pointLight color={color} intensity={intensity} distance={4} decay={2} />
    <mesh>
      <sphereGeometry args={[.07, 16, 12]} />
      <meshStandardMaterial color="#f4efe4" emissive={color} emissiveIntensity={intensity ? 2 : 0} />
    </mesh>
  </group>;
}

function SpeakerDevice({ at, speaker }: { at: Vec3; speaker: Speaker }) {
  return <mesh position={at}>
    <cylinderGeometry args={[.08, .08, .3, 20]} />
    <meshStandardMaterial color="#30332f" emissive="#7fc8a9" emissiveIntensity={speaker.playing ? .2 + speaker.volume : 0} />
  </mesh>;
}

function TvDevice({ at, tv }: { at: Vec3; tv: Tv }) {
  return <group position={at}>
    <mesh><boxGeometry args={[1.2, .7, .05]} /><meshStandardMaterial color="#1d1f1e" /></mesh>
    <mesh position={[0, 0, .03]}>
      <planeGeometry args={[1.12, .62]} />
      <meshStandardMaterial color="#0b0c0c" emissive="#8fb4ff" emissiveIntensity={tv.on ? 1.2 : 0} />
    </mesh>
  </group>;
}

/** A roller blind per opening: down covers the glass, up rolls to the head. Open blinds let daylight in. */
function BlindsDevice({ model, openings, blinds }: { model: ApartmentModel; openings: string[]; blinds: Blinds }) {
  return <>{openings.map(id => {
    const frame = openingFrame(id, model);
    if (!frame) return null;
    const { center: [x, y, z], angle, width, height } = frame;
    const drop = blinds.open ? .12 : height;
    return <group key={id} position={[x, y, z]} rotation={[0, -angle, 0]}>
      <mesh position={[0, (height - drop) / 2, .06]}>
        <boxGeometry args={[width, drop, .015]} />
        <meshStandardMaterial color="#d9d2c4" />
      </mesh>
      {/* shortcut: daylight sits on the wall's +z side, true for the bedroom windows; derive the room side if blinds go elsewhere. */}
      <pointLight position={[0, 0, .6]} color="#eaf2ff" intensity={blinds.open ? DAYLIGHT_INTENSITY : 0} distance={3} decay={2} />
    </group>;
  })}</>;
}
