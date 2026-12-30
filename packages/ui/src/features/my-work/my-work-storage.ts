export type PersonalItem = {
  kind: 'personal';
  todoId?: string;
  id: string;
  done: boolean;
  title: string;
  projectId: string | null;
};

export type TodayItem =
  | PersonalItem
  | {
      kind: 'assignment';
      id: string;
      done: boolean;
    };

function key(field: 'today' | 'memory', accountId: string | null): string {
  return `mf:my-work:${field}:${JSON.stringify(accountId)}`;
}

function isTodayItem(value: unknown): value is TodayItem {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !('done' in value) ||
    typeof value.done !== 'boolean' ||
    !('kind' in value)
  )
    return false;
  return (
    value.kind === 'assignment' ||
    (value.kind === 'personal' &&
      'title' in value &&
      typeof value.title === 'string' &&
      'projectId' in value &&
      (value.projectId === null || typeof value.projectId === 'string'))
  );
}

export function readToday(accountId: string | null): TodayItem[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key('today', accountId)) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isTodayItem) : [];
  } catch {
    return [];
  }
}

export function writeToday(accountId: string | null, items: TodayItem[]): void {
  const localItems = items.map((item) =>
    item.kind === 'assignment' ? { kind: item.kind, id: item.id, done: item.done } : item,
  );
  localStorage.setItem(key('today', accountId), JSON.stringify(localItems));
}

export function readGlobalMemory(accountId: string | null): string {
  try {
    return localStorage.getItem(key('memory', accountId)) ?? '';
  } catch {
    return '';
  }
}

export function writeGlobalMemory(accountId: string | null, text: string): void {
  const storageKey = key('memory', accountId);
  if (text.trim()) localStorage.setItem(storageKey, text);
  else localStorage.removeItem(storageKey);
}
