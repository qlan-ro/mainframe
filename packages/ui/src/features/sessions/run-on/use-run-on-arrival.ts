/**
 * What a draft that arrived through Run on still needs at its destination:
 * a confirmed project there, then a look at that checkout next to the one it
 * came from. A remembered binding is rechecked against the worker's own
 * project list every time.
 */
import { useEffect, useReducer, useRef, useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { useDraftConfig } from '../runtime/draft-config';
import { useSelectDraftProject } from '../new-thread/use-select-draft-project';
import { useProjects } from '../use-projects';
import { compareCheckouts, readCheckout, type CheckoutComparison, type CheckoutInfo } from './checkout';
import { acceptRunOnProject, bindingKeyOf, runOnTargetKey, useRunOnHandoff, type RunOnHandoff } from './run-on-handoff';
import { bindWorkspaceProject } from '../../project-workers/workspace-project';
import { useFolderlessProject } from './use-folderless-project';
import { confirmWorkerBinding, getWorkerBinding } from './worker-bindings';

export type RunOnArrival =
  | { kind: 'no-project' }
  | { kind: 'loading' }
  | {
      kind: 'choose';
      projects: Project[];
      missing: boolean;
      preselect?: string;
      /** The chosen project has no folder to run in, while the origin's has a repository. */
      folderless?: boolean;
    }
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
  /** The project here that a cloned or added folder belongs to, instead of making another one. */
  folderless?: string;
  confirmProject: (projectId: string) => void;
  acceptCheckout: () => void;
}

type CheckoutRead = { key: string; checkout?: CheckoutInfo };

function useWorkerCheckout(
  project: Project | undefined,
  folder?: string,
  worktreePath?: string,
): CheckoutRead | undefined {
  const port = useDaemonPort();
  const daemonId = getActiveDaemon().id;
  const projectId = project?.id;
  const key =
    project && JSON.stringify([daemonId, port, projectId, project.path, folder ?? null, worktreePath ?? null]);
  const [read, setRead] = useState<CheckoutRead>();
  useEffect(() => {
    if (projectId == null || key == null) return;
    let live = true;
    void readCheckout(port, projectId, { folder, worktreePath }).then((checkout) => {
      if (live && getActiveDaemon().id === daemonId) setRead({ key, checkout });
    });
    return () => {
      live = false;
    };
  }, [port, daemonId, projectId, folder, worktreePath, key]);
  return key != null && read?.key === key ? read : undefined;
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

export function useRunOnArrival(threadId: string | null): RunOnArrivalView | null {
  const handoff = useRunOnHandoff(threadId);
  const draft = useDraftConfig(threadId);
  const { projects, listed } = useProjects();
  const selectProject = useSelectDraftProject();
  const [, rebound] = useReducer((n: number) => n + 1, 0);

  const key = handoff ? bindingKeyOf(handoff) : undefined;
  const boundId = key && getWorkerBinding(key);
  const bound = projects.find((p) => p.id === boundId && p.available !== false);
  const target = draft?.projectId ?? undefined;
  const targetFolder = draft?.boundProjectPath;
  const targetWorktree = draft?.worktreePath;
  const targetKey = runOnTargetKey(draft);
  const folderless = useFolderlessProject(handoff, projects, bound);
  const onBound = bound != null && target === bound.id;
  const checkout = useWorkerCheckout(onBound ? bound : undefined, targetFolder, targetWorktree);

  const origin = handoff?.origin;
  const applyTo = origin?.project ? bound?.id : origin?.setup?.projectId === null ? null : undefined;
  useApplyOnce(handoff, threadId, applyTo);

  const workerLabel = getActiveDaemon().label;
  const comparison =
    onBound && checkout && origin?.project
      ? compareCheckouts(origin.project.checkout, checkout.checkout, {
          origin: origin.worker.label,
          worker: workerLabel,
        })
      : undefined;
  const accepted =
    handoff != null &&
    handoff.acceptedProjectId === target &&
    (handoff.acceptedTargetKey === undefined || handoff.acceptedTargetKey === targetKey);
  const autoAccept = onBound && comparison?.differences.length === 0 && !accepted;
  useEffect(() => {
    if (autoAccept && target) acceptRunOnProject(target, targetKey);
  }, [autoAccept, target, targetKey]);

  if (handoff == null || origin == null) return null;
  const confirmProject = (projectId: string) => {
    if (key == null) return;
    bindWorkspaceProject(projectId);
    confirmWorkerBinding(key, projectId);
    rebound();
    if (target !== projectId) void selectProject(projectId);
  };
  const acceptCheckout = () => target && acceptRunOnProject(target, targetKey);
  const targetPath = targetWorktree ?? targetFolder ?? bound?.path;
  const state = arrivalState({
    handoff,
    listed,
    projects,
    bound,
    boundId,
    folderless,
    target,
    targetKey,
    targetPath,
    checkout,
    comparison,
  });
  return { handoff, workerLabel, state, folderless: folderless ?? undefined, confirmProject, acceptCheckout };
}

export interface StateInputs {
  handoff: RunOnHandoff;
  listed: boolean;
  projects: Project[];
  bound?: Project;
  boundId?: string;
  /** Undefined until it is known. */
  folderless?: string | null;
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
  folderless,
  target,
  targetKey,
  targetPath,
  checkout,
  comparison,
}: StateInputs) {
  if (handoff.origin.project == null) return { kind: 'no-project' } as const;
  if (!listed) return { kind: 'loading' } as const;
  if (bound == null || target !== bound.id) {
    const usable = projects.filter((p) => p.available !== false);
    return { kind: 'choose', projects: usable, missing: boundId != null && bound == null, preselect: target } as const;
  }
  if (folderless === bound.id && handoff.origin.project.checkout?.isGitRepo) {
    const usable = projects.filter((p) => p.available !== false && p.id !== bound.id);
    return { kind: 'choose', projects: usable, missing: false, folderless: true } as const;
  }
  if (folderless === undefined || checkout == null || comparison == null)
    return { kind: 'checking', project: bound } as const;
  const accepted =
    handoff.acceptedProjectId === bound.id &&
    (handoff.acceptedTargetKey === undefined || handoff.acceptedTargetKey === targetKey);
  const path = targetPath ?? bound.path;
  if (accepted) return { kind: 'ready', project: bound, path, checkout: checkout.checkout, comparison } as const;
  if (comparison.differences.length === 0) return { kind: 'checking', project: bound } as const;
  return { kind: 'confirm-checkout', project: bound, path, checkout: checkout.checkout, comparison } as const;
}
