/**
 * Run on (J27, J38): a draft goes to another of the person's workers. The
 * switch itself and the prose that goes along are the daemon switch's
 * (`draft-carry.ts`); this module keeps what the destination needs to know
 * about where the draft came from, and holds Send until the person has
 * confirmed which project there stands for the one here.
 */
import { watchPlace } from '../new-thread/draft-place';
import { create } from 'zustand';
import type { DaemonTarget, Project } from '@qlan-ro/mainframe-types';
import { getProjectFolders } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useProjectsStore } from '@/store/projects';
import { getDraftConfig, patchDraftConfig, useDraftConfig, type DraftCfg } from '../runtime/draft-config';
import type { DaemonSwitch, SwitchOptions } from '@/features/daemon/switch-options';
import { proseOnly, type LocalRest } from '@/features/chat/composer/draft-content/draft-rest';
import { takeTurn } from '../navigation-turn';
import { isCarriedDraft, useCarriedThread, watchDraft, type LeftDraft } from '../new-thread/draft-carry';
import { readCheckout, type CheckoutInfo } from './checkout';
import type { BindingKey } from './worker-bindings';

export interface RunOnOrigin {
  /** Memory only: a remote origin's target carries its token. */
  worker: DaemonTarget;
  setup?: DraftCfg;
  project?: { id: string; name: string; path: string; checkout?: CheckoutInfo; folderless?: boolean };
  /** What of the draft belongs there. */
  local?: LocalRest;
}

export interface RunOnHandoff {
  origin: RunOnOrigin;
  workerId: string;
  /** The worker project the person accepted, binding and checkout both. */
  acceptedProjectId?: string;
  /** The worker checkout target (project, folder, worktree) that was accepted. */
  acceptedTargetKey?: string;
  /** This worker's folder the person picked for each of the origin's additional folders, by index. */
  inputPicks?: { projectId: string; folders: (string | undefined)[] };
}

export function runOnTargetKey(
  draft: Pick<DraftCfg, 'projectId' | 'boundProjectPath' | 'worktreePath'> | undefined,
): string | undefined {
  if (draft?.projectId == null) return undefined;
  return JSON.stringify([draft.projectId, draft.boundProjectPath ?? null, draft.worktreePath ?? null]);
}

export const useRunOnStore = create<{ handoff: RunOnHandoff | null }>(() => ({ handoff: null }));

export function bindingKeyOf({ origin, workerId }: RunOnHandoff): BindingKey | undefined {
  return origin.project && { originWorkerId: origin.worker.id, originProjectId: origin.project.id, workerId };
}

/** A project that links no folder has no checkout to compare. One that can't be read counts as having one. */
async function isFolderless(port: number, setup: DraftCfg, project?: Project): Promise<boolean> {
  if (project?.kind !== 'named' || setup.boundProjectPath || setup.worktreePath) return false;
  return getProjectFolders(port, project.id).then(
    (folders) => folders.length === 0,
    () => false,
  );
}

async function snapshotOrigin(port: number, setup: DraftCfg | undefined): Promise<RunOnOrigin['project']> {
  const projectId = setup?.projectId;
  if (setup == null || projectId == null) return undefined;
  const project = useProjectsStore.getState().projects.find((p) => p.id === projectId);
  const origin = {
    id: projectId,
    name: project?.name ?? projectId,
    path: setup.boundProjectPath ?? project?.path ?? '',
  };
  if (await isFolderless(port, setup, project)) return { ...origin, folderless: true };
  const { boundProjectPath: folder, worktreePath } = setup;
  return { ...origin, checkout: await readCheckout(port, projectId, { folder, worktreePath }) };
}

export interface StartRunOnArgs {
  threadId: string;
  port: number;
  workerId: string;
  /** The registry's switch: the draft's prose goes along with it. */
  switchToWorker: (id: string, options: SwitchOptions) => Promise<void>;
}

/**
 * Opens the draft on `workerId`. Existing chats never move; only the open draft does, and only while it is
 * still the last thing the person picked.
 */
export async function startRunOn({ threadId, port, workerId, switchToWorker }: StartRunOnArgs): Promise<void> {
  const from = getActiveDaemon();
  if (from.id === workerId) return;
  const [isLatest, isOpen] = [takeTurn(), watchDraft(threadId)];
  const here = watchPlace(threadId);
  const isCurrent = () => isLatest() && isOpen() && here();
  const setup = getDraftConfig(threadId);
  const project = await snapshotOrigin(port, setup);
  if (!isCurrent()) return;
  // Leaving a project workspace releases its ticket; Back never reuses it.
  const worker = isWorkspace(from.id) ? { ...from, token: null } : from;
  const onLeave = (left?: LeftDraft) =>
    useRunOnStore.setState({ handoff: { origin: { worker, setup, project, local: left?.local }, workerId } });
  try {
    await switchToWorker(workerId, { carry: 'always', isCurrent, onLeave });
  } catch (error) {
    if (isCurrent()) throw error;
    console.warn('[run-on] a switch the person had moved on from failed', error);
  }
}

/** A project workspace's access ended when the draft left it, so there is nothing safe to go back to. */
export const canReturnFrom = (handoff: RunOnHandoff): boolean => !isWorkspace(handoff.origin.worker.id);

/** Back to the origin with what is in the draft now, in the project it had there. */
export function cancelRunOn(switchTo: DaemonSwitch): void {
  const handoff = useRunOnStore.getState().handoff;
  if (handoff == null || !canReturnFrom(handoff)) return;
  useRunOnStore.setState({ handoff: null });
  const { worker, setup, local = proseOnly() } = handoff.origin;
  void switchTo(worker, { carry: 'always', backTo: { local, setup } });
}

export function acceptRunOnProject(workerProjectId: string, targetKey?: string): void {
  useRunOnStore.setState((s) => ({
    handoff: s.handoff && {
      ...s.handoff,
      acceptedProjectId: workerProjectId,
      acceptedTargetKey: targetKey,
    },
  }));
}

/** Each of the origin's additional folders needs an explicit pick here; names never match them. */
export function pickRunOnInput(threadId: string, projectId: string, index: number, folder: string): void {
  const { handoff } = useRunOnStore.getState();
  if (handoff == null) return;
  const kept = handoff.inputPicks?.projectId === projectId ? handoff.inputPicks.folders : [];
  const folders = [...kept];
  folders[index] = folder;
  useRunOnStore.setState({ handoff: { ...handoff, inputPicks: { projectId, folders } } });
  const picked = folders.filter((f): f is string => f !== undefined);
  patchDraftConfig(threadId, { inputFolders: picked.length ? picked : undefined });
}

/** The picks for `projectId`, one per origin input, `undefined` where none is made yet. */
export function runOnInputPicks(handoff: RunOnHandoff, projectId: string | null | undefined): (string | undefined)[] {
  const count = handoff.origin.setup?.inputFolders?.length ?? 0;
  const { inputPicks } = handoff;
  const picks = inputPicks != null && inputPicks.projectId === projectId ? inputPicks.folders : [];
  return Array.from({ length: count }, (_, i) => picks[i]);
}

function inputsPending(handoff: RunOnHandoff, draft?: DraftCfg): boolean {
  const picks = runOnInputPicks(handoff, draft?.projectId);
  if (picks.length === 0) return false;
  if (picks.some((pick) => pick === undefined || pick === draft?.boundProjectPath)) return true;
  return JSON.stringify(picks) !== JSON.stringify(draft?.inputFolders ?? []);
}

type ThreadId = string | null | undefined;

function appliesTo(handoff: RunOnHandoff | null, threadId: ThreadId): handoff is RunOnHandoff {
  return handoff != null && threadId != null && isCarriedDraft(threadId) && getActiveDaemon().id === handoff.workerId;
}

const blocks = (handoff: RunOnHandoff, draft?: DraftCfg) => {
  if (handoff.origin.project == null) return false;
  if (draft?.projectId == null) return true;
  if (handoff.acceptedProjectId !== draft.projectId) return true;
  if (handoff.acceptedTargetKey !== undefined && handoff.acceptedTargetKey !== runOnTargetKey(draft)) return true;
  return inputsPending(handoff, draft);
};

/** The handoff the draft on screen arrived with, if it did. */
export function useRunOnHandoff(threadId: ThreadId): RunOnHandoff | null {
  const handoff = useRunOnStore((s) => s.handoff);
  const carried = useCarriedThread((s) => s.id === threadId);
  return threadId != null && carried && handoff?.workerId === getActiveDaemon().id ? handoff : null;
}

/** Send waits for a confirmed project, a checkout the person accepted and a pick for each additional folder. */
export function useRunOnBlocks(threadId: ThreadId): boolean {
  const handoff = useRunOnHandoff(threadId);
  const draft = useDraftConfig(threadId ?? null);
  return handoff != null && blocks(handoff, draft);
}

export function runOnBlocks(threadId: string): boolean {
  const { handoff } = useRunOnStore.getState();
  return appliesTo(handoff, threadId) && blocks(handoff, getDraftConfig(threadId));
}

/** The draft was sent: the handoff is over. */
export function endRunOn(threadId: string): void {
  if (appliesTo(useRunOnStore.getState().handoff, threadId)) useRunOnStore.setState({ handoff: null });
}
