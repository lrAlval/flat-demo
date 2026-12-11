import { polygonContains, type ApartmentModel, type XZ } from './apartment-model.ts';

/**
 * Walls standing between an orbiting camera and the rooms (#106): those around the flat, or around the room in focus,
 * that have their outer side towards the camera. The 3D view lowers them.
 */
export function frontWalls(model: ApartmentModel, camera: XZ, room: string | null): string[] {
  const { perimeter, rooms, walls } = model.measurements, focus = rooms.find(r => r.id === room);
  const outlines = [perimeter, ...(focus ? [focus.polygon] : [])].map(ids => model.polygon(ids)).filter(outline => !polygonContains(outline, camera));
  return walls.filter(wall => {
    const { a, angle, at, length } = model.wallAxis(wall), [x, z] = at(length / 2), normal: XZ = [-Math.sin(angle), Math.cos(angle)];
    const facing = Math.sign((camera[0] - a[0]) * normal[0] + (camera[1] - a[1]) * normal[1]), out = wall.thickness / 2 + .05;
    const inside = (outline: XZ[], side: number) => polygonContains(outline, [x + normal[0] * side * out, z + normal[1] * side * out]);
    return outlines.some(outline => inside(outline, -facing) && !inside(outline, facing));
  }).map(w => w.id);
}
