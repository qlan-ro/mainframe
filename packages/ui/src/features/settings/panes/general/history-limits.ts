import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { cleanup, scopes, type Scope, type Counts } from './history-cleanup';

export const groups = ['archived', 'delegated', 'runs', 'todos', 'ended'] as const;
export type Group = (typeof groups)[number];
type Row = { scope: Scope; counts: Counts };
type Limit = { days: number; last: number; message: string; failed: boolean };
export type Limits = Partial<Record<Group, Limit>>;
export const ages = [30, 90, 180, 365];
const key = (id: string) => 'history-limits:' + id;
export function readLimits(id: string): Limits {
  try {
    return JSON.parse(localStorage.getItem(key(id)) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
export function saveLimit(id: string, group: Group, value?: Limit) {
  const next = { ...readLimits(id), [group]: value };
  localStorage.setItem(key(id), JSON.stringify(next));
  window.dispatchEvent(new Event('history-limits'));
}

export function previewGroup(port: number, group: Group, days: number) {
  const kinds: Scope[] = group === 'runs' ? ['runs', 'orphans'] : [group];
  return Promise.all(kinds.map(async (scope) => ({ scope, counts: await cleanup(port, scope, days) })));
}
export function total(rows: Row[]) {
  return rows.reduce((n, { counts: c }) => n + c.chats + c.todos + c.runs, 0);
}
const amount = (n: number, name: string) => n + ' ' + (n === 1 ? name.replace(/s( |$)/, '$1') : name);
export function describe(rows: Row[]) {
  return rows
    .flatMap(({ scope, counts: c }) => {
      const files = c.attachments ? ' with ' + amount(c.attachments, 'attached files') : '';
      return [
        c.runs && amount(c.runs, 'automation runs'),
        c.todos && amount(c.todos, 'completed tasks') + files,
        c.chats && amount(c.chats, scope === 'runs' ? 'automation sessions' : scopes[scope].toLowerCase()),
      ].filter(Boolean);
    })
    .join(' and ');
}

export async function removeRows(port: number, id: string, days: number, rows: Row[], valid = () => true) {
  for (const row of rows) {
    if (!total([row])) continue;
    if (getActiveDaemon().id !== id || !valid()) throw new Error('Selection changed');
    await cleanup(port, row.scope, days, row.counts.preview);
  }
}

export function result(days: number, rows: Row[], failed = false): Limit {
  const last = Date.now();
  const date = new Date(last).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const message = failed
    ? 'Cleanup failed on ' + date + '. Retrying tomorrow.'
    : total(rows)
      ? 'Deleted ' + total(rows) + ' on ' + date + '.'
      : 'Nothing to delete on ' + date + '.';
  return { days, last, message, failed };
}
const running = new Set<string>();
export async function runDaily(port: number, id: string) {
  if (running.has(id)) return;
  running.add(id);
  try {
    for (const group of groups) {
      const limit = readLimits(id)[group];
      if (!limit || !ages.includes(limit.days) || !(Date.now() - limit.last >= 86400000) || getActiveDaemon().id !== id)
        continue;
      const unchanged = () => readLimits(id)[group]?.last === limit.last && readLimits(id)[group]?.days === limit.days;
      try {
        const rows = await previewGroup(port, group, limit.days);
        await removeRows(port, id, limit.days, rows, unchanged);
        if (unchanged()) saveLimit(id, group, result(limit.days, rows));
      } catch {
        if (unchanged()) saveLimit(id, group, result(limit.days, [], true));
      }
    }
  } finally {
    running.delete(id);
  }
}
