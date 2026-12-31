/**
 * Which project on another worker stands for a project here. Only a person
 * answers; nothing matches names or paths. The answer is remembered as a
 * Run on binding and rechecked against the worker on every use.
 */
import { create } from 'zustand';
import {
  confirmWorkerBinding,
  forgetWorkerBinding,
  getWorkerBinding,
  type BindingKey,
} from '@/features/sessions/run-on/worker-bindings';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { linkCopy, linkedCopy } from '@/features/cloud/linked-copy';
import { setCoordinatorWorker, type Origin, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

export interface ProjectQuestion {
  workerId: string;
  origin: Origin;
  originName: string;
  /** The project chosen before is gone from that worker. */
  missing: boolean;
  /** What the person can do instead of picking a project: start where they are, or make the project there. */
  otherwise?: 'run-here' | 'create';
}

export type Pending = ProjectQuestion & { resolve: (projectId: string | undefined) => void };

export const useProjectQuestion = create<{ pending: Pending | null }>(() => ({ pending: null }));

const keyOf = ({ workerId, origin }: Pick<ProjectQuestion, 'workerId' | 'origin'>): BindingKey => ({
  originWorkerId: origin.workerId,
  originProjectId: origin.projectId,
  workerId,
});

export function boundProject(workerId: string, origin: Origin): string | undefined {
  return getWorkerBinding(keyOf({ workerId, origin }));
}

/** Whether a session of `origin` may ask the bot: a bot without a project needs no link. */
export const isLinked = ({ workerId, projectId }: Pick<RemoteBot, 'workerId' | 'projectId'>, origin: Origin) =>
  projectId === NO_PROJECT || boundProject(workerId, origin) === projectId;

export function forgetBoundProject(workerId: string, origin: Origin): void {
  forgetWorkerBinding(keyOf({ workerId, origin }));
}

/** Two copies of one shared project stand for each other, so nobody has to say so. */
export function bindSharedCopy(workerId: string, origin: Origin): string | undefined {
  const projectId = linkedCopy(workerId, origin);
  if (projectId) confirmWorkerBinding(keyOf({ workerId, origin }), projectId);
  return projectId;
}

/** Resolves with the confirmed worker project, or `undefined` when the person cancels. */
export function askWorkerProject(question: ProjectQuestion): Promise<string | undefined> {
  useProjectQuestion.getState().pending?.resolve(undefined);
  return new Promise((resolve) => useProjectQuestion.setState({ pending: { ...question, resolve } }));
}

export function answerWorkerProject(projectId: string | undefined): void {
  const { pending } = useProjectQuestion.getState();
  if (pending == null) return;
  useProjectQuestion.setState({ pending: null });
  if (projectId) confirmWorkerBinding(keyOf(pending), projectId);
  pending.resolve(projectId);
}

/** The coordinator starts on the worker that asked, as if chosen in the project's settings. */
export function runHere({ origin }: Pending): void {
  setCoordinatorWorker(origin, origin.workerId);
  answerWorkerProject(undefined);
}

/** Makes the project on the other worker, linked to the same shared project when it has one, and answers with it. */
export async function createWorkerProject(question: Pending): Promise<void> {
  const { workerId, origin, originName } = question;
  const { id } = await (await workerApi(workerId)).createProject(originName);
  linkCopy(workerId, origin, id);
  if (useProjectQuestion.getState().pending === question) answerWorkerProject(id);
}
