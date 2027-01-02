import { movePendingNotes } from '@/features/editor/inline-comments/pending-notes-store';
import { watchOwner, requireOwner } from '../../chat/outbox/scope';
import { moveDraft, scope } from '../../chat/outbox/outbox';
import { archiveChat, discardChat } from '../../../lib/api/chats';
import { pendingCheckout } from '../../git/pending-checkouts';
import { useDraftReturnTarget } from '../new-thread/use-draft-return-target';
import { getDraftConfig, clearDraftConfig } from './draft-config';
import { useNewThreadReady } from './new-thread-ready-store';
import { markChatDiscarded } from './ghost-chat-queue';
import {
  applyDraftTuning,
  applyPendingWorktree,
  createDraftChat,
  requireInitializedDraft,
  type InitializedDraft,
} from './new-thread-creation-settings';

interface CreateWorkflow {
  current: () => boolean;
  cfg: InitializedDraft;
  port: number;
  chatId?: string;
  applyingWorktree: boolean;
  worktreeApplied: boolean;
  abandoned: boolean;
  archiveRequested: boolean;
  promise?: Promise<{ remoteId: string }>;
}

const workflows = new Map<string, CreateWorkflow>();
const lifecycleListeners = new Set<() => void>();

export function subscribeCreateLifecycle(listener: () => void): () => void {
  lifecycleListeners.add(listener);
  return () => {
    lifecycleListeners.delete(listener);
  };
}

function publishLifecycle(): void {
  for (const listener of lifecycleListeners) listener();
}

export function isCreatePending(localId: string): boolean {
  return workflows.get(localId)?.promise !== undefined;
}

function archiveAbandonedWorkflow(workflow: CreateWorkflow): void {
  if (!workflow.current() || !workflow.chatId || workflow.applyingWorktree || workflow.archiveRequested) return;
  workflow.archiveRequested = true;
  const chatId = workflow.chatId;
  const createdWorktree = workflow.cfg.pendingWorktree != null && workflow.cfg.worktreePath === undefined;
  const cleanup = workflow.cfg.temporary
    ? discardChat(workflow.port, chatId)
    : archiveChat(workflow.port, chatId, createdWorktree);
  void cleanup
    .then(() => {
      // Discards disappear from list responses, so the stale local entry needs explicit pruning.
      if (workflow.cfg.temporary) markChatDiscarded(chatId);
    })
    .catch((err: unknown) => console.warn('[new-thread-coordinator] abandon cleanup failed', { chatId, err }));
}

export function abandonCreateForLocal(localId: string): void {
  const workflow = workflows.get(localId);
  if (!workflow) return;
  workflows.delete(localId);
  workflow.abandoned = true;
  archiveAbandonedWorkflow(workflow);
  publishLifecycle();
}

// Boot routing also protects failed workflows retained for retry.
export function isCreateInFlight(localId: string): boolean {
  return workflows.has(localId);
}

function requireOwnedWorkflow(localId: string, workflow: CreateWorkflow): void {
  requireOwner(workflow.current);
  if (!workflow.abandoned && workflows.get(localId) === workflow) return;
  archiveAbandonedWorkflow(workflow);
  throw new Error('The new session was closed before it started.');
}

/** A branch the user picked for the project's folder may still be switching when the message is sent. */
function branchSwitch(cfg: InitializedDraft): Promise<boolean> | undefined {
  const inWorktree = cfg.temporary !== true && (cfg.worktreePath != null || cfg.pendingWorktree != null);
  return cfg.projectId == null || inWorktree ? undefined : pendingCheckout(cfg.projectId);
}

async function runWorkflow(localId: string, workflow: CreateWorkflow): Promise<{ remoteId: string }> {
  const { cfg, port } = workflow;
  requireOwnedWorkflow(localId, workflow);
  const switching = branchSwitch(cfg);
  if (switching) {
    const switched = await switching;
    requireOwnedWorkflow(localId, workflow);
    if (!switched) throw new Error('The branch wasn’t switched, so the session didn’t start.');
  }
  if (!workflow.chatId) workflow.chatId = (await createDraftChat(port, cfg)).id;
  requireOwnedWorkflow(localId, workflow);
  if (!workflow.worktreeApplied) {
    workflow.applyingWorktree = true;
    try {
      await applyPendingWorktree(port, workflow.chatId, cfg);
      workflow.worktreeApplied = true;
    } finally {
      workflow.applyingWorktree = false;
      if (workflow.abandoned) archiveAbandonedWorkflow(workflow);
    }
  }
  requireOwnedWorkflow(localId, workflow);
  let draft;
  do {
    draft = getDraftConfig(localId);
    const latest =
      draft && draft.projectId === cfg.projectId && draft.adapterId === cfg.adapterId
        ? requireInitializedDraft(localId, draft)
        : cfg;
    await applyDraftTuning(port, workflow.chatId, latest);
    requireOwnedWorkflow(localId, workflow);
  } while (draft !== getDraftConfig(localId));
  movePendingNotes(localId, cfg);
  clearDraftConfig(localId);
  useNewThreadReady.getState().clearReady(localId);
  // Both first-send callers converge here, including native adapter.initialize.
  useDraftReturnTarget.getState().clear();
  return { remoteId: workflow.chatId };
}

function newWorkflow(localId: string, port: number, taskKey: TaskLink): CreateWorkflow {
  const stored = getDraftConfig(localId);
  if (!stored) throw new Error(`new-thread-coordinator: no draft config for ${localId}`);
  const cfg = requireInitializedDraft(localId, stored);
  return {
    current: watchOwner(),
    cfg: {
      ...cfg,
      ...(taskKey && { taskKey }),
      ...(cfg.pendingWorktree ? { pendingWorktree: { ...cfg.pendingWorktree } } : {}),
    },
    port,
    applyingWorktree: false,
    worktreeApplied: false,
    abandoned: false,
    archiveRequested: false,
  };
}

type TaskLink = InitializedDraft['taskKey'];

/** `taskKey`: of the message that starts the session, whatever the draft was given since. */
export function createForLocal(localId: string, port: number, taskKey?: TaskLink): Promise<{ remoteId: string }> {
  if (workflows.get(localId)?.current() === false) workflows.delete(localId);
  const existing = workflows.get(localId);
  if (existing?.promise) return existing.promise;
  let workflow: CreateWorkflow;
  try {
    workflow = existing ?? newWorkflow(localId, port, taskKey);
  } catch (error) {
    return Promise.reject(error);
  }
  workflows.set(localId, workflow);
  const place = scope(localId, port);
  const promise = runWorkflow(localId, workflow).then(
    (result) => {
      requireOwner(workflow.current);
      if (workflows.get(localId) === workflow) workflows.delete(localId);
      moveDraft(localId, result.remoteId, place);
      publishLifecycle();
      return result;
    },
    (error: unknown) => {
      if (workflows.get(localId) === workflow) {
        workflow.promise = undefined;
        if (!workflow.chatId) workflows.delete(localId);
        publishLifecycle();
      }
      throw error;
    },
  );
  workflow.promise = promise;
  publishLifecycle();
  return promise;
}
