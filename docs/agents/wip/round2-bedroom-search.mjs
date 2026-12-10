import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [root, id] = process.argv.slice(2);
const { checkDesign } = await import(pathToFileURL(root + '/src/design-check.ts'));
const { catalogue, parseDesign } = await import(pathToFileURL(root + '/src/designs.ts'));
const base = JSON.parse(readFileSync(`${root}/data/designs/${id}.json`, 'utf8'));
const keep = base.placements.filter(p => p.room !== 'bedroom');
const beds = [[1.07, 4.45, 270], [1.07, 4.4, 270], [2.0, 4.79, 180], [1.9, 4.79, 180], [2.1, 4.79, 180], [1.8, 4.79, 180]];
const wardrobes = [[3.35, 5.47, 180], [2.6, 5.47, 180], [.41, 5.16, 270], [.41, 4.9, 270], [3.13, 4.45, 90], [2.9, 5.47, 180]];
const desks = [];
// against a wall or the built-in wardrobe: north face z 3.08, west x 0.09, south z 5.78, fixture west face x 3.43
for (let x = .6; x <= 3.2; x += .1) { desks.push([+x.toFixed(2), 3.33, 0]); desks.push([+x.toFixed(2), 5.53, 180]); }
for (let z = 3.6; z <= 5.3; z += .1) { desks.push([.34, +z.toFixed(2), 270]); desks.push([3.18, +z.toFixed(2), 90]); }
const chairAt = ([x, z, r]) => { const a = r * Math.PI / 180, f = [-Math.sin(a), Math.cos(a)]; return [+(x + f[0] * .53).toFixed(2), +(z + f[1] * .53).toFixed(2), (r + 180) % 360]; };
const results = [];
for (const b of beds) for (const w of wardrobes) {
  const shell = [...keep, { id: 'bed', item: base.placements.find(p => p.id === 'bed').item, room: 'bedroom', position: [b[0], b[1]], rotation: b[2], focal: true }, { id: 'wardrobe', item: 'wardrobe-120', room: 'bedroom', position: [w[0], w[1]], rotation: w[2] }];
  // skip shells that already fail without a desk in the bedroom (other than the flat workstation count)
  const pre = checkDesign(parseDesign({ ...base, placements: shell }, catalogue)).rejections.filter(r => !/workstation/.test(r.message));
  if (pre.length) { console.error("shell", b, w, pre.map(r => r.message).join("; ").slice(0, 160)); continue; }
  for (const d of desks) {
    const c = chairAt(d);
    const pl = [...shell, { id: 'desk-bedroom', item: 'desk-100', room: 'bedroom', position: [d[0], d[1]], rotation: d[2] }, { id: 'chair-bedroom', item: 'desk-chair', room: 'bedroom', position: [c[0], c[1]], rotation: c[2] }];
    let r; try { r = checkDesign(parseDesign({ ...base, placements: pl }, catalogue)); } catch { continue; }
    if (r.ok && results.push({ o: r.scorecard.layout.orientation.score, f: r.scorecard.layout.freeFloor.rooms.bedroom, b, w, d, c }) && r.scorecard.layout.orientation.score === 1) { console.log(JSON.stringify(results.at(-1))); process.exit(0); }
    if (false) results.push({ o: r.scorecard.layout.orientation.score, f: r.scorecard.layout.freeFloor.rooms.bedroom, b, w, d, c });
  }
}
results.sort((a, b) => b.o - a.o || b.f - a.f);
console.log(results.length, JSON.stringify(results.slice(0, 5)));
