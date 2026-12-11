import * as THREE from 'three';

// Floor patterns (#106), drawn once as near-white textures so the palette's floor colour tints them. One texture covers SIZE metres.
const SIZE = 1.2, PIXELS = 512;
/** Rooms with tiles; every other floor is wood. */
const TILED = new Set(['kitchen', 'bathroom', 'balcony']);

function texture(draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PIXELS;
  draw(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1 / SIZE, 1 / SIZE);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}
const grey = (level: number) => `rgb(${level},${level},${level})`;
/** The same pattern on every load. */
const noise = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

const wood = () => texture(c => {
  const rows = 8, high = PIXELS / rows;
  for (let row = 0; row < rows; row++) {
    const joint = Math.round(noise(row + 1) * PIXELS);
    for (const [i, x] of [joint - PIXELS, joint].entries()) {
      c.fillStyle = grey(222 + Math.round(noise(row * 2 + (i % 2) + 20) * 30));
      c.fillRect(x, row * high, PIXELS, high);
    }
    c.fillStyle = 'rgba(90,60,30,.07)';
    for (let g = 0; g < 7; g++) c.fillRect(0, row * high + noise(row * 9 + g) * high, PIXELS, 1 + noise(g) * 1.5);
    c.fillStyle = grey(168);
    c.fillRect(0, row * high, PIXELS, 1.5);
    c.fillRect(joint, row * high, 1.5, high);
  }
});
const tiles = () => texture(c => {
  const across = 4, side = PIXELS / across, grout = 4;
  c.fillStyle = grey(190);
  c.fillRect(0, 0, PIXELS, PIXELS);
  for (let i = 0; i < across * across; i++) {
    c.fillStyle = grey(240 + Math.round(noise(i + 3) * 12));
    c.fillRect((i % across) * side + grout / 2, Math.floor(i / across) * side + grout / 2, side - grout, side - grout);
  }
});
// Textured plaster for feature walls: soft blotches, so the wall's colour tints it. A box face maps the whole texture.
const plaster = () => {
  const map = texture(c => {
    c.fillStyle = grey(236);
    c.fillRect(0, 0, PIXELS, PIXELS);
    for (let i = 0; i < 900; i++) {
      c.fillStyle = `rgba(${noise(i) > .5 ? '255,255,255' : '0,0,0'},${.05 + noise(i + 7) * .08})`;
      c.beginPath();
      c.arc(noise(i + 1) * PIXELS, noise(i + 2) * PIXELS, 4 + noise(i + 3) * 26, 0, Math.PI * 2);
      c.fill();
    }
  });
  map.repeat.set(3, 1);
  return map;
};
const made: Partial<Record<'wood' | 'tiles' | 'plaster', THREE.Texture>> = {};
export const wallFinish = () => made.plaster ??= plaster();
export const floorFinish = (room: string) => TILED.has(room) ? made.tiles ??= tiles() : made.wood ??= wood();
