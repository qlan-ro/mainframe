import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { ApiRequestError } from '@/lib/api/http';
import { listTodos, type Todo, type UpdateTodoInput } from '@/lib/api/todos';
import { requestConfirm } from '@/lib/confirm-bridge';
import { useTodosStore } from '../use-todos-store';

type Changes = NonNullable<UpdateTodoInput['expected']>;
type Field = keyof Changes;

const names: Record<Field, string> = {
  title: 'title',
  body: 'description',
  status: 'status',
  resolution: 'status',
  type: 'type',
  priority: 'priority',
  labels: 'labels',
  assignees: 'assignees',
  milestone: 'milestone',
  dependencies: 'dependencies',
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function observed(todo: Todo, keys: Field[]): Changes {
  return Object.fromEntries(keys.map((key) => [key, todo[key] ?? null]));
}

async function confirmEdit(port: number, before: Todo, patch: UpdateTodoInput, keys: Field[]) {
  const current = sameWorkerCheck();
  const latest = (await listTodos(port, before.project_id)).find((task) => task.id === before.id);
  if (!current()) return;
  if (!latest) return null;
  const conflicts = keys.filter((k) => !same(before[k], latest[k]) && !same(latest[k], patch[k]));
  if (conflicts.length) {
    const fields = [...new Set(conflicts.map((k) => names[k]))].join(', ');
    const overwrite = await requestConfirm({
      title: 'Replace newer changes?',
      body: `Someone else edited the ${fields}. Save your version instead?`,
      confirmLabel: 'Replace changes',
    });
    if (!overwrite) return;
  }
  return observed(latest, keys);
}

export async function saveTaskEdit(port: number, before: Todo, patch: UpdateTodoInput) {
  const current = sameWorkerCheck();
  const keys = Object.keys(patch) as Field[];
  if (!keys.length) return before;
  const update = (expected: Changes) =>
    useTodosStore.getState().update(port, before.id, { ...patch, expected }, before.project_id);
  try {
    await update(observed(before, keys));
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 409) throw error;
    if (!current()) return;
    const confirmed = await confirmEdit(port, before, patch, keys);
    if (!confirmed) return confirmed;
    if (!current()) return;
    await update(confirmed);
  }
  return { ...before, ...patch };
}
