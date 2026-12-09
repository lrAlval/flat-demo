import type { Measurements } from './apartment-model';
import type { Design } from './designs';
import type { Finding } from './validate-measurements';

/** Write the draft through the dev save endpoint (#41). Throws with the server's reasons; never trusts a non-JSON reply. */
export const saveSpace = (draft: Measurements): Promise<{ warnings: Finding[] }> => put('/__data-save/measurements.json', draft);

async function put(url: string, document: unknown) {
  const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(document) });
  // The SPA fallback answers unknown paths with index.html, so status alone proves nothing.
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Saving needs the dev server (npm run dev)');
  const body = await response.json();
  if (!response.ok) throw new Error(body.errors?.map((f: Finding) => f.message).join('; ') ?? body.error ?? `Save failed (${response.status})`);
  return body;
}

/** Write one Design file through the dev save endpoint (ADR 0006). */
export async function saveDesign(design: Design): Promise<void> {
  await put(`/__data-save/designs/${design.id}.json`, design);
}
