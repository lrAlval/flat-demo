import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { pieceSize, catalogue, type FurnitureItem } from './designs';
import { buildModel, type Colours } from './furniture-model';

// Pictures of furniture for the catalogue (#107), drawn from the scene's own models. Browsers allow few WebGL contexts,
// so one offscreen renderer draws every picture and copies it into that picture's canvas.
const SIZE = 220, REST = Math.PI / 6, TURN = 1.4;
let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | undefined;
function openStudio() {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }), scene = new THREE.Scene(), sun = new THREE.DirectionalLight('#ffffff', 2.2);
  renderer.setSize(SIZE, SIZE, false);
  sun.position.set(-3, 6, 5);
  scene.add(new THREE.AmbientLight('#ffffff', 1.5), sun);
  return { renderer, scene, camera: new THREE.PerspectiveCamera(24, 1, .05, 40) };
}

function draw(canvas: HTMLCanvasElement, model: THREE.Object3D, [w, d, h]: readonly number[], turn: number) {
  const { renderer, scene, camera } = studio ??= openStudio(), away = Math.hypot(w, d, h) * 2.55;
  model.rotation.y = turn;
  camera.position.set(0, h / 2 + away * .36, away * .93);
  camera.lookAt(0, h / 2, 0);
  scene.add(model);
  renderer.render(scene, camera);
  scene.remove(model);
  const context = canvas.getContext('2d')!;
  context.clearRect(0, 0, SIZE, SIZE);
  context.drawImage(renderer.domElement, 0, 0);
}

/** A picture of a piece. It turns while `turning`, unless the person asked for less motion. */
export function FurniturePicture({ item, colours: { main, fabric, materials }, turning = false }: { item: FurnitureItem; colours: Colours; turning?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const size = pieceSize({ item: item.id }, catalogue), { model, dispose } = buildModel(item.model, size, { main, fabric, materials }), start = performance.now();
    let frame = 0;
    const show = (now: number) => {
      draw(canvas.current!, model, size, REST + Math.max(0, now - start) / 1000 * TURN);
      frame = requestAnimationFrame(show);
    };
    draw(canvas.current!, model, size, REST);
    if (turning && !matchMedia('(prefers-reduced-motion: reduce)').matches) frame = requestAnimationFrame(show);
    return () => { cancelAnimationFrame(frame); dispose(); };
  }, [item, main, fabric, materials, turning]);
  return <canvas ref={canvas} width={SIZE} height={SIZE} aria-hidden="true" />;
}
