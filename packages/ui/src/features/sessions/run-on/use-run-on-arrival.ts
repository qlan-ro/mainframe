/**
 * What a draft that arrived through Run on still needs at its destination:
 * a confirmed project there, then a look at that checkout next to the one it
 * came from. A remembered binding is rechecked against the worker's own
 * project list every time.
 */
import { useEffect, useSyncExternalStore, useRef, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { useDraftConfig } from '../runtime/draft-config';
import { useSelectDraftProject } from '../new-thread/use-select-draft-project';
import { useProjects } from '../use-projects';
import {
  compareCheckouts,
  NOTHING_TO_COMPARE,
  readCheckout,
  type CheckoutComparison,
  type CheckoutInfo,
} from './checkout';
import { acceptRunOnProject, bindingKeyOf, runOnTargetKey, useRunOnHandoff, type RunOnHandoff } from './run-on-handoff';
import { subscribeProjectLinks } from '../../cloud/workspace';
import { linkCopy, linkedCopy } from '../../cloud/linked-copy';
import { lacksCode } from '../../session-moves/landing';
import { bindWorkspaceProject } from '../../project-workers/workspace-project';
import { subscribeWorkerBindings, confirmWorkerBinding, getBindingBack, getWorkerBinding } from './worker-bindings';

export type RunOnArrival =
  | { kind: 'no-project' }
  | { kind: 'loading' }
  /** `empty` stands for the origin's project but has no code yet. */
  | { kind: 'choose'; projects: Project[]; missing: boolean; preselect?: string; empty?: Project }
  | { kind: 'checking'; project: Project }
  | {
      kind: 'confirm-checkout';
      project: Project;
      path?: string;
      checkout?: CheckoutInfo;
      comparison: CheckoutComparison;
    }
  | { kind: 'ready'; project: Project; path?: string; checkout?: CheckoutInfo; comparison: CheckoutComparison };

export interface RunOnArrivalView {
  handoff: RunOnHandoff;
  workerLabel: string;
  state: RunOnArrival;
  /** `added` when it was made here just now, so it is this worker's copy of a shared project too. */
  confirmProject: (projectId: string, added?: boolean) => void;
  acceptCheckout: () => void;
  /** Asks the worker again for what `loading` or `checking` waits for. */
  retry: () => void;
}

type CheckoutRead = { key: string; checkout?: CheckoutInfo };

function useWorkerCheckout(
  projectId: string | undefined,
  folder?: string,
  worktreePath?: string,
): [CheckoutRead | undefined, () => void] {
  const port = useDaemonPort();
  const daemonId = getActiveDaemon().id;
  const key =
    projectId == null ? null : JSON.stringify([daemonId, port, projectId, folder ?? null, worktreePath ?? null]);
  const [read, setRead] = useState<CheckoutRead>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (projectId == null || key == null) return;
    let live = true;
    void readCheckout(port, projectId, { folder, worktreePath }).then((checkout) => {
      if (live && getActiveDaemon().id === daemonId) setRead({ key, checkout });
    });
    return () => {
      live = false;
    };
  }, [port, daemonId, projectId, folder, worktreePath, key, attempt]);
  return [key != null && read?.key === key ? read : undefined, () => setAttempt((n) => n + 1)];
}

/** Puts the draft where its origin says, once: the confirmed project, or none when it had none. */
function useApplyOnce(handoff: RunOnHandoff | null, threadId: string | null, projectId: string | null | undefined) {
  const draft = useDraftConfig(threadId);
  const selectProject = useSelectDraftProject();
  const applied = useRef<RunOnHandoff | null>(null);
  useEffect(() => {
    if (handoff == null || draft != null || projectId === undefined || applied.current === handoff) return;
    applied.current = handoff;
    void selectProject(projectId);
  }, [handoff, draft, projectId, selectProject]);
}

function useProjectBinding(handoff: RunOnHandoff | null, projects: Project[], target?: string | null) {
  const selectProject = useSelectDraftProject();

  const key = handoff ? bindingKeyOf(handoff) : undefined;
  const originCopy = key && { workerId: key.originWorkerId, projectId: key.originProjectId };
  const linkedId = useSyncExternalStore(
    subscribeProjectLinks,
    () => key && originCopy && linkedCopy(key.workerId, originCopy),
  );
  const boundId =
    useSyncExternalStore(subscribeWorkerBindings, () => key && (getWorkerBinding(key) ?? getBindingBack(key))) ??
    linkedId;
  const bound = projects.find((p) => p.id === boundId && p.available !== false);
  const confirmProject = (projectId: string, added = false) => {
    if (key == null || originCopy == null) return;
    if (added && !projects.some((p) => p.id === linkedId)) linkCopy(key.workerId, originCopy, projectId);
    bindWorkspaceProject(projectId);
    confirmWorkerBinding(key, projectId);
    if (target !== projectId) void selectProject(projectId);
  };
  return { bound, boundId, confirmProject };
}

function useComparison(
  handoff: RunOnHandoff | null,
  onBound: boolean,
  checkout: CheckoutRead | undefined,
  workerLabel: string,
  target: string | undefined,
  targetKey: ReturnType<typeof runOnTargetKey>,
) {
  const origin = handoff?.origin;
  const comparison =
    onBound && checkout && origin?.project
      ? origin.project.folderless
        ? NOTHING_TO_COMPARE
        : compareCheckouts(origin.project.checkout, checkout.checkout, {
            origin: origin.worker.label,
            worker: workerLabel,
          })
      : undefined;
  const accepted =
    handoff != null &&
    handoff.acceptedProjectId === target &&
    (handoff.acceptedTargetKey === undefined || handoff.acceptedTargetKey === targetKey);
  const autoAccept = onBound && comparison != null && nothingToConfirm(comparison) && !accepted;
  useEffect(() => {
    if (autoAccept && target) acceptRunOnProject(target, targetKey);
  }, [autoAccept, target, targetKey]);

  return comparison;
}

export function useRunOnArrival(threadId: string | null): RunOnArrivalView | null {
  const handoff = useRunOnHandoff(threadId);
  const draft = useDraftConfig(threadId);
  const { projects, listed, reloadProjects } = useProjects();
  const { bound, boundId, confirmProject } = useProjectBinding(handoff, projects, draft?.projectId);
  const target = draft?.projectId ?? undefined;
  const targetFolder = draft?.boundProjectPath;
  const targetWorktree = draft?.worktreePath;
  const targetKey = runOnTargetKey(draft);
  const onBound = bound != null && target === bound.id;
  const [checkout, readAgain] = useWorkerCheckout(onBound ? target : undefined, targetFolder, targetWorktree);

  const origin = handoff?.origin;
  const empty = bound && lacksCode(bound) && origin?.project?.checkout?.isGitRepo !== false ? bound : undefined;
  const applyTo = origin?.project
    ? empty
      ? undefined
      : bound?.id
    : origin?.setup?.projectId === null
      ? null
      : undefined;
  useApplyOnce(handoff, threadId, applyTo);

  const workerLabel = getActiveDaemon().label;
  const comparison = useComparison(handoff, onBound, checkout, workerLabel, target, targetKey);
  if (handoff == null || origin == null) return null;
  const acceptCheckout = () => target && acceptRunOnProject(target, targetKey);
  const targetPath = targetWorktree ?? targetFolder ?? bound?.path;
  const state = arrivalState({
    handoff,
    listed,
    projects,
    bound,
    boundId,
    empty,
    target,
    targetKey,
    targetPath,
    checkout,
    comparison,
  });
  return {
    handoff,
    workerLabel,
    state,
    confirmProject,
    acceptCheckout,
    retry: listed ? readAgain : () => void reloadProjects(),
  };
}

/** Folders that can't be compared are not wrong: the panel says that the worker uses its own copy. */
const nothingToConfirm = ({ status }: CheckoutComparison) => status === 'match' || status === 'unavailable';

export interface StateInputs {
  handoff: RunOnHandoff;
  listed: boolean;
  projects: Project[];
  bound?: Project;
  boundId?: string;
  empty?: Project;
  target?: string;
  targetKey?: string;
  targetPath?: string;
  checkout?: { checkout?: CheckoutInfo };
  comparison?: CheckoutComparison;
}

export function arrivalState({
  handoff,
  listed,
  projects,
  bound,
  boundId,
  empty,
  target,
  targetKey,
  targetPath,
  checkout,
  comparison,
}: StateInputs) {
  if (handoff.origin.project == null) return { kind: 'no-project' } as const;
  if (!listed) return { kind: 'loading' } as const;
  if (bound == null || empty || target !== bound.id) {
    const usable = projects.filter((p) => p.available !== false);
    const missing = boundId != null && bound == null;
    return { kind: 'choose', projects: usable, missing, preselect: target, empty } as const;
  }
  if (checkout == null || comparison == null) return { kind: 'checking', project: bound } as const;
  const accepted =
    handoff.acceptedProjectId === bound.id &&
    (handoff.acceptedTargetKey === undefined || handoff.acceptedTargetKey === targetKey);
  const path = targetPath ?? bound.path;
  if (accepted) return { kind: 'ready', project: bound, path, checkout: checkout.checkout, comparison } as const;
  if (nothingToConfirm(comparison)) return { kind: 'checking', project: bound } as const;
  return { kind: 'confirm-checkout', project: bound, path, checkout: checkout.checkout, comparison } as const;
}
