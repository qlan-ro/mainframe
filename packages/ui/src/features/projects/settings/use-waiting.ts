import { useKnownCloud } from '../../cloud/known';
import { useCloudView } from '../../cloud/view';
import { hasBinding, useSharedWork } from '../../cloud/workspace';

/** Why a shared project's Cloud settings aren't here. Nothing for a private project, or once they are. */
export type Waiting =
  { state: 'loading' | 'failed' } | { state: 'saved'; reason: 'offline' | 'expired'; savedAt: string };

export function useWaiting(localId: string): Waiting | undefined {
  'use no memo'; // The binding is read from localStorage, which the compiler would cache.
  const view = useCloudView();
  const account = useSharedWork()?.account;
  const known = useKnownCloud((s) => s.known);
  const person = account ?? known;
  if (!person || !hasBinding(person, localId)) return undefined;
  if (view.state === 'loading' || view.state === 'failed') return { state: view.state };
  if (view.state === 'saved') return { state: 'saved', reason: view.reason, savedAt: view.known.savedAt };
  return undefined;
}
