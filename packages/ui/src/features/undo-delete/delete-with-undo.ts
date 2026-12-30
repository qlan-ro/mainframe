/**
 * Deletes small things without a question. The thing disappears, a notice with
 * Undo names it for ten seconds, and only then is it deleted for good.
 *
 * The stored list decides: Undo takes an entry out before anything runs, and
 * nothing runs without its entry. An entry stays until its worker has answered,
 * so one left by a closed window is finished by the next (`resumeDeletes`).
 */
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { isDeleted, STORAGE_KEY, storeDeletes, storedDeletes, useDeletes, type PendingDelete } from './pending';
import { NotYet, runners, unanswered } from './runners';

export const UNDO_MS = 10_000;
const RETRY_MS = 30_000;
/** The window that shows the notice goes first; another one only steps in. */
const OTHER_WINDOW_MS = 5_000;
const TITLE_LENGTH = 60;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const running = new Map<string, Promise<void>>();
/** Those this window shows the notice for. */
const own = new Set<string>();
let closing = false;

const quoted = (title: string) =>
  `“${title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : title}”`;

const FAILED = { Deleted: 'Couldn’t delete', Removed: 'Couldn’t remove', Discarded: 'Couldn’t discard' };

function schedule(id: string, wait: number): void {
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => void finish(id), Math.max(0, wait)),
  );
}

function take(id: string): PendingDelete | undefined {
  const items = storedDeletes();
  const item = items.find((row) => row.id === id);
  if (item) storeDeletes(items.filter((row) => row.id !== id));
  return item;
}

/** One left by an earlier window waits for its worker: the person no longer watches it. */
async function run(item: PendingDelete, left: boolean): Promise<void> {
  try {
    await runners[item.kind](item);
    storeDeletes(
      storedDeletes().filter((row) => row.id !== item.id),
      item,
    );
  } catch (error) {
    // A closing window cuts the request off: the next start finishes it.
    if (closing) return;
    if (error instanceof NotYet || (left && unanswered(error))) return schedule(item.id, RETRY_MS);
    take(item.id);
    mfToast.error(`${FAILED[item.verb]} ${quoted(item.title)}`, { description: errorMessage(error) });
  }
}

function finish(id: string): Promise<void> {
  const under = running.get(id);
  if (under) return under;
  clearTimeout(timers.get(id));
  timers.delete(id);
  const left = !own.delete(id);
  if (!left) mfToast.dismiss(id);
  const item = storedDeletes().find((row) => row.id === id);
  if (!item) return Promise.resolve();
  const request = run(item, left).finally(() => running.delete(id));
  running.set(id, request);
  return request;
}

/** `onUndo` puts back what the list alone doesn't, such as a closed tab. */
export function deleteWithUndo(what: Omit<PendingDelete, 'id' | 'due'>, onUndo?: () => void): void {
  if (isDeleted(what)) return;
  const id = crypto.randomUUID();
  storeDeletes([...storedDeletes(), { ...what, id, due: Date.now() + UNDO_MS }]);
  own.add(id);
  schedule(id, UNDO_MS);
  const undo = () => {
    own.delete(id);
    clearTimeout(timers.get(id));
    if (!running.has(id) && take(id)) onUndo?.();
  };
  // The timer above ends the notice: resting the pointer on it must not outlast Undo.
  showUndo(what, undo, { id, duration: Infinity });
}

/** The same notice for what lives in this window or on this Mac and is already gone. */
export function showUndo(
  { verb, title }: Pick<PendingDelete, 'verb' | 'title'>,
  undo: () => void,
  options: { id?: string; duration?: number } = { duration: UNDO_MS },
): void {
  mfToast.success(`${verb} ${quoted(title)}`, { ...options, action: { label: 'Undo', onClick: undo } });
}

/** Ends the wait for what is about to be made anew, such as a tag of the same name. Rejects while one can't be deleted yet. */
export async function finishDeletes(matches: (item: PendingDelete) => boolean): Promise<void> {
  await Promise.all(
    storedDeletes()
      .filter(matches)
      .map(({ id }) => finish(id)),
  );
  const waiting = storedDeletes().find(matches);
  if (waiting) throw new Error(`${quoted(waiting.title)} isn’t deleted yet. Try again in a moment.`);
}

function waitForAll(): void {
  for (const { id, due } of storedDeletes()) if (!timers.has(id)) schedule(id, due + OTHER_WINDOW_MS - Date.now());
}

const readAgain = (event: StorageEvent) => {
  if (event.key === STORAGE_KEY) useDeletes.setState({ items: storedDeletes() });
};
const close = () => {
  closing = true;
  for (const id of [...own]) void finish(id);
};
const reopen = () => {
  closing = false;
  waitForAll();
};

/** Finishes what an earlier window left, and this one's when it closes. Returns the way to stop. */
export function resumeDeletes(): () => void {
  useDeletes.setState({ items: storedDeletes() });
  waitForAll();
  window.addEventListener('storage', readAgain);
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', reopen);
  return () => {
    window.removeEventListener('storage', readAgain);
    window.removeEventListener('pagehide', close);
    window.removeEventListener('pageshow', reopen);
  };
}
