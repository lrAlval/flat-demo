import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { normalizePath, type Plugin, type ViteDevServer } from 'vite';

// Dev-only save endpoint for the structure editor (#41, contract #11, ADR 0001/0004/0005).
// `apply: 'serve'` keeps it out of builds; the dev server binds 0.0.0.0, so every write is guarded.
export const SAVE_PATH = '/__data-save/measurements.json', STATUS_PATH = '/__data-save/status';

/** The file a save URL may write, or null: the Space, or one Design (ADR 0006). devices.json is never writable. */
export function routeOf(url = '') {
  if (url === SAVE_PATH) return { file: 'measurements.json', kind: 'space' as const };
  const design = /^\/__data-save\/designs\/([a-z0-9-]+)\.json$/.exec(url);
  return design ? { file: `designs/${design[1]}.json`, kind: 'design' as const, id: design[1] } : null;
}
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const MAX_BYTES = 1_000_000;

/** Why a save request must be refused, or null. Pure, so the guards are testable without sockets. */
export function refusal(req: { method?: string; remoteAddress?: string; origin?: string; host?: string; contentType?: string }) {
  if (req.method !== 'PUT') return { status: 405, error: 'PUT only' };
  if (!LOOPBACK.has(req.remoteAddress ?? '')) return { status: 403, error: 'Saving is allowed from this machine only' };
  if (req.origin && req.origin !== `http://${req.host}`) return { status: 403, error: 'Cross-origin save refused' };
  if (!req.contentType?.startsWith('application/json')) return { status: 415, error: 'application/json required' };
  return null;
}

/** The document as the file would hold it: 2-space JSON, a final newline, and the file's own line endings. */
export function serialize(body: unknown, existing: string) {
  const text = JSON.stringify(body, null, 2) + '\n';
  return existing.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;
}

/** Temp file, fsync, rename over the target; retries briefly when Windows holds the target open. */
export async function writeAtomic(target: string, text: string) {
  const tmp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const fd = openSync(tmp, 'wx');
  try { writeSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  for (let attempt = 0; ; attempt++) {
    try { renameSync(tmp, target); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt < 5 && (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES')) { await new Promise(r => setTimeout(r, 50 * (attempt + 1))); continue; }
      try { unlinkSync(tmp); } catch { /* the temp file may already be gone */ }
      throw error;
    }
  }
}

const send = (res: ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));

function readBody(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => { size += chunk.length; if (size > MAX_BYTES) reject(Object.assign(new Error('Body over 1 MB'), { status: 413 })); else chunks.push(chunk); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function dataSaveApi({ dataDir }: { dataDir: string }): Plugin {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    name: 'data-save-api',
    apply: 'serve',
    // A save must not reload the page under the editor: the editor already holds what it wrote.
    // shortcut: hand edits to measurements.json now need a manual browser refresh; watch again if that bites.
    config: () => ({ server: { watch: { ignored: [join(dataDir, 'measurements.json'), join(dataDir, 'designs/**')].map(p => p.replace(/\\/g, '/')) } } }),
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        if (req.url === STATUS_PATH) return req.method === 'GET' ? send(res, 200, { saveApi: 1 }) : send(res, 405, { error: 'GET only' });
        const route = routeOf(req.url);
        if (!route) return next();
        const refused = refusal({ method: req.method, remoteAddress: req.socket.remoteAddress, origin: req.headers.origin,
          host: req.headers.host, contentType: req.headers['content-type'] });
        if (refused) return send(res, refused.status, { error: refused.error });
        // One save at a time, so two writes never interleave.
        queue = queue.then(async () => {
          let candidate: unknown;
          try { candidate = JSON.parse(await readBody(req)); }
          catch (error) { return send(res, (error as { status?: number }).status ?? 400, { error: (error as Error).message }); }
          try {
            let warnings: unknown[] = [];
            if (route.kind === 'space') {
              const { validateMeasurements } = await server.ssrLoadModule('/src/validate-measurements.ts');
              const result = validateMeasurements(candidate);
              if (result.errors.length) return send(res, 422, { errors: result.errors, warnings: result.warnings });
              warnings = result.warnings;
            } else {
              // Shape only: whether a Design fits is the checker's verdict, shown in Design mode, not a save error.
              const { parseDesign, catalogue } = await server.ssrLoadModule('/src/designs.ts');
              try { parseDesign(candidate, catalogue); } catch (error) { return send(res, 422, { errors: [{ id: route.id, message: (error as Error).message }] }); }
              if ((candidate as { id?: string }).id !== route.id) return send(res, 422, { errors: [{ id: route.id, message: 'Design id must match its file name' }] });
            }
            const target = join(dataDir, route.file);
            await writeAtomic(target, serialize(candidate, existsSync(target) ? readFileSync(target, 'utf8') : ''));
            // The file is not watched, so drop Vite's cached copy or the next page load would show the old data.
            server.moduleGraph.onFileChange(normalizePath(target));
            // A new Design must also join the list of files the app imports by pattern.
            if (route.kind === 'design') server.moduleGraph.onFileChange(normalizePath(join(server.config.root, 'src/design-files.ts')));
            send(res, 200, { ok: true, warnings });
          } catch (error) {
            // A malformed Space makes the validator throw (for example a missing array): report, never crash the server.
            server.config.logger.error(`[data-save-api] ${(error as Error).stack ?? error}`);
            if (!res.headersSent) send(res, error instanceof TypeError ? 422 : 500, { errors: [{ id: 'document', message: (error as Error).message }] });
          }
        });
      });
    },
  };
}
