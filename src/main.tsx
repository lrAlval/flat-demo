import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { useMachine } from '@xstate/react';
import './style.css';
import { apartment, createApartmentModel, type Measurements, type XZ } from './apartment-model';
import { AutomationBridge } from './automation';
import { checkDesign } from './design-check';
import { chooseLayout, mixDesigns, setStatus, type MixRecipe } from './design-actions';
import { designs as bundledDesigns } from './design-files';
import { DesignPanel } from './design-panel';
import { catalogue, heightOf, pieceSize, type Design, type DesignStatus } from './designs';
import { ComparePane, DesignScene } from './design-scene';
import { moods } from './moods';
import { ContextMenu } from './context-menu';
import { CataloguePanel } from './catalogue-panel';
import { GeneratePanel } from './generate-panel';
import type { LayoutOption } from './generate';
import { menuFor, type EditAction, type MenuTarget } from './edit-menu';
import { EditPanel } from './edit-panel';
import { keepDraft, keptDraft } from './draft-store';
import { deleteItem, duplicateItem, editItem, isMovable, movedCorners, moveItem, rotateItem } from './editor-ops';
import { initialEditor, isDirty, MAX_SNAP, reduceEditor, type Snapshot } from './editor-state';
import { landEdit } from './land-edit';
import { isLocked, lockedMessage, lockItem, lockStructure, requireUnlocked, structureLocked } from './locks';
import { addPiece, changePiece, layoutProblems, roomAt } from './layout-ops';
import { saveDesign, saveSpace } from './save-client';
import { centreOf, frameAround } from './plan-frame';
import { snapPoint } from './plan-snap';
import { isTyping } from './use-plan-frame';
import { PlanView, type PlanHandle, type Tool, type ToolTarget } from './plan-view';
import { addOpening, closeRooms, drawWall, pushWall, splitWallAt, stretchBetween, type Stretch } from './structure-ops';
import { readRooms } from './room-shape';
import { settleOn } from './stacking';
import { validateMeasurements } from './validate-measurements';
import { devices } from './devices';
import { DevicesScene, MoodLighting } from './devices-scene';
import { darkSky, TwinOverlay } from './twin-overlay';
import { CameraRig, type CaptureOverview } from './camera-rig';
import { RoomOverlays, ProjectRoomOverlays } from './room-overlays';
import { RaiseHandle, SceneDrag, type Grab, type SceneMove } from './scene-drag';
import { ApartmentScene, type Finish } from './scene';
import { Sidebar } from './sidebar';
import { materialsOf, restyle, toggleFeatureWall } from './styles';
import { studyPalette, useTheme } from './theme';
import { initialTwin, reduceTwin } from './twin-contract';
import { closeUpPose, OVERVIEW_POSE, viewMachine, viewOf, visibility, type Layers, type Pose } from './view-mode';
import { newWalkInput, WalkPanel } from './walkthrough';

const TOOLS: [Tool, string, string][] = [['select', 'V', 'Select'], ['wall', 'W', 'Wall'], ['door', 'D', 'Door'], ['window', 'N', 'Window'], ['push', 'P', 'Push/pull'], ['furniture', 'A', 'Furniture']];
const TOOL_KEYS = Object.fromEntries(TOOLS.map(([t, key]) => [key.toLowerCase(), t])) as Record<string, Tool>;
const HEADINGS = { walk: 'WALK / EYE LEVEL', '2d': 'PLAN / XZ', '3d': 'PERSPECTIVE', dollhouse: 'DOLLHOUSE / CUT 1 M' };
/** The 3D preview's pose over part of the plan: a room, or the whole flat. */
const poseOver = (points: number[][]) => {
  const frame = frameAround(points, 0);
  return closeUpPose(centreOf(frame), Math.max(frame.width, frame.depth));
};

/** How a layout dresses the Space: its floor and wall colours, and its feature walls. */
const finishOf = (layout: Design | null | undefined): Finish => layout ? { ...layout.palette, feature: layout.featureWalls } : null;

function App() {
  const overlays = useRef<HTMLDivElement>(null);
  const input = useRef(newWalkInput());
  const captureOverview = useRef<CaptureOverview>(null);
  const [snapshot, send] = useMachine(viewMachine);
  const [twin, sendTwin] = useReducer(reduceTwin, undefined, () => initialTwin(devices.states));
  const [layers, setLayers] = useState<Layers>({ ceiling: false, labels: true, measurements: false });
  const [designs, setDesigns] = useState<Design[]>(bundledDesigns);
  const chosenDesign = designs.find(d => d.status === 'chosen') ?? null;
  const [editor, sendEditor] = useReducer(reduceEditor, apartment.measurements,
    data => initialEditor(data, chosenDesign, import.meta.env.DEV ? keptDraft(localStorage, data, chosenDesign) : null));
  const now = useMemo<Snapshot>(() => ({ draft: editor.draft, layout: editor.layout }), [editor.draft, editor.layout]);
  const [preview, setPreview] = useState(true), [zoned, setZoned] = useState(false);
  const [saving, setSaving] = useState(false);
  const plan = useRef<PlanHandle>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  /** The furniture list, open at a point: to add a piece there, or to swap `piece` for another. */
  const [furnishing, setFurnishing] = useState<{ at?: XZ; piece?: string } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [editFocus, setEditFocus] = useState<Pose>(() => poseOver(Object.values(editor.draft.vertices)));
  const [tool, setTool] = useState<Tool>('select');
  const [chain, setChain] = useState<XZ | null>(null);
  const [stretch, setStretch] = useState<Stretch | null>(null);
  const validation = useMemo(() => validateMeasurements(editor.draft), [editor.draft]);
  const model = useMemo(() => createApartmentModel(editor.draft), [editor.draft]), dirty = isDirty(editor);
  // Live and Design both show the twin; only Edit swaps it for the plan editor.
  const view = viewOf(snapshot), visible = visibility(view, layers), live = twin.mode !== 'edit', designing = twin.mode === 'design';
  // The furniture check takes a few frames, so it follows a drag instead of holding it up.
  const settled = useDeferredValue(now);
  const problems = useMemo(() => live || !settled.layout ? [] : layoutProblems(settled.layout, settled.draft), [live, settled]);
  const troubled = useMemo(() => new Set(problems.filter(p => p.piece).map(p => p.id)), [problems]);
  const flagged = useMemo(() => new Set([...validation.errors.map(f => f.id), ...validation.warnings.map(f => f.id).filter(id => editor.draft.fixtures.some(f => f.id === id)),
    ...Array.from(troubled, id => `piece:${id}`)]), [validation, troubled, editor.draft]);
  // A mood brings its own sky; without one the theme sets it. Whatever is written over the sky follows the sky.
  const { dark } = useTheme(), palette = live && twin.mood ? twin.palette : studyPalette(dark);
  const [previewId, setPreviewId] = useState(chosenDesign?.id ?? designs[0]?.id ?? null);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [designNotice, setDesignNotice] = useState<string | null>(null);
  // Live shows the chosen Design, or the owner's unsaved layout; Design mode the previewed one. Both are re-checked
  // against the draft, so structure edits mark pieces stale, never move them.
  const shown = designing ? designs.find(d => d.id === previewId) ?? null : editor.layout !== editor.savedLayout ? editor.layout : chosenDesign;
  // Edit furnishes the flat with the Design last seen.
  useEffect(() => { if (live) sendEditor({ type: 'ADOPT_LAYOUT', layout: shown }); }, [live, shown]);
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
    setNear(null);
    setEditFocus(poseOver(id ? model.polygon(model.room(id).polygon) : Object.values(editor.draft.vertices)));
  };
  /** Double-clicking a room in 3D goes to it; again goes back to the whole flat. */
  const [near, setNear] = useState<{ room: string | null; pose: Pose; over: Pose | null } | null>(null);
  const otherFocus = live ? twin.focus : editFocus, close = near?.over === otherFocus ? near : null; // a newer focus wins
  const goToRoom = (id: string) => {
    const room = close?.room === id ? null : id;
    setNear({ room, pose: room ? poseOver(model.polygon(model.room(room).polygon)) : OVERVIEW_POSE, over: otherFocus });
  };
  const save = async () => {
    if (saving || validation.errors.length || !dirty) return;
    setSaving(true);
    try {
      const { draft, saved, layout, savedLayout } = editor;
      if (draft !== saved) { await saveSpace(draft); sendEditor({ type: 'SAVED', draft }); }
      if (layout && layout !== savedLayout) {
        const changed = chooseLayout(designs, layout);
        for (const d of changed) await saveDesign(d);
        setDesigns(all => [...all.filter(d => !changed.some(c => c.id === d.id)), ...changed]);
        setPreviewId(layout.id);
        sendEditor({ type: 'SAVED', layout: changed[0] });
      }
    } catch (error) { notify(`Not saved: ${(error as Error).message}`); } finally { setSaving(false); }
  };
  const notify = (text: string) => sendEditor({ type: 'NOTIFY', notice: { text, undoable: false } });
  const land = (edited: Snapshot, from = now) => {
    const { snapshot, notice } = landEdit(edited, from, designs);
    sendEditor({ type: 'COMMIT', ...snapshot, from, notice });
  };
  /** Put a suggested layout on the plan, in one undo step. */
  const useSuggestion = ({ name, layout, added }: LayoutOption) => {
    const { snapshot } = landEdit({ ...now, layout }, now, designs);
    sendEditor({ type: 'COMMIT', ...snapshot, from: now, notice: `“${name}” is on the plan with ${added.length} new pieces. Save keeps it` });
    return snapshot.layout;
  };
  /** Land an operation; one with nothing to do throws, and its message is shown. */
  const apply = (change: () => Snapshot) => {
    try { land(change()); return true; } catch (error) { notify((error as Error).message); return false; }
  };
  const build = (change: () => Measurements) => apply(() => ({ ...now, draft: change() }));
  /** Build on a wall, unless it is locked. */
  const buildOn = (wall: string, change: () => Measurements) => build(() => { requireUnlocked(now, { kind: 'wall', id: wall }); return change(); });
  const fixed = structureLocked(editor.draft), locked = editor.selection !== null && isLocked(now, editor.selection);
  const raisable = !live && !locked && editor.selection?.kind === 'piece' ? editor.layout?.placements.find(p => p.id === editor.selection!.id) : undefined;
  /** Follows the walls as they move; a drag stays smooth because the zones may lag behind it. */
  const zonedDraft = useDeferredValue(editor.draft), shape = useMemo(() => zoned && !live ? readRooms(zonedDraft) : null, [zoned, live, zonedDraft]);
  const swapping = editor.layout?.placements.find(p => p.id === furnishing?.piece);
  const toggleLock = (sel = editor.selection) => { if (sel) apply(() => lockItem(now, sel, !isLocked(now, sel))); };
  const edit = (key: string, value: number) => apply(() => editItem(now, editor.selection!, key, value));
  const layoutOf = () => now.layout ?? (() => { throw new Error('Choose a Design first, then change its furniture'); })();
  /** Where a piece goes when no point was given: the middle of the plan's view, or of a room when that is not in one. */
  const anyFloor = (): XZ => {
    const at = plan.current!.middle(), chosen = editor.selection?.kind === 'room' ? model.room(editor.selection.id) : null;
    return chosen || !roomAt(editor.draft, at) ? (chosen ?? editor.draft.rooms[0]).label as XZ : at;
  };
  const furnish = (item: string, { at = anyFloor(), piece }: { at?: XZ; piece?: string }) => {
    let id = piece;
    const done = apply(() => {
      if (piece) requireUnlocked(now, { kind: 'piece', id: piece });
      if (piece) return { ...now, layout: settleOn(changePiece(layoutOf(), piece, { item, size: undefined, height: undefined, on: undefined }, now.draft), piece, now.draft) };
      const added = addPiece(layoutOf(), item, at, now.draft);
      id = added.id;
      return { ...now, layout: added.layout };
    });
    if (done) { select({ kind: 'piece', id: id! }); pickTool('select'); setFurnishing(piece ? null : {}); }
  };
  const rotate = (sel = editor.selection) => { if (sel) apply(() => rotateItem(now, sel)); };
  const duplicate = (sel = editor.selection) => {
    if (!sel) return;
    let copy = sel;
    if (apply(() => { const made = duplicateItem(now, sel); copy = made.copy; return made.snapshot; })) select(copy);
  };
  /** A move under way in 3D or by the arrow keys: where it started and how it stands. It lands as one undo step. */
  const moving = useRef<{ item: NonNullable<typeof editor.selection>; from: Snapshot; last: Snapshot } | null>(null);
  const grab = useRef<Grab>(null);
  const startMove = (item: NonNullable<typeof editor.selection>) => moving.current ??= { item, from: now, last: now };
  const showMove = (last: Snapshot) => { moving.current!.last = last; sendEditor({ type: 'SET_DRAFT', ...last }); };
  const moveInScene = ({ item, by: [x, y, z], snap, free }: SceneMove) => {
    const { from } = startMove(item), piece = from.layout?.placements.find(p => p.id === item.id);
    showMove(y && piece ? editItem(from, item, 'bottom', Math.max(0, heightOf(piece, catalogue) + y)) : moveItem(from, item, [x, z], { snap, free }).snapshot);
  };
  const nudge = (by: XZ) => {
    const item = editor.selection;
    if (!item || !isMovable(item)) return;
    if (isLocked(now, item)) return notify(lockedMessage(item));
    showMove(moveItem(startMove(item).last, item, by, { snap: 0, free: true }).snapshot);
  };
  const dropMove = () => {
    if (!moving.current) return;
    const { item, from, last } = moving.current, corners = movedCorners(from.draft, item);
    moving.current = null;
    land(corners.length ? { ...last, draft: closeRooms(from.draft, last.draft, corners) } : last, from);
  };
  /** Unlocked furniture and fixtures move with the pointer; a press on anything else is left to the camera. */
  const picking = { onPick: select, onMenu: (target: MenuTarget) => openMenu(target), onGrab: (item: NonNullable<typeof editor.selection>, e: Parameters<Grab>[1]) => {
    if ((item.kind === 'piece' || item.kind === 'fixture') && !isLocked(now, item)) { select(item); grab.current!(item, e, 'floor'); }
  } };
  const pickTool = (next: Tool) => {
    if (next === 'wall' && fixed) return notify('The structure is locked. Unlock it to draw walls');
    setTool(next); setChain(null); setStretch(null);
    if (next === 'furniture') setFurnishing({});
  };
  // The Wall tool chains: each wall starts where the last one ended, until one meets a wall or corner, or Esc.
  const useTool = (target: ToolTarget) => {
    if ('from' in target) {
      if (fixed) return pickTool('wall'); // Undo can lock the structure again while the tool is on
      if (build(() => drawWall(editor.draft, target.from, target.to))) setChain(target.done ? null : target.to);
    } else if ('floor' in target) setFurnishing({ at: target.floor });
    else if (tool === 'door' || tool === 'window') buildOn(target.wall, () => addOpening(editor.draft, target.wall, tool, target.at));
  };
  const remove = (sel = editor.selection) => {
    if (sel) apply(() => deleteItem(now, sel));
  };
  const openMenu = (target: MenuTarget) => { select(target.selection); setMenu(target); };
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeFurnishing = () => { setFurnishing(null); if (tool === 'furniture') pickTool('select'); };
  const runAction = (action: EditAction, { selection, at }: MenuTarget) => {
    switch (action) {
      case 'add-door': return void build(() => addOpening(editor.draft, selection!.id, 'door', at));
      case 'add-window': return void build(() => addOpening(editor.draft, selection!.id, 'window', at));
      case 'split-wall': return void build(() => splitWallAt(editor.draft, selection!.id, at));
      case 'push-pull': pickTool('push'); return setStretch(stretchBetween(editor.draft, selection!.id, at, at));
      case 'start-wall': pickTool('wall'); return setChain(snapPoint(editor.draft, at, { snap: selection?.kind === 'room' ? 0 : MAX_SNAP }).at);
      case 'add-furniture': return setFurnishing({ at });
      case 'swap': return setFurnishing({ piece: selection!.id });
      case 'rotate': return rotate(selection);
      case 'duplicate': return duplicate(selection);
      case 'lock': return toggleLock(selection);
      case 'zoom': return plan.current!.zoomTo(selection);
      case 'fit-flat': return plan.current!.zoomTo(null);
      case 'delete': return remove(selection);
    }
  };
  useEffect(() => {
    if (live) return;
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const k = e.key.toLowerCase(), step = e.shiftKey ? .1 : .01, arrow = ({ arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] } as Record<string, XZ>)[k];
      if (arrow && !isTyping(e) && !menu) { e.preventDefault(); return nudge(arrow); }
      if (moving.current) dropMove(); // any other key acts on the move as landed
      if (k === 'escape') { if (chain) setChain(null); else if (stretch) setStretch(null); else if (furnishing) closeFurnishing(); else { select(null); pickTool('select'); } }
      else if (k === 'delete' || k === 'backspace') remove();
      else if (k === 'contextmenu' || (k === 'f10' && e.shiftKey)) { e.preventDefault(); plan.current!.openMenu(); }
      else if (k === 'r' && !e.ctrlKey && !e.metaKey) rotate();
      else if (k === 'l' && !e.ctrlKey && !e.metaKey) toggleLock();
      else if (k === 'd' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); duplicate(); }
      else if (!e.ctrlKey && !e.metaKey && TOOL_KEYS[k]) {
        e.preventDefault(); // the catalogue's search must not receive the key that opens it
        if (TOOL_KEYS[k] === 'furniture' && furnishing) closeFurnishing(); else pickTool(TOOL_KEYS[k]);
      }
      else if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); sendEditor({ type: e.shiftKey ? 'REDO' : 'UNDO' }); }
      else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); sendEditor({ type: 'REDO' }); }
      else if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); void save(); }
    };
    const release = (e: KeyboardEvent | FocusEvent) => { if (e.type === 'blur' || (e as KeyboardEvent).key.startsWith('Arrow')) dropMove(); };
    addEventListener('keydown', key); addEventListener('keyup', release); addEventListener('blur', release);
    return () => { removeEventListener('keydown', key); removeEventListener('keyup', release); removeEventListener('blur', release); };
  });
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    try { keepDraft(localStorage, editor); }
    catch (error) { notify(`This browser cannot keep your draft (${(error as Error).message}). Save before closing.`); }
  }, [editor.saved, editor.draft, editor.savedLayout, editor.layout]);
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
        : <EditPanel draft={editor.draft} layout={editor.layout} problems={problems} selection={editor.selection} validation={validation} onSelect={select} onEdit={edit}
          locked={locked} onLock={editor.selection?.kind === 'vertex' ? null : () => toggleLock()}
          pushing={tool === 'push'} stretch={stretch} onPush={(marked, depth) => { if (buildOn(marked.wall, () => pushWall(editor.draft, marked, depth))) setStretch(null); }}
          onStyle={style => apply(() => ({ ...now, layout: restyle(layoutOf(), style) }))}
          onFeature={editor.layout && editor.selection?.kind === 'wall' ? (wall => () => apply(() => ({ ...now, layout: toggleFeatureWall(layoutOf(), wall) })))(editor.selection.id) : null}
          history={{ canUndo: editor.past.length > 0, canRedo: editor.future.length > 0, dirty, saving,
            onUndo: () => sendEditor({ type: 'UNDO' }), onRedo: () => sendEditor({ type: 'REDO' }), onSave: () => void save() }} />}
    </Sidebar>
    {furnishing && !live && <CataloguePanel swapping={swapping && catalogue.item(swapping.item)} colours={{ main: editor.layout?.palette.secondary ?? '#c9b79c', fabric: editor.layout?.palette.accent ?? '#3f6e73', materials: editor.layout ? materialsOf(editor.layout) : undefined }} onClose={closeFurnishing}
      onPlace={item => furnish(item, furnishing)} onDrop={(item, x, y) => { const at = plan.current!.pointAt(x, y); if (at) furnish(item, { at }); }} />}
    {suggesting && !live && <GeneratePanel now={now} hidden={furnishing !== null} onUse={useSuggestion} onClose={() => setSuggesting(false)} />}
    {!live && <section className="plan-pane" aria-label="Plan editor">
      <div className="plan-toolbar"><b>PLAN / EDIT</b>
        <div className="tools" role="group" aria-label="Tools">{TOOLS.map(([t, key, label]) =>
          <button key={t} aria-pressed={t === 'furniture' ? furnishing !== null : tool === t} onClick={() => t === 'furniture' && furnishing ? closeFurnishing() : pickTool(t)}>{label} <kbd>{key}</kbd></button>)}</div><button className="lock" aria-pressed={fixed} title="Walls, doors, windows, rooms, soffits and fixtures" onClick={() => { pickTool('select'); build(() => lockStructure(editor.draft, !fixed)); }}>{fixed ? 'Structure locked' : 'Lock structure'}</button><button aria-pressed={zoned} title="What each part of the floor is for, and the walkways to keep free" onClick={() => setZoned(z => !z)}>Zones</button><button aria-pressed={suggesting && !furnishing} title="Plan the furniture for a room or the whole flat" onClick={() => { if (furnishing) closeFurnishing(); setSuggesting(s => furnishing ? true : !s); }}>Suggest</button><button aria-pressed={preview} onClick={() => setPreview(p => !p)}>3D preview</button></div>
      <PlanView ref={plan} shape={shape} stretch={stretch} onStretch={setStretch} onMenu={openMenu} onLocked={item => notify(lockedMessage(item))} draft={editor.draft} layout={editor.layout} selection={editor.selection} flagged={flagged} onSelect={select} tool={tool} chain={chain} onChain={setChain} onTool={useTool}
        onDraft={next => sendEditor({ type: 'SET_DRAFT', ...next })} onCommit={(from, moved) => land(moved.length ? { ...now, draft: closeRooms(from.draft, now.draft, moved) } : now, from)} onFocusRoom={focusRoom} />
      {editor.notice && <div className="plan-notice" role="alert"><span>{editor.notice.text}</span>
        {editor.notice.undoable && <button onClick={() => sendEditor({ type: 'UNDO' })}>Undo</button>}
        <button onClick={() => sendEditor({ type: 'NOTIFY', notice: null })} aria-label="Dismiss">×</button></div>}
    </section>}
    {menu && !live && <ContextMenu key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} label="Edit" items={menuFor(menu.selection, { locked: menu.selection !== null && isLocked(now, menu.selection), structure: fixed })} onPick={action => runAction(action, menu)} onClose={closeMenu} />}
    {compared && <ComparePane design={compared} model={model} />}
    <section className={'viewport' + (!live && !preview ? ' collapsed' : '')} style={{ colorScheme: darkSky(palette.sky) ? 'dark' : 'light' }} aria-label="Interactive apartment model">
      <div className="view-heading"><span>DPTO 309–2009 · 2209 · 2309 · 2509</span><b>{HEADINGS[view]}</b>{dirty && <b className="unsaved">Unsaved changes</b>}</div>
      <Canvas shadows dpr={[1, 2]} onPointerMissed={() => twin.selected && sendTwin({ type: 'SELECT_DEVICE', id: null })}>
        <MoodLighting ambient={live ? twin.ambient : 1} palette={palette} grid={visible.grid} />
        <CameraRig model={model} view={view} overview={snapshot.context.overview} walkResets={snapshot.context.walkResets} input={input} capture={captureOverview} focus={close ? close.pose : otherFocus} />
        <ProjectRoomOverlays model={model} container={overlays} plan={view === '2d'} />
        <AutomationBridge view={view} layers={visible.layers} twin={twin} sendTwin={sendTwin} />
        <ApartmentScene model={model} visible={visible} finish={finishOf(live ? shown : editor.layout)} selected={live ? null : editor.selection} picking={live ? undefined : picking} focus={close?.room ?? null} onFocus={goToRoom} />
        {live && shown && <DesignScene design={shown} stale={stale} />}
        {!live && editor.layout && <DesignScene design={editor.layout} stale={troubled} selected={editor.selection} picking={picking} />}
        {!live && <SceneDrag grab={grab} onMove={moveInScene} onDrop={dropMove} />}
        {raisable && <RaiseHandle at={[raisable.position[0], heightOf(raisable, catalogue) + pieceSize(raisable, catalogue)[2] + .2, raisable.position[1]]} onGrab={e => grab.current!({ kind: 'piece', id: raisable.id }, e, 'up')} />}
        {live && <DevicesScene model={model} states={twin.devices} blinds={visible.openingFills} onPick={id => sendTwin({ type: 'SELECT_DEVICE', id })} />}
      </Canvas>
      <RoomOverlays model={model} container={overlays} labels={visible.layers.labels} dimensions={visible.layers.measurements} />
      {view !== 'walk' && live && <TwinOverlay twin={twin} sky={palette.sky} send={sendTwin} moodEvent={moodEvent} />}
      {view === 'walk'
        ? <WalkPanel input={input} onReset={() => send({ type: 'RESET_WALK' })} onExit={() => send({ type: 'EXIT_WALK' })} />
        : <footer>
          <span>{view === '2d' ? 'Drag to pan · Scroll to zoom' : 'Drag to orbit · Right drag to pan · Scroll to zoom · Double-click a room to go to it'}</span>
          <span>1 unit = 1 metre</span>
        </footer>}
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
