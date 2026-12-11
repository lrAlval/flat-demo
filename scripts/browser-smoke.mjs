import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withTouch } from './browser-touch.mjs';

export async function runSmoke({ url, out, headed, createClient }) {
  const report = { ok: false, profiles: [], artifacts: out };
  await mkdir(out, { recursive: true });
  let server;
  try {
    if (!url) {
      const { preview } = await import('vite');
      server = await preview({ root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'silent', preview: { host: '127.0.0.1', port: 4173, strictPort: true } });
      url = 'http://127.0.0.1:4173';
    }
    for (const [name, width, height] of [['desktop', 1440, 1000], ['narrow', 412, 915]]) {
      const profile = { name, ok: false, checks: [], screenshots: [] };
      report.profiles.push(profile);
      // Never take over or close an agent's interactive session.
      const client = await createClient(`apartment-test-${process.pid}-${name}`, headed);
      const check = async (name, action) => {
        try {
          await action();
          const { errors } = await client.browser('errors');
          assert.deepEqual(errors, [], `Page errors after: ${name}`);
          profile.checks.push({ name, ok: true });
        }
        catch (error) { profile.checks.push({ name, ok: false, error: error.message }); throw error; }
      };
      const capture = async label => {
        const { path } = await client.screenshot(resolve(out, `${name}-${label}.png`));
        profile.screenshots.push(path);
      };
      let opened = false;
      try {
        await check('launch and render real WebGL geometry', async () => {
          await client.browser('open');
          opened = true;
          await client.browser('set', 'viewport', String(width), String(height));
          await client.browser('set', 'media', 'light'); // not the machine's own theme
          // Stub only optional web fonts; app assets and browser errors stay visible.
          await client.browser('network', 'route', 'https://fonts.googleapis.com/*', '--body', '');
          await client.browser('open', url);
          await client.ready();
          const state = await client.inspect();
          assert.equal(state.view, '3d');
          assert.equal(state.rooms.length, 5);
          assert.equal(state.render.contextLost, false);
          assert(state.render.calls > 0 && state.render.triangles > 0);
          assert(state.render.meshes > state.rooms.length);
        });
        await capture('perspective');
        await check('room label and measurement UI toggles', async () => {
          assert.equal((await client.layer('labels', 'off')).labels, 0);
          assert.equal((await client.layer('labels', 'on')).labels, 5);
          assert.equal((await client.layer('measurements', 'on')).dimensions, 5);
        });
        await check('2D camera and rendered floor plan', async () => {
          const state = await client.view('2d');
          assert.equal(state.camera.type, 'OrthographicCamera');
          assert.deepEqual(state.render.soffitUndersides, []);
          assert(state.render.triangles > 0);
        });
        await capture('floor-plan');
        await check('3D camera and ceiling geometry', async () => {
          assert.equal((await client.view('3d')).camera.type, 'PerspectiveCamera');
          const { render } = await client.layer('ceiling', 'on');
          assert.equal(render.ceilingMeshes, 5);
          assert.deepEqual(render.ceilingHeights, [2.44, 2.4, 2.42, 2.43, 2.1]);
          assert.equal(render.soffitUndersides.length, 3);
          assert(render.soffitUndersides.every(y => Math.abs(y - 2.12) < 1e-6));
        });
        await capture('ceiling');
        await check('ceiling and measurements removal', async () => {
          const { render } = await client.layer('ceiling', 'off');
          assert.equal(render.ceilingMeshes, 0);
          assert.equal(render.soffitUndersides.length, 3);
          assert.equal((await client.layer('measurements', 'off')).dimensions, 0);
        });
        await check('agent camera positioning', async () => {
          const state = await client.camera([10, 8, 10]);
          assert(state.camera.position.every((v, i) => Math.abs(v - [10, 8, 10][i]) < 0.05));
        });
        await check('the walls in front of the rooms are lowered, and a double-click goes to a room', async () => {
          const south = 'exterior-11', north = 'living-north', east = 'exterior-2', west = 'exterior-14', height = id => `window.apartment.getState().render.wallHeights['${id}']`;
          for (const [from, near, far] of [[[3.8, 8, 14], south, north], [[3.8, 8, -8], north, south], [[15, 8, 3], east, west], [[-8, 8, 3], west, east]]) {
            await client.camera(from);
            await client.wait(`${height(near)} < .2 && ${height(far)} > 1`);
          }
          await client.camera([10, 8, 10]);
          if (name !== 'desktop') return; // the 3D view starts below the fold, out of the mouse's reach
          const floor = await client.evaluate('window.apartment.project([1.9, 0, 4.2])');
          await client.browser('mouse', 'move', String(floor.x), String(floor.y));
          await client.browser('mouse', 'down', 'left'); await client.browser('mouse', 'up', 'left');
          const twice = () => client.evaluate(`document.querySelector('.viewport canvas').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: ${floor.x}, clientY: ${floor.y} }))`);
          await twice();
          await client.wait('Math.abs(window.apartment.getState().camera.target[2] - 4.4) < .1 && window.apartment.getState().camera.target[0] < 2.1');
          await capture('room-focus');
          await client.view('dollhouse');
          await client.view('3d');
          await client.camera([10, 8, 10]);
        });
        await check('dollhouse cuts walls and the 3D view restores them', async () => {
          const cut = await client.view('dollhouse');
          assert(!cut.render.contextLost && cut.render.triangles > 0);
          assert.equal(cut.render.ceilingMeshes, 0);
          assert.deepEqual(cut.render.soffitUndersides, []);
          await capture('dollhouse');
          const full = await client.view('3d');
          assert.equal(full.render.soffitUndersides.length, 3);
        });
        await check('twin contract events reach state and invalid ones are refused', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          await client.wait("window.apartment.getState().twin.mode === 'edit'");
          const refused = await client.evaluate("(() => { try { window.apartment.send({ type: 'SET_DEVICE', id: 'none', patch: {} }); return null; } catch (e) { return e.message; } })()");
          assert.equal(refused, 'No device none');
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
        });
        await check('simulated devices render and follow their state', async () => {
          const lit = (await client.inspect()).render.pointLightsOn;
          const set = (id, patch) => client.evaluate(`window.apartment.send(${JSON.stringify({ type: 'SET_DEVICE', id, patch })})`);
          await set('living-light', { on: false });
          await client.wait(`window.apartment.getState().render.pointLightsOn === ${lit - 1}`);
          await set('bedroom-blinds', { open: false });
          await client.wait(`window.apartment.getState().render.pointLightsOn === ${lit - 3}`);
          const dark = await client.inspect();
          assert.equal(dark.twin.devices['living-light'].on, false);
          await capture('devices-off');
          await set('living-light', { on: true }); await set('bedroom-blinds', { open: true });
          await client.wait(`window.apartment.getState().render.pointLightsOn === ${lit}`);
        });
        await client.browser('scrollintoview', 'canvas');
        const bounds = await client.evaluate('(() => { const r = document.querySelector("canvas").getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; })()');
        const x = bounds.x + bounds.width * 0.65, y = bounds.y + bounds.height * 0.55;
        await client.browser('mouse', 'move', String(x), String(y));
        await check('pointer orbit changes the camera', async () => {
          const before = (await client.inspect()).camera.position;
          await client.browser('mouse', 'down', 'left');
          try { await client.browser('mouse', 'move', String(x - bounds.width * 0.2), String(y + 30), '--steps', '12'); }
          finally { await client.browser('mouse', 'up', 'left'); }
          await client.wait(`window.apartment.getState().camera.position.some((v,i)=>Math.abs(v-${JSON.stringify(before)}[i])>0.1)`);
        });
        await check('wheel zoom changes camera distance', async () => {
          const { position, target } = (await client.inspect()).camera;
          const distance = Math.hypot(...position.map((v, i) => v - target[i]));
          await client.browser('mouse', 'wheel', '-200');
          // Orbit damping can still move the camera; only zoom changes its radius.
          await client.wait(`Math.abs(Math.hypot(...window.apartment.getState().camera.position.map((v,i)=>v-${JSON.stringify(target)}[i]))-${distance})>0.1`);
        });
        await capture('camera');
        await check('bedroom window split across exterior and balcony and bathroom approach return', async () => {
          const opening = await client.evaluate("window.apartment.find('openings','bedroom-window')");
          const wall = await client.evaluate("window.apartment.find('walls','bathroom-approach-return')");
          assert.equal(opening.operation, 'sliding');
          assert.equal(opening.panels, 2);
          assert(Math.abs(opening.width - 0.76) < 1e-6);
          const exterior = await client.evaluate("window.apartment.find('openings','bedroom-window-exterior')");
          assert.equal(exterior.wall, 'exterior-13');
          assert.equal(wall.a, 'U'); assert.equal(wall.b, 'T');
        });
        await check('eye-level walkthrough, keyboard movement, reset and overview restoration', async () => {
          // Remount controls to discard momentum from the preceding orbit/zoom test.
          await client.view('2d');
          await client.view('3d');
          const expectedPosition = [9, 6, 8];
          await client.camera(expectedPosition);
          const before = await client.inspect();
          assert(before.camera.position.every((v,i)=>Math.abs(v-expectedPosition[i])<.01));
          const state = await client.view('walk');
          assert.equal(state.view, 'walk'); assert.equal(state.render.ceilingMeshes, 5);
          assert.equal(state.camera.position[1], 1.6); assert.equal(state.labels, 0);
          await client.browser('keydown', 'w');
          try { await client.wait('window.apartment.getState().camera.position[0] < 6.1'); }
          finally { await client.browser('keyup', 'w'); }
          const moved = (await client.inspect()).camera.position;
          assert(moved[0] < 6.1); assert.equal(moved[1], 1.6);
          await client.browser('find', 'role', 'button', 'click', '--name', 'Reset position');
          await client.wait('Math.abs(window.apartment.getState().camera.position[0]-6.35)<0.01');
          await client.browser('keydown', 'd');
          try { await client.wait('window.apartment.getState().camera.position[2]<2.15'); }
          finally { await client.browser('keyup', 'd'); }
          await client.browser('find', 'role', 'button', 'click', '--name', 'Reset position');
          await client.wait('Math.abs(window.apartment.getState().camera.position[2]-2.35)<0.01');
          await capture('walkthrough');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Exit walkthrough');
          await client.wait("window.apartment.getState().view === '3d'");
          const restored = await client.inspect();
          assert.equal(restored.layers.ceiling, before.layers.ceiling);
          assert.equal(restored.labels, before.labels);
          assert(restored.camera.position.every((v,i)=>Math.abs(v-expectedPosition[i])<.01));
          assert(restored.camera.target.every((v,i)=>Math.abs(v-before.camera.target[i])<.01));
        });
        await check('walkthrough drag-look and held movement pad', async () => {
          await client.view('walk');
          const bounds = await client.evaluate('(() => {const r=document.querySelector("canvas").getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()');
          const rotation = (await client.inspect()).camera.rotation;
          const x=bounds.x+bounds.width*.5, y=bounds.y+bounds.height*.35;
          await client.browser('mouse','move',String(x),String(y));
          await client.browser('mouse','down','left');
          try { await client.browser('mouse','move',String(x+50),String(y+20),'--steps','6'); }
          finally { await client.browser('mouse','up','left'); }
          assert((await client.inspect()).camera.rotation.some((v,i)=>typeof v==='number' && Math.abs(v-rotation[i])>.01));
          await client.browser('find','role','button','click','--name','Reset position');
          const pad=await client.evaluate('(() => {const r=document.querySelector("[aria-label=\\"Walk forward\\"]").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
          await client.browser('mouse','move',String(pad.x),String(pad.y));
          await client.browser('mouse','down','left');
          try { await client.wait('window.apartment.getState().camera.position[0]<6.1'); }
          finally { await client.browser('mouse','up','left'); }
          await client.browser('find','role','button','click','--name','Exit walkthrough');
          await client.wait("window.apartment.getState().view === '3d'");
        });
        if (name === 'narrow') await check('native multi-touch movement and look release cleanly', async () => {
          await client.view('walk');
          const points = await client.evaluate('(() => {const p=document.querySelector(".walk-pad button").getBoundingClientRect();return {pad:{x:p.x+p.width/2,y:p.y+p.height/2},look:{x:180,y:200}};})()');
          await withTouch(client, async touch => {
            const pad={id:1,...points.pad},look={id:2,...points.look};
            await touch('touchStart',[pad]);
            await client.wait('window.apartment.getState().camera.position[0]<6.1');
            const rotation=(await client.inspect()).camera.rotation;
            await touch('touchStart',[pad,look]);
            await touch('touchMove',[pad,{...look,x:look.x+60,y:look.y+15}]);
            await client.wait(`Math.abs(window.apartment.getState().camera.rotation[1]-${rotation[1]})>.05`);
            await touch('touchEnd',[]);
            const stopped=await client.inspect();
            await client.wait(`window.apartment.getState().render.frames>${stopped.render.frames+8}`);
            const after=await client.inspect();
            assert(after.camera.position.every((v,i)=>Math.abs(v-stopped.camera.position[i])<.01));
            assert.equal(after.horizontalOverflow,false);
          });
          await capture('touch-walkthrough');
          await client.browser('find','role','button','click','--name','Exit walkthrough');
          await client.wait("window.apartment.getState().view === '3d'");
        });
        await check('live furnishes the chosen Design with its mood palettes', async () => {
          const dir = new URL('../data/designs/', import.meta.url), chosen = readdirSync(dir).map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8'))).find(d => d.status === 'chosen');
          assert.equal((await client.inspect()).render.designPieces, chosen.placements.length);
          await client.browser('find', 'role', 'button', 'click', '--name', 'Movie');
          await client.wait("window.apartment.getState().twin.mood === 'movie'");
          assert.deepEqual((await client.evaluate('window.apartment.getState().twin.palette')), chosen.moods.movie.palette);
        });
        await check('design mode views proposals in a build, without write controls', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'design' })");
          await client.wait("window.apartment.getState().twin.mode === 'design'");
          await client.wait("!!document.querySelector('.design-gallery button')");
          // The owner's own layout is shown first, and need not pass (ADR 0007).
          assert.match(await client.evaluate("document.querySelector('.design-verdict .ok, .design-verdict .bad').textContent"), /Fits|problems/);
          assert.deepEqual(await client.evaluate("[...document.querySelectorAll('.layout-scores dt')].map(d => d.textContent)"), ['Zoning', 'Free floor', 'Paths', 'Orientation']);
          assert.equal(await client.evaluate("[...document.querySelectorAll('.design-panel button')].some(b => ['Keep', 'Reject', 'Choose'].includes(b.textContent))"), false);
          assert((await client.inspect()).render.designPieces > 0);
          await capture('design-mode');
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
        });
        await check('edit mode is dev-only; live shows the twin controls', async () => {
          // ADR 0005: the structure editor ships only with the dev server, so a build has no Edit button.
          assert.equal(await client.evaluate("[...document.querySelectorAll('aside button')].some(b => b.textContent === 'Edit')"), false);
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          await client.wait("window.apartment.getState().twin.mode === 'edit'");
          assert.equal(await client.evaluate("!!document.querySelector('.twin-overlay')"), false);
          assert.equal((await client.inspect()).render.pointLightsOn, 0);
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
          assert(await client.evaluate("!!document.querySelector('.twin-overlay')"));
          await client.view('3d');
        });
        if (name === 'desktop') await check('the plan editor zooms at the pointer and focuses a room in both views', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          await client.wait("!!document.querySelector('.plan-view')");
          const box = () => client.evaluate("document.querySelector('.plan-view').getAttribute('viewBox').split(' ').map(Number)");
          const basin = () => client.evaluate("(() => { const r = document.querySelector('.plan-view [data-id=T].handle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, size: r.width }; })()");
          const before = await basin(), [, , width] = await box();
          await client.browser('mouse', 'move', String(before.x), String(before.y));
          await client.browser('mouse', 'wheel', '-400');
          await client.wait(`Number(document.querySelector('.plan-view').getAttribute('viewBox').split(' ')[2]) < ${width - 1}`);
          const after = await basin();
          assert(Math.hypot(after.x - before.x, after.y - before.y) < 2, 'the point under the pointer stays put');
          assert(Math.abs(after.size - before.size) < 1, 'handles keep their screen size');
          await client.browser('select', '[aria-label="Focus a room"]', 'kitchen');
          await client.wait('Math.abs(window.apartment.getState().camera.target[0] - 6.445) < .05');
          await capture('edit-kitchen');
          await client.browser('press', '0');
          await client.wait(`Math.abs(Number(document.querySelector('.plan-view').getAttribute('viewBox').split(' ')[2]) - ${width}) < .01`);
        });
        if (name === 'desktop') await check('plan edits land, say what they changed and undo in one step', async () => {
          const centre = id => client.evaluate(`(() => { const r = document.querySelector('.plan-view [data-id="${id}"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
          const press = async ({ x, y }) => { await client.browser('mouse', 'move', String(x), String(y)); await client.browser('mouse', 'down', 'left'); };
          const notice = () => client.evaluate("document.querySelector('.plan-notice span')?.textContent ?? ''");
          // Structure starts locked: a drag moves nothing and says why, until the one switch unlocks it all.
          const still = await centre('B');
          await press(still);
          await client.browser('mouse', 'move', String(still.x), String(still.y - 30), '--steps', '5');
          await client.browser('mouse', 'up', 'left');
          assert.deepEqual(await centre('B'), still);
          assert.match(await notice(), /locked/);
          await capture('edit-locked');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Structure locked', '--exact');
          await client.wait("!document.querySelector('.plan-view .locked')");
          // The bedroom window carries blinds, which used to make deleting it impossible.
          await press(await centre('bedroom-window')); await client.browser('mouse', 'up', 'left');
          await client.browser('press', 'Delete');
          await client.wait("!document.querySelector('.plan-view [data-id=bedroom-window]')");
          assert.match(await notice(), /Removed bedroom-window/);
          await client.browser('find', 'role', 'button', 'click', '--name', 'Undo', '--exact');
          await client.wait("!!document.querySelector('.plan-view [data-id=bedroom-window]')");
          // B sits on an outline that passes through Q; moving it used to be refused.
          const b = await centre('B');
          await press(b);
          await client.browser('mouse', 'move', String(b.x), String(b.y - 30), '--steps', '5');
          await client.browser('mouse', 'up', 'left');
          assert((await centre('B')).y !== b.y, 'the corner stays where it was dropped');
          assert.match(await client.evaluate("document.querySelector('.status-strip').textContent"), /^0 errors/);
          await capture('edit-landed');
          await client.browser('press', 'Control+z');
          // A wall from mid-wall to mid-wall: one drag across the living room divides it.
          await client.browser('press', 'w');
          const [q, b2] = [await centre('Q'), await centre('B')], [r, p] = [await centre('R'), await centre('P')];
          const x = q.x + (b2.x - q.x) * .3;
          assert(x > p.x && x < r.x);
          await press({ x, y: q.y });
          await client.browser('mouse', 'move', String(x + 3), String(r.y + 2), '--steps', '8');
          await capture('wall-in-progress');
          await client.browser('mouse', 'up', 'left');
          await client.wait("!!document.querySelector('.plan-view [data-id=living-1]')");
          assert.match(await client.evaluate("document.querySelector('.status-strip').textContent"), /^0 errors/);
          assert.match(await notice(), /Moved .* out of the way/);
          await capture('wall-landed');
          await client.browser('press', 'Escape');
          await client.browser('press', 'Control+z');
          await client.wait("!document.querySelector('.plan-view [data-id=living-1]')");
        });
        if (name === 'desktop') await check('a right-click offers the item\'s actions in the plan and in 3D, and a right-drag still pans', async () => {
          const items = () => client.evaluate("[...document.querySelectorAll('[role=menuitem] span')].map(e => e.textContent)");
          const right = async (x, y, dx = 0) => {
            await client.browser('mouse', 'move', String(x), String(y)); await client.browser('mouse', 'down', 'right');
            if (dx) await client.browser('mouse', 'move', String(x + dx), String(y), '--steps', '6');
            await client.browser('mouse', 'up', 'right');
          };
          const wall = await client.evaluate("(() => { const r = document.querySelector('.plan-view [data-id=exterior-11]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
          await right(wall.x, wall.y);
          await client.wait("!!document.querySelector('[role=menu]')");
          assert((await items()).includes('Add a door here'));
          await capture('context-menu');
          await client.browser('press', 'Enter');
          await client.wait("!!document.querySelector('.plan-view [data-id=door-1]')");
          assert.equal(await client.evaluate("!!document.querySelector('[role=menu]')"), false);
          await client.browser('press', 'Control+z');
          await client.browser('press', '0');
          const floor = await client.evaluate('window.apartment.project([3, 0, 1.5])');
          await right(floor.x, floor.y);
          await client.wait("!!document.querySelector('[role=menu]')");
          assert((await items()).includes('Start a wall here'), (await items()).join());
          await client.browser('press', 'Escape');
          await client.wait("!document.querySelector('[role=menu]')");
          const { target } = (await client.inspect()).camera;
          await right(floor.x, floor.y, 60);
          await client.wait(`Math.hypot(...window.apartment.getState().camera.target.map((v, i) => v - ${JSON.stringify(target)}[i])) > .1`);
          assert.equal(await client.evaluate("!!document.querySelector('[role=menu]')"), false, 'panning opens no menu');
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
        });
        if (name === 'desktop') await check('a stretch of wall is pulled into a built-out, by hand and by exact size', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          await client.wait("!!document.querySelector('.plan-view')");
          const corners = () => client.evaluate("document.querySelectorAll('.plan-view .handle').length");
          const status = () => client.evaluate("document.querySelector('.status-strip').textContent");
          const wall = await client.evaluate("(() => { const r = document.querySelector('.plan-view [data-id=exterior-11]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
          const before = await corners(), move = (x, y) => client.browser('mouse', 'move', String(x), String(y), '--steps', '5');
          await client.browser('press', 'p');
          await move(wall.x - 30, wall.y); await client.browser('mouse', 'down', 'left'); await move(wall.x + 30, wall.y); await client.browser('mouse', 'up', 'left');
          await client.wait("!!document.querySelector('.plan-view .stretch')");
          await move(wall.x - 15, wall.y); await client.browser('mouse', 'down', 'left'); await move(wall.x - 15, wall.y - 25);
          await capture('push-pull');
          await client.browser('mouse', 'up', 'left');
          await client.wait(`document.querySelectorAll('.plan-view .handle').length === ${before + 4}`);
          assert.match(await status(), /^0 errors/);
          await client.browser('press', 'Control+z');
          await client.wait(`document.querySelectorAll('.plan-view .handle').length === ${before}`);
          await client.browser('mouse', 'move', String(wall.x), String(wall.y)); await client.browser('mouse', 'down', 'left'); await client.browser('mouse', 'up', 'left');
          await client.wait("!!document.querySelector('form[aria-label=\"Push or pull\"]')");
          await client.browser('fill', 'form input[name=depth]', '0.25');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Apply', '--exact');
          await client.wait(`document.querySelectorAll('.plan-view .handle').length === ${before + 4}`);
          assert.match(await status(), /^0 errors/);
          await capture('push-pull-typed');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Undo', '--exact');
          await client.browser('press', 'v');
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
        });
        if (name === 'desktop') await check('a style recolours the layout and can be undone', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          const pressed = "document.querySelector('.styles [aria-pressed=true]')?.textContent";
          await client.wait(`${pressed} === 'Scandinavian'`);
          await client.browser('find', 'role', 'button', 'click', '--name', 'Mid-century');
          await client.wait(`${pressed} === 'Mid-century'`);
          await capture('mid-century');
          await client.browser('press', 'Control+z');
          await client.wait(`${pressed} === 'Scandinavian'`);
        });
        if (name === 'desktop') await check('a suggested layout lands in one undo step', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          await client.wait("!!document.querySelector('.plan-view [data-piece]')");
          const pieces = "[...document.querySelectorAll('.plan-view [data-piece]')].map(p => p.dataset.piece + p.querySelector('polygon').getAttribute('points')).sort().join()", before = JSON.stringify(await client.evaluate(pieces));
          await client.browser('find', 'role', 'button', 'click', '--name', 'Suggest', '--exact');
          await client.browser('select', '.suggest-form select', 'bathroom');
          await client.browser('click', '.suggest-form input[type=checkbox]');
          await client.browser('click', '.suggest-form button.suggest');
          await client.wait("document.querySelector('.suggestions article h3')?.textContent === 'Nothing to add'"); // the shipped layout is complete
          await client.browser('select', '.suggest-form select', 'living');
          await client.browser('click', '.suggest-form input[type=checkbox]');
          await client.browser('click', '.suggest-form button.suggest');
          await client.wait("!!document.querySelector('.suggestions article .option-plan .added')");
          await client.browser('click', '.suggestions article button.suggest');
          await client.wait(`${pieces} !== ${before}`);
          await capture('suggestions');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Close the suggestions');
          await client.browser('press', 'Control+z');
          await client.wait(`${pieces} === ${before}`);
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
        });
        if (name === 'desktop') await check('furniture is dragged, turned, added and marked on the plan', async () => {
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
          await client.wait("!!document.querySelector('.plan-view [data-piece]')");
          await client.browser('find', 'role', 'button', 'click', '--name', 'Zones', '--exact');
          await client.wait("['living work', 'living lounge', 'living dining', 'bedroom sleep'].every(z => document.querySelector(`.plan-view [data-zone=\"${z}\"]`))");
          await capture('zones');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Zones', '--exact');
          const pieces = () => client.evaluate("document.querySelectorAll('.plan-view [data-piece]').length");
          const at = id => client.evaluate(`(() => { const r = document.querySelector('.plan-view [data-piece="${id}"] polygon').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height }; })()`);
          const count = await pieces(), id = await client.evaluate("[...document.querySelectorAll('.plan-view [data-piece]')].find(g => { const r = g.querySelector('polygon').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).closest('[data-piece]') === g && r.width > r.height * 1.3; }).dataset.piece");
          const before = await at(id);
          const undoable = () => client.evaluate("!document.querySelector('[aria-label=Undo]').disabled");
          const steps = await undoable();
          await client.browser('mouse', 'move', String(before.x), String(before.y)); await client.browser('mouse', 'down', 'left'); await client.browser('mouse', 'up', 'left');
          assert.equal(await undoable(), steps, 'a click edits nothing');
          await client.browser('mouse', 'down', 'left'); await client.browser('mouse', 'move', String(before.x + 40), String(before.y), '--steps', '5');
          assert(await client.evaluate("document.querySelectorAll('.plan-view .gap').length > 0"), 'distances to the walls show while dragging');
          await capture('furniture-drag');
          await client.browser('mouse', 'up', 'left');
          assert.equal(await client.evaluate("!!document.querySelector('.plan-view .alignment')"), false);
          assert(Math.abs((await at(id)).x - before.x) > 25, 'the piece follows the pointer');
          await client.browser('press', 'r');
          const turned = await at(id);
          assert(Math.abs(turned.width - before.height) < 1.5, 'a quarter turn swaps width and depth');
          await client.browser('press', 'Control+d');
          await client.wait(`document.querySelectorAll('.plan-view [data-piece]').length === ${count + 1}`);
          await client.wait("!!document.querySelector('.plan-view .piece.flagged')"); // the copy overlaps its source
          assert.match(await client.evaluate("document.querySelector('.status-strip').textContent"), /^0 errors/);
          await capture('furniture-edit');
          for (let i = 0; i < 3; i++) await client.browser('press', 'Control+z');
          assert(Math.abs((await at(id)).x - before.x) < 1);
          // The same piece by keyboard, by its turning knob, and through the 3D view; each is one undo step.
          const field = label => client.evaluate(`Number([...document.querySelectorAll('.inspector-field')].find(l => l.firstElementChild.textContent === '${label}').querySelector('input').value)`);
          const near = (a, b, by, what) => assert(Math.abs(a - b) <= by, `${what}: ${a} is not ${b}`);
          const drag = async (from, to) => { await client.browser('mouse', 'move', String(from.x), String(from.y)); await client.browser('mouse', 'down', 'left'); await client.browser('mouse', 'move', String(to.x), String(to.y), '--steps', '6'); await client.browser('mouse', 'up', 'left'); };
          await client.browser('mouse', 'move', String(before.x), String(before.y)); await client.browser('mouse', 'down', 'left'); await client.browser('mouse', 'up', 'left');
          const [x, z, height] = [await field('X'), await field('Z'), await field('Height')];
          await client.browser('press', 'Shift+ArrowRight');
          near(await field('X'), x + .1, .001, 'Shift+Right moves 10 cm');
          await client.browser('press', 'Control+z');
          near(await field('X'), x, .001, 'one undo takes the nudge back');
          const knob = await client.evaluate("(() => { const r = document.querySelector('.turn-handle circle').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
          await drag(knob, { x: before.x - 60, y: before.y + 60 });
          near(await field('Rotation'), 45, 3, 'the knob turns the piece');
          await client.browser('press', 'Control+z');
          const camera = (await client.inspect()).camera, project = p => client.evaluate(`window.apartment.project(${JSON.stringify(p)})`);
          await drag(await project([x, height, z]), await project([x, height, z + .6]));
          near(await field('Z'), z + .6, .13, 'a 3D drag moves it along the floor');
          near(await field('X'), x, .13, 'and only there');
          // Within 1 cm: the camera may still be easing out of the pan before this.
          (await client.inspect()).camera.position.forEach((v, i) => near(v, camera.position[i], .01, 'the camera holds still'));
          await capture('furniture-3d-drag');
          await client.browser('press', 'Control+z');
          await drag(await project([x, height + .4, z]), await project([x, height + .9, z]));
          near(await field('Bottom'), .5, .06, 'the arrow raises it');
          await client.browser('press', 'Control+z');
          near(await field('Z'), z, .001, 'undone');
          // The catalogue: search, turn a picture, Enter places, and a drag drops a piece where it is let go.
          await client.browser('press', 'a');
          await client.wait("document.activeElement.matches('.catalogue-panel input')");
          const shown = () => client.evaluate("[...document.querySelectorAll('.catalogue-panel [data-item]')].map(b => b.dataset.item)");
          const picture = id => client.evaluate(`document.querySelector('.catalogue-panel [data-item="${id}"] canvas').toDataURL()`);
          await client.browser('keyboard', 'type', 'desk');
          await client.wait("document.querySelectorAll('.catalogue-panel [data-item]').length === 4");
          assert.deepEqual((await shown()).sort(), ['desk-100', 'desk-120', 'desk-80', 'desk-wall-fold']);
          const still = await picture('desk-100');
          assert(still.length > 4000, 'the picture is drawn');
          await client.evaluate("document.querySelector('.catalogue-panel [data-item=desk-100]').focus()");
          await client.wait(`document.querySelector('.catalogue-panel [data-item="desk-100"] canvas').toDataURL() !== ${JSON.stringify(still)}`);
          await client.browser('press', 'Enter');
          await client.wait(`document.querySelectorAll('.plan-view [data-piece]').length === ${count + 1}`);
          await client.browser('press', 'Control+z');
          assert.equal(await pieces(), count);
          await client.browser('focus', '.catalogue-panel input');
          await client.browser('press', 'Control+a'); await client.browser('press', 'Backspace');
          await client.wait("!!document.querySelector('.catalogue-panel [data-item=table-lamp]')");
          await capture('catalogue');
          // A lamp dragged over a table stands on it, and is selected.
          const lamp = await client.evaluate("(() => { const b = document.querySelector('.catalogue-panel [data-item=table-lamp]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
          await drag(lamp, await at('table'));
          await client.wait("!!document.querySelector('.plan-view [data-piece=table-lamp].stacked')");
          near(await field('Bottom'), .75, .001, 'the lamp is at table height');
          await capture('furniture-stacked');
          await client.browser('press', 'a');
          await client.wait("document.querySelectorAll('.catalogue-panel').length === 0");
          await client.browser('press', 'Control+z');
          await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          await client.wait("window.apartment.getState().twin.mode === 'live'");
        });
        await check('mood bar applies each mood with its devices and camera', async () => {
          for (const mood of ['Reading', 'Work', 'Evening', 'Movie']) {
            await client.browser('find', 'role', 'button', 'click', '--name', mood);
            await client.wait(`window.apartment.getState().twin.mood === '${mood.toLowerCase()}'`);
            await client.wait(`window.apartment.getState().render.frames > ${(await client.inspect()).render.frames + 3}`);
            await capture(`mood-${mood.toLowerCase()}`);
            const dark = await client.evaluate("document.querySelector('.twin-overlay').classList.contains('dark')");
            assert.equal(dark, mood !== 'Work', `${mood} overlay ink`);
          }
          const movie = await client.inspect();
          assert(movie.twin.devices['living-tv'].on && movie.twin.ambient < .3);
          assert(movie.camera.target.every((v, i) => Math.abs(v - movie.twin.focus.target[i]) < .05));
        });
        await check('device controls open from the list or the scene and drive state', async () => {
          await client.browser('find', 'role', 'button', 'click', '--name', 'Living light');
          await client.browser('focus', 'input[type=range]');
          await client.browser('press', 'Home');
          for (let i = 0; i < 4; i++) await client.browser('press', 'ArrowRight');
          await client.wait("Math.abs(window.apartment.getState().twin.devices['living-light'].brightness - .2) < 1e-6");
          assert.equal(await client.evaluate("document.querySelector('.device-panel output').textContent"), '20%');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Close device controls');
          await client.wait('window.apartment.getState().twin.selected === null');
          const tv = await client.evaluate('window.apartment.project([4.0, 0.95, 0.15])');
          if (name === 'narrow') await withTouch(client, async touch => {
            await touch('touchStart', [{ id: 1, ...tv }]);
            await touch('touchEnd', []);
          });
          else await client.browser('mouse', 'move', String(tv.x), String(tv.y)), await client.browser('mouse', 'down', 'left'), await client.browser('mouse', 'up', 'left');
          await client.wait("window.apartment.getState().twin.selected === 'living-tv'");
          await capture('device-controls');
          const reachable = await client.evaluate("[...document.querySelectorAll('.twin-overlay button, .twin-overlay input')].every(e => e.tabIndex >= 0 && (e.getAttribute('aria-label') || e.textContent.trim() || e.closest('label')))");
          assert(reachable, 'every overlay control is focusable and named');
          await client.browser('find', 'role', 'button', 'click', '--name', 'Close device controls');
        });
        await check('the dark theme is remembered, and text over the 3D view follows the sky', async () => {
          const look = () => client.evaluate("({ scheme: getComputedStyle(document.documentElement).colorScheme, over: getComputedStyle(document.querySelector('.viewport')).colorScheme, panel: getComputedStyle(document.querySelector('aside')).backgroundColor })");
          const choose = theme => client.evaluate(`[...document.querySelectorAll('[aria-label=Theme] button')].find(b => b.textContent === '${theme}').click()`);
          await choose('light');
          const light = await look();
          await choose('dark');
          await client.browser('reload');
          await client.ready();
          const dark = await look();
          assert.equal(dark.scheme, 'dark');
          assert.equal(dark.over, 'dark', 'no mood: the theme sets the sky');
          assert.notEqual(dark.panel, light.panel);
          await capture('dark');
          if (name === 'desktop') {
            await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'edit' })");
            await client.wait("!!document.querySelector('.plan-view')");
            await client.browser('find', 'role', 'button', 'click', '--name', 'Fit flat', '--exact');
            await client.evaluate("document.querySelector('.plan-view [data-id=exterior-11]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 560, clientY: 758 }))");
            await client.wait("!!document.querySelector('[role=menu]')");
            await capture('dark-edit');
            await client.browser('press', 'Escape');
            await client.evaluate("window.apartment.send({ type: 'SET_MODE', mode: 'live' })");
          }
          await client.browser('find', 'role', 'button', 'click', '--name', 'Work');
          await client.wait("window.apartment.getState().twin.mood === 'work'");
          assert.equal((await look()).over, 'light', 'a light mood sky takes dark text');
          await capture('dark-work-mood');
          await choose('auto');
          assert.equal((await look()).panel, light.panel);
          await client.browser('set', 'media', 'dark');
          assert.equal((await look()).panel, dark.panel, 'Auto follows the system while the app is open');
          await client.browser('set', 'media', 'light');
        });
        await check('source trace, responsive layout and healthy renderer', async () => {
          assert.equal(await client.evaluate('(async()=>{const r=await fetch("/source-plan.svg");return r.ok && (await r.text()).includes("<svg");})()'), true);
          const state = await client.inspect();
          assert.equal(state.horizontalOverflow, false, 'Page overflows horizontally');
          assert.equal(state.render.contextLost, false);
          assert(state.render.triangles > 0);
          profile.state = state;
        });
        await check('no browser errors', async () => {
          const errors = await client.browser('errors');
          const consoleLog = await client.browser('console');
          profile.errors = errors;
          profile.console = consoleLog;
          assert.deepEqual(errors.errors, []);
          assert.deepEqual(consoleLog.messages.filter(m => m.type === 'error'), []);
        });
        profile.ok = true;
      } catch (error) {
        profile.error = error.message;
        if (opened) {
          try { await capture('failure'); } catch { /* Keep the original failure. */ }
          try { profile.state = await client.inspect(); } catch { /* App may not have loaded. */ }
          try { profile.console = await client.browser('console'); } catch { /* Browser may have exited. */ }
          try { profile.errors = await client.browser('errors'); } catch { /* Browser may have exited. */ }
        }
      } finally {
        try { await client.browser('close'); }
        catch (error) { profile.cleanupError = error.message; profile.ok = false; }
      }
    }
    report.ok = report.profiles.every(profile => profile.ok);
  } catch (error) {
    report.error = error.message;
  } finally {
    if (server) await new Promise(resolve => server.httpServer.close(resolve));
    await writeFile(resolve(out, 'report.json'), JSON.stringify(report, null, 2));
  }
  return report;
}
