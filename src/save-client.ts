import type { Measurements } from './apartment-model';
import type { Finding } from './validate-measurements';

/** Write the draft through the dev save endpoint (#41). Throws with the server's reasons; never trusts a non-JSON reply. */
export async function saveSpace(draft: Measurements): Promise<{ warnings: Finding[] }> {
  const response = await fetch('/__data-save/measurements.json', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft),
  });
  // The SPA fallback answers unknown paths with index.html, so status alone proves nothing.
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Saving needs the dev server (npm run dev)');
  const body = await response.json();
  if (!response.ok) throw new Error(body.errors?.map((f: Finding) => f.message).join('; ') ?? body.error ?? `Save failed (${response.status})`);
  return body;
}
