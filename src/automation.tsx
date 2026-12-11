import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { apartment } from './apartment-model';
import type { View } from './view-mode';
import { reduceTwin, type TwinEvent, type TwinState } from './twin-contract';
const data = apartment.measurements;

type Collection = 'rooms' | 'walls' | 'openings' | 'soffits' | 'fixtures';
type ViewState = {
  view: View;
  layers: { ceiling: boolean; labels: boolean; measurements: boolean };
  twin: TwinState;
  sendTwin(event: TwinEvent): void;
};

// A small, versioned in-page interface shared by agents and CI. No server needed.
export function AutomationBridge({ sendTwin, ...state }: ViewState) {
  const { gl, scene, camera, controls, invalidate } = useThree();
  const frames = useRef(0);
  useFrame(() => { frames.current++; });

  useEffect(() => {
    const orbit = controls as unknown as { target: THREE.Vector3; update(): void } | undefined;
    const api = {
      version: 1,
      getState: () => {
        let meshes = 0;
        scene.traverse(object => { if (object instanceof THREE.Mesh) meshes++; });
        return {
          ...state,
          rooms: data.rooms.map(({ id, name }) => ({ id, name })),
          walls: data.walls.length,
          openings: data.openings.length,
          labels: document.querySelectorAll('.room-label:not([hidden])').length,
          dimensions: document.querySelectorAll('.dimension:not([hidden])').length,
          render: {
            frames: frames.current,
            calls: gl.info.render.calls,
            triangles: gl.info.render.triangles,
            meshes,
            designPieces: scene.getObjectByName('design')?.children.length ?? 0,
            ceilingMeshes: scene.getObjectByName('ceiling')?.children.length ?? 0,
            ceilingHeights: scene.getObjectByName('ceiling')?.children.map(object => object.position.y) ?? [],
            soffitUndersides: scene.getObjectByName('soffits')?.children.map(object => new THREE.Box3().setFromObject(object).min.y) ?? [],
            wallHeights: Object.fromEntries(data.walls.map(({ id }) => { const wall = scene.getObjectByName(`wall-${id}`); return [id, wall ? new THREE.Box3().setFromObject(wall).max.y : 0]; })),
            pointLightsOn: (() => { let n = 0; scene.traverse(o => { if (o instanceof THREE.PointLight && o.intensity > 0) n++; }); return n; })(),
            contextLost: gl.getContext().isContextLost(),
          },
          camera: { type: camera.type, position: camera.position.toArray(), rotation: camera.rotation.toArray(), target: orbit?.target.toArray(), zoom: camera.zoom },
          viewport: { width: window.innerWidth, height: window.innerHeight },
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      },
      /** Sends a twin contract event; invalid events throw instead of reaching the app. */
      send: (event: TwinEvent) => { reduceTwin(state.twin, event); sendTwin(event); },
      find: (collection: Collection, id: string) => {
        const record = (data[collection] as { id: string }[] | undefined)?.find(r => r.id === id);
        if (!record) throw new Error(`No ${collection} record ${id}`);
        return record;
      },
      /** Viewport pixel of a world point, for agents that click scene objects. */
      project: (point: number[]) => {
        if (point.length !== 3 || !point.every(Number.isFinite)) throw new Error('project requires three finite coordinates');
        const v = new THREE.Vector3(...point as [number, number, number]).project(camera), r = gl.domElement.getBoundingClientRect();
        return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
      },
      setCamera: (position: number[]) => {
        if (state.view !== '3d') throw new Error('Select the 3D view before positioning the camera');
        if (position.length !== 3 || !position.every(Number.isFinite)) throw new Error('Camera requires three finite coordinates');
        if (!orbit) throw new Error('Camera controls are not ready');
        const next = new THREE.Vector3(...position as [number, number, number]);
        if (next.distanceTo(orbit.target) < 0.1) throw new Error('Camera must be separated from its target');
        camera.position.copy(next);
        camera.lookAt(orbit.target);
        orbit.update();
        invalidate();
      },
    };
    window.apartment = api;
    return () => { if (window.apartment === api) delete window.apartment; };
  }, [state.view, state.layers.ceiling, state.layers.labels, state.layers.measurements, state.twin, sendTwin, gl, scene, camera, controls, invalidate]);
  return null;
}

declare global {
  interface Window {
    apartment?: {
      version: number;
      getState(): unknown;
      send(event: TwinEvent): void;
      find(collection: Collection, id: string): unknown;
      project(point: number[]): { x: number; y: number };
      setCamera(position: number[]): void;
    };
  }
}
