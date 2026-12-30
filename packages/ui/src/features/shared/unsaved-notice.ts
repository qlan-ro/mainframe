import { mfToast } from '@/lib/toast';

const REOPEN_MS = 10_000;

/** Says that a form closed with something unsaved. Returns the way to end the notice early. */
export function showUnsaved(notice: string, reopen: () => void, ended?: () => void): () => void {
  const id = crypto.randomUUID();
  // The timer ends the notice: resting the pointer on it must not outlast what it reopens.
  const timer = setTimeout(() => end(ended), REOPEN_MS);
  function end(then?: () => void) {
    clearTimeout(timer);
    mfToast.dismissIfActive(id);
    then?.();
  }
  const onClick = () => end(reopen);
  mfToast.info(notice, { id, duration: Infinity, action: { label: 'Reopen', onClick } });
  return () => end();
}
