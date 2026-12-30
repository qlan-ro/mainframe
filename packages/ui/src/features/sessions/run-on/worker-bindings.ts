/**
 * Which project on a worker stands for a project on the worker a draft came
 * from. Only a person confirms a binding; nothing matches names or paths.
 * Holds ids only, never a token.
 */
import { isWorkspace } from '@/lib/daemon/workspace';

const KEY = 'mf:worker-bindings';
const listeners = new Set<() => void>();

export function subscribeWorkerBindings(changed: () => void) {
  listeners.add(changed);
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) changed();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(changed);
    window.removeEventListener('storage', onStorage);
  };
}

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
    return;
  }
  for (const changed of listeners) changed();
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

/** Every confirmed binding, read-only. */
export function listWorkerBindings(): Array<BindingKey & { workerProjectId: string }> {
  return Object.entries(read()).flatMap(([key, workerProjectId]) => {
    try {
      const parsed: unknown = JSON.parse(key);
      if (!Array.isArray(parsed) || typeof workerProjectId !== 'string') return [];
      const [originWorkerId, originProjectId, workerId] = parsed as unknown[];
      if (![originWorkerId, originProjectId, workerId].every((v) => typeof v === 'string')) return [];
      return [
        { originWorkerId, originProjectId, workerId, workerProjectId } as BindingKey & { workerProjectId: string },
      ];
    } catch {
      return [];
    }
  });
}

/** The project there that was bound to this one, for the way back. Undefined when more than one was. */
export function getBindingBack({ originWorkerId, originProjectId, workerId }: BindingKey): string | undefined {
  const found = listWorkerBindings().filter(
    (b) => b.originWorkerId === workerId && b.workerId === originWorkerId && b.workerProjectId === originProjectId,
  );
  return found.length === 1 ? found[0]!.originProjectId : undefined;
}

export function forgetWorkerBinding(key: BindingKey): void {
  const bindings = read();
  unlink(bindings, key);
  write(bindings);
}
