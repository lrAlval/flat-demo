import { useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import type { ApartmentModel } from './apartment-model';

type Container = RefObject<HTMLDivElement | null>;
const bounds = (model: ApartmentModel, room: ApartmentModel['measurements']['rooms'][number]) => {
  const { width, depth } = model.roomBounds(room);
  return `${width.toFixed(2)} × ${depth.toFixed(2)}`;
};

// Keep labels in the application's single React DOM root. Drei Html creates
// separate roots whose teardown can race React 19 commits when layers change.
export function RoomOverlays({ model, container, labels, dimensions }: { model: ApartmentModel; container: Container; labels: boolean; dimensions: boolean }) {
  return <div ref={container} className="room-overlays">
    {model.measurements.rooms.map(room => <div key={room.id} className="room-overlay">
      <div className="room-label" hidden={!labels}>{room.name}</div>
      <div className="dimension" hidden={!dimensions}>~{bounds(model, room)} m<br/>estimated bounds</div>
    </div>)}
  </div>;
}

export function ProjectRoomOverlays({ model, container, plan }: { model: ApartmentModel; container: Container; plan: boolean }) {
  const point = useRef(new Vector3());
  useFrame(({ camera, size }) => {
    if (!container.current) return;
    const { rooms } = model.measurements;
    for (let i = 0; i < rooms.length; i++) {
      const node = container.current.children[i] as HTMLElement | undefined;
      if (!node) continue; // the overlays render in another root and may lag an edit by a frame
      const [x, z] = rooms[i].label;
      point.current.set(x, plan ? 0.15 : 0.2, z).project(camera);
      node.style.transform = `translate3d(${(point.current.x + 1) * size.width / 2}px,${(1 - point.current.y) * size.height / 2}px,0) translate(-50%,-50%)`;
      node.style.visibility = point.current.z >= -1 && point.current.z <= 1 ? 'visible' : 'hidden';
    }
  });
  return null;
}
