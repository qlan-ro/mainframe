/**
 * Which project on a worker stands for a project on the worker a draft came
 * from. Only a person confirms a binding; nothing matches names or paths.
 * Holds ids only, never a token.
 */
import { isWorkspace } from '@/lib/daemon/workspace';

const KEY = 'mf:worker-bindings';

export interface BindingKey {
  originWorkerId: string;
  originProjectId: string;
  workerId: string;
}

type Bindings = Record<string, string>;

const keyOf = ({ originWorkerId, originProjectId, workerId }: BindingKey): string =>
  JSON.stringify([originWorkerId, originProjectId, workerId]);

function read(): Bindings {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return parsed != null && typeof parsed === 'object' ? (parsed as Bindings) : {};
  } catch {
    return {};
  }
}

function write(bindings: Bindings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(bindings));
  } catch {
    /* storage unavailable: the person confirms again next time */
  }
}

/** The worker project confirmed for this origin project, if any. */
export function getWorkerBinding(key: BindingKey): string | undefined {
  const projectId = read()[keyOf(key)];
  return typeof projectId === 'string' ? projectId : undefined;
}

function reverse(key: BindingKey, project: string) {
  return { originWorkerId: key.workerId, originProjectId: project, workerId: key.originWorkerId };
}

function unlink(bindings: Bindings, key: BindingKey) {
  const prior = bindings[keyOf(key)];
  if (prior && (isWorkspace(key.workerId) || isWorkspace(key.originWorkerId))) {
    const back = keyOf(reverse(key, prior));
    if (bindings[back] === key.originProjectId) delete bindings[back];
  }
  delete bindings[keyOf(key)];
}

export function confirmWorkerBinding(key: BindingKey, workerProjectId: string): void {
  const bindings = read();
  unlink(bindings, key);
  if (isWorkspace(key.workerId) || isWorkspace(key.originWorkerId)) {
    const back = reverse(key, workerProjectId);
    unlink(bindings, back);
    bindings[keyOf(back)] = key.originProjectId;
  }
  bindings[keyOf(key)] = workerProjectId;
  write(bindings);
}

export function forgetWorkerBinding(key: BindingKey): void {
  const bindings = read();
  unlink(bindings, key);
  write(bindings);
}
