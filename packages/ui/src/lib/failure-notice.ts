import { getActiveDaemon } from './daemon/active-daemon';
import { mfToast } from './toast';

/** One notice per action and place: raise each failure with `id`, so it replaces the last one, and `clear` on success. */
export function failureNotice(action: 'push' | 'pull' | 'switch' | 'launch', ...place: unknown[]) {
  const id = JSON.stringify(['failed', getActiveDaemon().id, action, ...place]);
  return { id, clear: () => mfToast.dismissIfActive(id) };
}
