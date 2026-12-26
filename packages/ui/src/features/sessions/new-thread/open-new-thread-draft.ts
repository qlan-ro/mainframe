/**
 * openNewThreadDraft — the order-sensitive new-thread sequence (spec §2.4).
 *
 * Shared by generic New Session controls and actions that explicitly pass a project.
 * Every dependency is read fresh via `runtimeThreads.getState()` rather than
 * captured once, because a call site can unmount mid-await.
 *
 * Holds a `new-thread-switch-pending` claim across `switchToNewThread()` and
 * the activation poll, released in a `finally` before `initializeDraft` runs
 * (todo #375) — so `useSessionListRouter`'s automatic selections yield to
 * this switch instead of racing it and cancelling it out from under us.
 */
import { watchOwner } from '@/features/chat/outbox/scope';
import { draftGeneration } from './draft-generation';
import { isCreatePending } from '../runtime/new-thread-coordinator';
import { markDraftDiscarded } from './discarded-drafts';
import { beginNewThreadSwitch, isNewThreadSwitchPending, UNPICKED_PROJECT } from './new-thread-switch-pending';
export interface OpenNewThreadDraftDeps {
  /** Brings a project back to the sidebar, so the session started in it is listed. */
  showProject: (projectId: string) => void;
  /**
   * Widened to accept the aui `threads` scope as-is: it declares `newThreadId`
   * as `string | null`, `mainThreadId` as `string`, and `switchToNewThread()`
   * as `void` — narrower than the legacy thread-list runtime this replaced.
   */
  runtimeThreads: {
    getState: () => { newThreadId: string | null | undefined; mainThreadId: string | null };
    switchToNewThread: () => void | Promise<void>;
  };
  setReturnTarget: (id: string | null) => void;
  resetNewThreadDraft: (id: string | null | undefined) => void;
  initializeDraft: (args: { localId: string; projectId: string | null; adapterId?: string }) => Promise<unknown>;
  setText: (text: string) => void;
  mfToastError: (title: string, options: { description: string }) => void;
}

export interface OpenNewThreadDraftArgs {
  /** undefined = unpicked (Choose a project), null = No project, string = scoped project. */
  projectId?: string | null;
  adapterId?: string;
  prefill?: string;
}

const SWITCHED_DRAFT_POLL_INTERVAL_MS = 16;
const SWITCHED_DRAFT_POLL_BOUND_MS = 1000;

/**
 * `switchToNewThread()` owns the slot, but right after it resolves the slot
 * can still read as empty for one macrotask (assistant-ui 0.15's `threads`
 * scope, observed after a draft's first send commits it — spec §2.4). Poll
 * until the switched-to draft is observable and settled (`newThreadId` is the
 * active item), checking immediately first so an already-populated slot
 * resolves on the first read. Bounded so a slot that never settles fails
 * loudly instead of hanging.
 */
async function waitForSwitchedDraft(
  runtimeThreads: OpenNewThreadDraftDeps['runtimeThreads'],
  isCurrent: () => boolean,
): Promise<string | null> {
  const deadline = Date.now() + SWITCHED_DRAFT_POLL_BOUND_MS;
  while (isCurrent()) {
    const state = runtimeThreads.getState();
    if (state.newThreadId != null && state.newThreadId === state.mainThreadId) {
      return state.newThreadId;
    }
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, SWITCHED_DRAFT_POLL_INTERVAL_MS));
  }
  return null;
}

function prepareDraftSwitch({ runtimeThreads, setReturnTarget, resetNewThreadDraft }: OpenNewThreadDraftDeps): void {
  const preSwitch = runtimeThreads.getState();
  // Skip when the active thread already IS the new-thread slot (a second
  // trigger on the draft being initialized, todo #365) — keep the return
  // target recorded when the draft was first opened rather than overwriting
  // it with the draft itself, which would strand a discard on the draft.
  const draftId =
    preSwitch.newThreadId ??
    (preSwitch.mainThreadId && isCreatePending(preSwitch.mainThreadId) ? preSwitch.mainThreadId : null);
  if (!isNewThreadSwitchPending() && (draftId == null || draftId !== preSwitch.mainThreadId)) {
    setReturnTarget(preSwitch.mainThreadId ?? null);
  }

  resetNewThreadDraft(runtimeThreads.getState().newThreadId ?? draftId);
}

export async function openNewThreadDraft(args: OpenNewThreadDraftArgs, deps: OpenNewThreadDraftDeps): Promise<void> {
  const { projectId, adapterId, prefill } = args;
  const { showProject, runtimeThreads, initializeDraft, setText, mfToastError } = deps;

  if (projectId != null) showProject(projectId);

  prepareDraftSwitch(deps);
  const owner = watchOwner();
  const { isCurrent: latest, release } = beginNewThreadSwitch(projectId === undefined ? UNPICKED_PROJECT : projectId);
  const isCurrent = () => owner() && latest();
  let newThreadId: string | null;
  try {
    await runtimeThreads.switchToNewThread();
    newThreadId = await waitForSwitchedDraft(runtimeThreads, isCurrent);
  } finally {
    release();
  }
  if (!isCurrent()) return;
  if (newThreadId == null) {
    mfToastError('Couldn’t open a new session', {
      description: 'The new session never became active. Try again.',
    });
    return;
  }

  if (projectId === undefined) {
    // Prevent useActiveIdentity from bridging a prior draft's project on the reused local id.
    markDraftDiscarded(newThreadId);
    return;
  }

  const generation = draftGeneration(newThreadId);
  try {
    await initializeDraft({ localId: newThreadId, projectId, adapterId });
  } catch (error) {
    if (!isCurrent()) return;
    mfToastError('Couldn’t initialize session', {
      description: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  const active = runtimeThreads.getState();
  const sameSlot = active.mainThreadId === newThreadId && active.newThreadId === newThreadId;
  if (prefill !== undefined && sameSlot && isCurrent() && generation === draftGeneration(newThreadId)) setText(prefill);
}
