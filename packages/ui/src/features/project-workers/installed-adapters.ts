export type InstalledAdapter = { id?: string; name: string };

/** The worker refused the ticket or token, as opposed to not answering. */
export class AccessRefused extends Error {}

function parse(body: unknown): InstalledAdapter[] {
  const list = body && typeof body === 'object' && 'data' in body ? body.data : undefined;
  if (!Array.isArray(list)) throw new Error('Unexpected answer from the worker.');
  return (list as Partial<InstalledAdapter & { installed: boolean }>[]).flatMap((entry) => {
    if (typeof entry?.name !== 'string' || !entry.name.trim() || typeof entry.installed !== 'boolean')
      throw new Error('Unexpected answer from the worker.');
    return entry.installed ? [{ id: entry.id, name: entry.name }] : [];
  });
}

/** The provider CLIs a worker finds, read straight from its address without making it active. */
export async function installedAdapters(origin: string, token: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(origin + '/api/adapters', {
    headers: { Authorization: 'Bearer ' + token },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (response.status === 401 || response.status === 403) throw new AccessRefused('The worker refused access.');
  if (!response.ok) throw new Error('The worker is unavailable.');
  return parse(await response.json());
}
