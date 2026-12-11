import { moods } from './moods';
import type { Device, DevicePatch, TwinEvent, TwinState } from './twin-contract';

/** True when a #rrggbb sky is dark enough to need light ink (relative luminance below 0.35). */
export const darkSky = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  return .2126 * r + .7152 * g + .0722 * b < .35;
};

/** "living-light" -> "Living light". */
const deviceName = (id: string) => id[0].toUpperCase() + id.slice(1).replace(/-/g, ' ');

/** Glass controls over the scene: a mood bar and one device's controls. Click-based; never hover. */
export function TwinOverlay({ twin, sky, send, moodEvent = moods.moodEvent }: { twin: TwinState; /** The colour behind the glass. */ sky: string; send(event: TwinEvent): void; moodEvent?(id: string): TwinEvent }) {
  const selected = twin.selected && twin.devices[twin.selected];
  return <div className={darkSky(sky) ? 'twin-overlay dark' : 'twin-overlay'}>
    <nav className="glass mood-bar" aria-label="Moods">
      {moods.records.map(m => <button key={m.id} aria-pressed={twin.mood === m.id} onClick={() => send(moodEvent(m.id))}>{m.label}</button>)}
    </nav>
    <section className="glass device-panel" aria-label="Devices">
      {selected
        ? <DeviceControls id={twin.selected!} device={selected} set={patch => send({ type: 'SET_DEVICE', id: twin.selected!, patch })}
          onClose={() => send({ type: 'SELECT_DEVICE', id: null })} />
        : <ul>{Object.keys(twin.devices).map(id => <li key={id}>
          <button onClick={() => send({ type: 'SELECT_DEVICE', id })}>{deviceName(id)}</button>
        </li>)}</ul>}
    </section>
  </div>;
}

function DeviceControls({ id, device, set, onClose }: { id: string; device: Device; set(patch: DevicePatch): void; onClose(): void }) {
  return <>
    <header><h2>{deviceName(id)}</h2><button className="close" aria-label="Close device controls" onClick={onClose}>×</button></header>
    {device.kind === 'light' && <>
      <Toggle label="On" checked={device.on} onChange={on => set({ on })} />
      <Range label="Brightness" value={device.brightness} min={0} max={1} step={.05} text={`${Math.round(device.brightness * 100)}%`} onChange={brightness => set({ brightness })} />
      <Range label="Warmth" value={device.kelvin} min={1800} max={6500} step={100} text={`${device.kelvin} K`} onChange={kelvin => set({ kelvin })} />
    </>}
    {device.kind === 'speaker' && <>
      <Toggle label="Playing" checked={device.playing} onChange={playing => set({ playing })} />
      <Range label="Volume" value={device.volume} min={0} max={1} step={.05} text={`${Math.round(device.volume * 100)}%`} onChange={volume => set({ volume })} />
    </>}
    {device.kind === 'tv' && <Toggle label="On" checked={device.on} onChange={on => set({ on })} />}
    {device.kind === 'blinds' && <Toggle label="Open" checked={device.open} onChange={open => set({ open })} />}
  </>;
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange(on: boolean): void }) {
  return <label className="control">{label}<input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} /></label>;
}

function Range({ label, value, min, max, step, text, onChange }: {
  label: string; value: number; min: number; max: number; step: number; text: string; onChange(value: number): void;
}) {
  return <label className="control range">
    <span>{label}<output>{text}</output></span>
    <input type="range" min={min} max={max} step={step} value={value} aria-valuetext={text} onChange={e => onChange(Number(e.target.value))} />
  </label>;
}
