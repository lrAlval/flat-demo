import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { useMachine } from '@xstate/react';
import './style.css';
import { apartment, createApartmentModel, type Measurements, type XZ } from './apartment-model';
import { AutomationBridge } from './automation';
import { checkDesign } from './design-check';
import { mixDesigns, setStatus, type MixRecipe } from './design-actions';
import { designs as bundledDesigns } from './design-files';
import { DesignPanel } from './design-panel';
import type { Design, DesignStatus } from './designs';
import { ComparePane, DesignScene } from './design-scene';
import { moods } from './moods';
import { ContextMenu } from './context-menu';
import { menuFor, type EditAction, type MenuTarget } from './edit-menu';
import { EditPanel } from './edit-panel';
import { keepDraft, keptDraft } from './draft-store';
import { editField, initialEditor, isDirty, MAX_SNAP, newProblems, reduceEditor } from './editor-state';
import { saveDesign, saveSpace } from './save-client';
import { centreOf, frameAround } from './plan-frame';
import { snapPoint } from './plan-snap';
import { PlanView, type PlanHandle, type Tool, type ToolTarget } from './plan-view';
import { removals, settle } from './settle';
import { addOpening, closeRooms, drawWall, deleteOpening, deleteSoffit, deleteVertex, deleteWall, splitWallAt } from './structure-ops';
import { validateMeasurements } from './validate-measurements';
import { devices } from './devices';
import { DevicesScene, MoodLighting } from './devices-scene';
import { TwinOverlay } from './twin-overlay';
import { CameraRig, type CaptureOverview } from './camera-rig';
import { RoomOverlays, ProjectRoomOverlays } from './room-overlays';
import { ApartmentScene } from './scene';
import { Sidebar } from './sidebar';
import { DEFAULT_PALETTE, initialTwin, reduceTwin } from './twin-contract';
import { closeUpPose, viewMachine, viewOf, visibility, type Layers, type Pose } from './view-mode';
import { newWalkInput, WalkPanel } from './walkthrough';

const TOOLS: [Tool, string, string][] = [['select', 'V', 'Select'], ['wall', 'W', 'Wall'], ['door', 'D', 'Door'], ['window', 'N', 'Window']];
const TOOL_KEYS = Object.fromEntries(TOOLS.map(([t, key]) => [key.toLowerCase(), t])) as Record<string, Tool>;
const HEADINGS = { walk: 'WALK / EYE LEVEL', '2d': 'PLAN / XZ', '3d': 'PERSPECTIVE', dollhouse: 'DOLLHOUSE / CUT 1 M' };
/** The 3D preview's pose over part of the plan: a room, or the whole flat. */
const poseOver = (points: number[][]) => {
  const frame = frameAround(points, 0);
  return closeUpPose(centreOf(frame), Math.max(frame.width, frame.depth));
};

function App() {
  const overlays = useRef<HTMLDivElement>(null);
  const input = useRef(newWalkInput());
  const captureOverview = useRef<CaptureOverview>(null);
  const [snapshot, send] = useMachine(viewMachine);
  const [twin, sendTwin] = useReducer(reduceTwin, undefined, () => initialTwin(devices.states));
  const [layers, setLayers] = useState<Layers>({ ceiling: false, labels: true, measurements: false });
  const [editor, sendEditor] = useReducer(reduceEditor, apartment.measurements,
    data => initialEditor(data, import.meta.env.DEV ? keptDraft(localStorage, data) : null));
  const [preview, setPreview] = useState(true);
  const [saving, setSaving] = useState(false);
  const plan = useRef<PlanHandle>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [editFocus, setEditFocus] = useState<Pose>(() => poseOver(Object.values(editor.draft.vertices)));
  const [tool, setTool] = useState<Tool>('select');
  const [chain, setChain] = useState<XZ | null>(null);
  const validation = useMemo(() => validateMeasurements(editor.draft), [editor.draft]);
  const model = useMemo(() => createApartmentModel(editor.draft), [editor.draft]), dirty = isDirty(editor);
  const flagged = useMemo(() => new Set(validation.errors.map(f => f.id)), [validation]);
  // Live and Design both show the twin; only Edit swaps it for the plan editor.
  const view = viewOf(snapshot), visible = visibility(view, layers), live = twin.mode !== 'edit', designing = twin.mode === 'design';
  const [designs, setDesigns] = useState<Design[]>(bundledDesigns);
  const chosenDesign = designs.find(d => d.status === 'chosen') ?? null;
  const [previewId, setPreviewId] = useState(chosenDesign?.id ?? designs[0]?.id ?? null);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [designNotice, setDesignNotice] = useState<string | null>(null);
  // Live shows the chosen Design, Design mode the previewed one. Both are re-checked against the draft,
  // so structure edits mark pieces stale, never move them.
  const shown = designing ? designs.find(d => d.id === previewId) ?? null : chosenDesign;
  const shownCheck = useMemo(() => live && shown ? checkDesign(shown, { space: editor.draft }) : null, [live, shown, editor.draft]);
  const stale = useMemo(() => new Set(shownCheck?.stale.map(s => s.id)), [shownCheck]);
  const compared = designing && compareId ? designs.find(d => d.id === compareId) ?? null : null;
  /** Save changed Designs (dev only), then show them; a failed save changes nothing. */
  const writeDesigns = async (changed: Design[]) => {
    try {
      for (const d of changed) await saveDesign(d);
      setDesigns(all => [...all.filter(d => !changed.some(c => c.id === d.id)), ...changed]);
      setDesignNotice(null);
      return true;
    } catch (error) { setDesignNotice(`Not saved: ${(error as Error).message}`); return false; }
  };
  const changeStatus = (id: string, status: DesignStatus) => void writeDesigns(setStatus(designs, id, status));
  const mix = async (recipe: MixRecipe) => {
    const { design, check } = mixDesigns(designs, recipe, editor.draft);
    if (!check.ok) return setDesignNotice(`Mix refused: ${[...check.rejections.map(r => r.message), ...check.stale.map(s => `${s.id} ${s.reason}`)].slice(0, 3).join('; ')}`);
    if (await writeDesigns([design])) setPreviewId(design.id);
  };
  /** A mood with the chosen Design's palette and light level; devices and camera stay the mood's own. */
  const moodEvent = (id: string) => {
    const event = moods.moodEvent(id), own = shown?.moods[id];
    return own && event.type === 'APPLY_MOOD' ? { ...event, palette: own.palette, ambient: own.ambient } : event;
  };
  const select = (selection: typeof editor.selection) => sendEditor({ type: 'SELECT', selection });
  /** The 3D preview follows the room the plan is zoomed to. */
  const focusRoom = (id: string | null) => {
    setEditFocus(poseOver(id ? model.polygon(model.room(id).polygon) : Object.values(editor.draft.vertices)));
  };
  const save = async () => {
    if (saving || validation.errors.length || !dirty) return;
    setSaving(true);
    try {
      const draft = editor.draft;
      await saveSpace(draft);
      sendEditor({ type: 'SAVED', draft });
    } catch (error) { notify(`Not saved: ${(error as Error).message}`); } finally { setSaving(false); }
  };
  const notify = (text: string) => sendEditor({ type: 'NOTIFY', notice: { text, undoable: false } });
  /** Land an edit as one undo step: repair it, then say what went, what was refitted and what is still wrong (ADR 0007). */
  const land = (edited: Measurements, from = editor.draft) => {
    const { draft, changes } = settle(edited);
    sendEditor({ type: 'COMMIT', draft, from, notice: [removals(from, draft), ...changes, ...newProblems(from, draft)].filter(Boolean).join('. ') });
  };
  /** Land an operation; one with nothing to do throws, and its message is shown. */
  const apply = (change: () => Measurements) => {
    try { land(change()); return true; } catch (error) { notify((error as Error).message); return false; }
  };
  const edit = (key: string, value: number) => apply(() => editField(editor.draft, editor.selection!, key, value));
  const pickTool = (next: Tool) => { setTool(next); setChain(null); };
  // The Wall tool chains: each wall starts where the last one ended, until one meets a wall or corner, or Esc.
  const useTool = (target: ToolTarget) => {
    if ('from' in target) {
      if (apply(() => drawWall(editor.draft, target.from, target.to))) setChain(target.done ? null : target.to);
    } else if (tool === 'door' || tool === 'window') apply(() => addOpening(editor.draft, target.wall, tool, target.at));
  };
  const remove = (sel = editor.selection) => {
    if (!sel) return;
    if (sel.kind === 'room') return notify('Delete a wall to join two rooms');
    const op = { opening: deleteOpening, wall: deleteWall, soffit: deleteSoffit, vertex: deleteVertex }[sel.kind];
    apply(() => op(editor.draft, sel.id));
  };
  const openMenu = (target: MenuTarget) => { select(target.selection); setMenu(target); };
  const closeMenu = useCallback(() => setMenu(null), []);
  const runAction = (action: EditAction, { selection, at }: MenuTarget) => {
    switch (action) {
      case 'add-door': return void apply(() => addOpening(editor.draft, selection!.id, 'door', at));
      case 'add-window': return void apply(() => addOpening(editor.draft, selection!.id, 'window', at));
      case 'split-wall': return void apply(() => splitWallAt(editor.draft, selection!.id, at));
      case 'start-wall': pickTool('wall'); return setChain(snapPoint(editor.draft, at, { snap: selection?.kind === 'room' ? 0 : MAX_SNAP }).at);
      case 'zoom': return plan.current!.zoomTo(selection);
      case 'fit-flat': return plan.current!.zoomTo(null);
      case 'delete': return remove(selection);
    }
  };
  useEffect(() => {
    if (live) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'escape') { if (chain) setChain(null); else { select(null); pickTool('select'); } }
      else if (k === 'delete' || k === 'backspace') remove();
      else if (k === 'contextmenu' || (k === 'f10' && e.shiftKey)) { e.preventDefault(); plan.current!.openMenu(); }
      else if (!e.ctrlKey && !e.metaKey && TOOL_KEYS[k]) pickTool(TOOL_KEYS[k]);
      else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); sendEditor({ type: e.shiftKey ? 'REDO' : 'UNDO' }); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); sendEditor({ type: 'REDO' }); }
      else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); void save(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    try { keepDraft(localStorage, editor.saved, editor.draft); }
    catch (error) { notify(`This browser cannot keep your draft (${(error as Error).message}). Save before closing.`); }
  }, [editor.saved, editor.draft]);
  return <main className={view === 'walk' ? 'walking' : live ? undefined : 'editing'}>
    {/* Live opens the dollhouse with devices and moods; Edit shows the structure on the plan, without them. */}
    <Sidebar rooms={editor.draft.rooms} mode={twin.mode} view={view} layers={layers}
      onMode={mode => { sendTwin({ type: 'SET_MODE', mode }); send({ type: mode === 'edit' ? 'SELECT_3D' : 'SELECT_DOLLHOUSE' }); }}
      onSelect={next => send({ type: next === '2d' ? 'SELECT_2D' : next === 'dollhouse' ? 'SELECT_DOLLHOUSE' : 'SELECT_3D' })}
      onWalk={() => send({ type: 'ENTER_WALK', overview: captureOverview.current?.() })}
      onLayer={(layer, on) => setLayers(current => ({ ...current, [layer]: on }))}>
      {designing
        ? <DesignPanel designs={designs} previewId={previewId} compareId={compareId} check={shownCheck} writable={import.meta.env.DEV} notice={designNotice}
          onPreview={setPreviewId} onCompare={setCompareId} onStatus={changeStatus} onMix={recipe => void mix(recipe)}
          onNotes={(id, notes) => void writeDesigns([{ ...designs.find(d => d.id === id)!, notes }])} />
        : <EditPanel draft={editor.draft} selection={editor.selection} validation={validation} onSelect={select} onEdit={edit}
          history={{ canUndo: editor.past.length > 0, canRedo: editor.future.length > 0, dirty, saving,
            onUndo: () => sendEditor({ type: 'UNDO' }), onRedo: () => sendEditor({ type: 'REDO' }), onSave: () => void save() }} />}
    </Sidebar>
    {!live && <section className="plan-pane" aria-label="Plan editor">
      <div className="plan-toolbar"><b>PLAN / EDIT</b>
        <div className="tools" role="group" aria-label="Tools">{TOOLS.map(([t, key, label]) =>
          <button key={t} aria-pressed={tool === t} onClick={() => pickTool(t)}>{label} <kbd>{key}</kbd></button>)}</div><button aria-pressed={preview} onClick={() => setPreview(p => !p)}>3D preview</button></div>
      <PlanView ref={plan} onMenu={openMenu} draft={editor.draft} selection={editor.selection} flagged={flagged} onSelect={select} tool={tool} chain={chain} onChain={setChain} onTool={useTool}
        onDraft={draft => sendEditor({ type: 'SET_DRAFT', draft })} onCommit={(draft, from, moved) => land(closeRooms(from, draft, moved), from)} onFocusRoom={focusRoom} />
      {editor.notice && <div className="plan-notice" role="alert"><span>{editor.notice.text}</span>
        {editor.notice.undoable && <button onClick={() => sendEditor({ type: 'UNDO' })}>Undo</button>}
        <button onClick={() => sendEditor({ type: 'NOTIFY', notice: null })} aria-label="Dismiss">×</button></div>}
    </section>}
    {menu && !live && <ContextMenu key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} label="Edit" items={menuFor(menu.selection)} onPick={action => runAction(action, menu)} onClose={closeMenu} />}
    {compared && <ComparePane design={compared} model={model} />}
    <section className={'viewport' + (!live && !preview ? ' collapsed' : '')} aria-label="Interactive apartment model">
      <div className="view-heading"><span>DPTO 309–2009 · 2209 · 2309 · 2509</span><b>{HEADINGS[view]}</b>{dirty && <b className="unsaved">Unsaved changes</b>}</div>
      <Canvas dpr={[1, 2]} onPointerMissed={() => twin.selected && sendTwin({ type: 'SELECT_DEVICE', id: null })}>
        <MoodLighting ambient={live ? twin.ambient : 1} palette={live ? twin.palette : DEFAULT_PALETTE} grid={visible.grid} />
        <CameraRig model={model} view={view} overview={snapshot.context.overview} walkResets={snapshot.context.walkResets} input={input} capture={captureOverview} focus={live ? twin.focus : editFocus} />
        <ProjectRoomOverlays model={model} container={overlays} plan={view === '2d'} />
        <AutomationBridge view={view} layers={visible.layers} twin={twin} sendTwin={sendTwin} />
        <ApartmentScene model={model} visible={visible} finish={live && shown ? shown.palette : null} selected={live ? null : editor.selection} picking={live ? undefined : { onPick: select, onMenu: openMenu }} />
        {live && shown && <DesignScene design={shown} stale={stale} />}
        {live && <DevicesScene model={model} states={twin.devices} blinds={visible.openingFills} onPick={id => sendTwin({ type: 'SELECT_DEVICE', id })} />}
      </Canvas>
      <RoomOverlays model={model} container={overlays} labels={visible.layers.labels} dimensions={visible.layers.measurements} />
      {view !== 'walk' && live && <TwinOverlay twin={twin} send={sendTwin} moodEvent={moodEvent} />}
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
