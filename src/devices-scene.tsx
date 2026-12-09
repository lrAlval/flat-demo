import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { DAYLIGHT_INTENSITY, devices, lightIntensity, openingFrame } from './devices';
import type { Blinds, Device, Light, Speaker, Tv } from './twin-contract';

type Vec3 = [number, number, number];
const WARM = new THREE.Color('#ffb46b'), COOL = new THREE.Color('#eef3ff');
/** Light color between 1800 K (warm) and 6500 K (cool). */
const kelvinColor = (k: number) => WARM.clone().lerp(COOL, (k - 1800) / (6500 - 1800));

const DAY_BACKGROUND = new THREE.Color('#eeede8'), NIGHT_BACKGROUND = new THREE.Color('#15171c');

/** Room-wide fill and sky for the twin's ambient level (1 = the default daylight study look). */
export function MoodLighting({ ambient }: { ambient: number }) {
  return <>
    <color attach="background" args={[NIGHT_BACKGROUND.clone().lerp(DAY_BACKGROUND, ambient)]} />
    <ambientLight intensity={1.4 * ambient} />
    <directionalLight position={[2, 10, 4]} intensity={2 * ambient} />
  </>;
}

/** Simulated devices as placeholder primitives, drawn from twin state. Clicking one picks it. */
export function DevicesScene({ states, blinds, onPick }: { states: Record<string, Device>; blinds: boolean; onPick(id: string): void }) {
  // A drag that orbits the camera is not a pick.
  const pick = (id: string) => (event: ThreeEvent<MouseEvent>) => { event.stopPropagation(); if (event.delta < 6) onPick(id); };
  return <group name="devices">
    {Object.entries(states).map(([id, device]) => {
      const at = devices.record(id).position as Vec3;
      if (device.kind === 'blinds' && !blinds) return null;
      return <group key={id} name={id} onClick={pick(id)}>{deviceMesh(id, at, device)}</group>;
    })}
  </group>;
}

function deviceMesh(id: string, at: Vec3, device: Device) {
  switch (device.kind) {
    case 'light': return <LightDevice key={id} at={at} light={device} />;
    case 'speaker': return <SpeakerDevice key={id} at={at} speaker={device} />;
    case 'tv': return <TvDevice key={id} at={at} tv={device} />;
    case 'blinds': return <BlindsDevice key={id} openings={devices.record(id).openings!} blinds={device} />;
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
function BlindsDevice({ openings, blinds }: { openings: string[]; blinds: Blinds }) {
  return <>{openings.map(id => {
    const { center: [x, y, z], angle, width, height } = openingFrame(id);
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
