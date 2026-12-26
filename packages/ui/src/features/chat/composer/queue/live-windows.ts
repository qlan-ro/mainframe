/** Which windows of this app are open. A crash or a quit frees a window's lock, where a stored flag would stay. */
import { WINDOW_ID } from './held-row';

const PREFIX = 'mf:window:';

if (typeof navigator !== 'undefined' && navigator.locks) {
  void navigator.locks.request(`${PREFIX}${WINDOW_ID}`, () => new Promise<never>(() => {}));
}

export async function liveWindows(): Promise<ReadonlySet<string>> {
  if (typeof navigator === 'undefined' || !navigator.locks) return new Set();
  const { held = [] } = await navigator.locks.query();
  return new Set(held.flatMap(({ name }) => (name?.startsWith(PREFIX) ? [name.slice(PREFIX.length)] : [])));
}
