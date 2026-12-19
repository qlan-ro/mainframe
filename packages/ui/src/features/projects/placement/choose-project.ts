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
import type { Origin } from './placement-store';

export interface ProjectQuestion {
  workerId: string;
  origin: Origin;
  originName: string;
  /** The project chosen before is gone from that worker. */
  missing: boolean;
}

type Pending = ProjectQuestion & { resolve: (projectId: string | undefined) => void };

export const useProjectQuestion = create<{ pending: Pending | null }>(() => ({ pending: null }));

const keyOf = ({ workerId, origin }: Pick<ProjectQuestion, 'workerId' | 'origin'>): BindingKey => ({
  originWorkerId: origin.workerId,
  originProjectId: origin.projectId,
  workerId,
});

export function boundProject(workerId: string, origin: Origin): string | undefined {
  return getWorkerBinding(keyOf({ workerId, origin }));
}

export function forgetBoundProject(workerId: string, origin: Origin): void {
  forgetWorkerBinding(keyOf({ workerId, origin }));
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
