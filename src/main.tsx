import { useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { useMachine } from '@xstate/react';
import './style.css';
import { AutomationBridge } from './automation';
import { devices } from './devices';
import { DevicesScene, MoodLighting } from './devices-scene';
import { TwinOverlay } from './twin-overlay';
import { CameraRig, type CaptureOverview } from './camera-rig';
import { RoomOverlays, ProjectRoomOverlays } from './room-overlays';
import { ApartmentScene } from './scene';
import { Sidebar } from './sidebar';
import { DEFAULT_PALETTE, initialTwin, reduceTwin } from './twin-contract';
import { viewMachine, viewOf, visibility, type Layers } from './view-mode';
import { newWalkInput, WalkPanel } from './walkthrough';

const HEADINGS = { walk: 'WALK / EYE LEVEL', '2d': 'PLAN / XZ', '3d': 'PERSPECTIVE', dollhouse: 'DOLLHOUSE / CUT 1 M' };

function App() {
  const overlays = useRef<HTMLDivElement>(null);
  const input = useRef(newWalkInput());
  const captureOverview = useRef<CaptureOverview>(null);
  const [snapshot, send] = useMachine(viewMachine);
  const [twin, sendTwin] = useReducer(reduceTwin, undefined, () => initialTwin(devices.states));
  const [layers, setLayers] = useState<Layers>({ ceiling: false, labels: true, measurements: false });
  const view = viewOf(snapshot), visible = visibility(view, layers), live = twin.mode === 'live';
  return <main className={view === 'walk' ? 'walking' : undefined}>
    {/* Live opens the dollhouse with devices and moods; Edit shows the structure on the plan, without them. */}
    <Sidebar mode={twin.mode} view={view} layers={layers}
      onMode={mode => { sendTwin({ type: 'SET_MODE', mode }); send({ type: mode === 'edit' ? 'SELECT_2D' : 'SELECT_DOLLHOUSE' }); }}
      onSelect={next => send({ type: next === '2d' ? 'SELECT_2D' : next === 'dollhouse' ? 'SELECT_DOLLHOUSE' : 'SELECT_3D' })}
      onWalk={() => send({ type: 'ENTER_WALK', overview: captureOverview.current?.() })}
      onLayer={(layer, on) => setLayers(current => ({ ...current, [layer]: on }))} />
    <section className="viewport" aria-label="Interactive apartment model">
      <div className="view-heading"><span>DPTO 309–2009 · 2209 · 2309 · 2509</span><b>{HEADINGS[view]}</b></div>
      <Canvas dpr={[1, 2]} onPointerMissed={() => twin.selected && sendTwin({ type: 'SELECT_DEVICE', id: null })}>
        <MoodLighting ambient={live ? twin.ambient : 1} palette={live ? twin.palette : DEFAULT_PALETTE} grid={visible.grid} />
        <CameraRig view={view} overview={snapshot.context.overview} walkResets={snapshot.context.walkResets} input={input} capture={captureOverview} focus={twin.focus} />
        <ProjectRoomOverlays container={overlays} plan={view === '2d'} />
        <AutomationBridge view={view} layers={visible.layers} twin={twin} sendTwin={sendTwin} />
        <ApartmentScene visible={visible} />
        {live && <DevicesScene states={twin.devices} blinds={visible.openingFills} onPick={id => sendTwin({ type: 'SELECT_DEVICE', id })} />}
      </Canvas>
      <RoomOverlays container={overlays} labels={visible.layers.labels} dimensions={visible.layers.measurements} />
      {view !== 'walk' && live && <TwinOverlay twin={twin} send={sendTwin} />}
      {view === 'walk'
        ? <WalkPanel input={input} onReset={() => send({ type: 'RESET_WALK' })} onExit={() => send({ type: 'EXIT_WALK' })} />
        : <footer>
          <span>{view === '2d' ? 'Drag to pan · Scroll to zoom' : 'Drag to orbit · Right drag to pan · Scroll to zoom'}</span>
          <span>1 unit = 1 metre</span>
        </footer>}
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
