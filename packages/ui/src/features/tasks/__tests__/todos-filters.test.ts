import { describe, it, expect } from 'vitest';
import { matchesFilters, sortTodos, extractAllLabels, newestFirst, NO_FILTERS } from '../todos-filters';
import type { Todo } from '@/lib/api/todos';
import type { TodoFilters, TodoSort } from '../todos-filters';

function makeTodo(overrides: Partial<Todo> & { id: string }): Todo {
  return {
    number: 1,
    project_id: 'proj-1',
    title: 'Default title',
    body: 'Default body',
    status: 'open',
    type: 'feature',
    priority: 'medium',
    labels: [],
    assignees: [],
    milestone: null,
    dependencies: [],
    order_index: 0,
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('matchesFilters', () => {
  it.each<[string, Partial<Todo>, Partial<TodoFilters>, boolean]>([
    ['empty filters pass everything', { type: 'bug', priority: 'high' }, {}, true],
    ['project in list', { project_id: 'a' }, { projects: ['a', 'b'] }, true],
    ['project not in list', { project_id: 'c' }, { projects: ['a', 'b'] }, false],
    ['whitespace search passes', { title: 'Anything' }, { search: '   ' }, true],
    ['title in any case', { title: 'Fix the SSO Login Bug' }, { search: 'sso login' }, true],
    ['a word the card does not have', { title: 'Refactor database layer' }, { search: 'login' }, false],
    ['a word only in the body', { title: 'Improve performance', body: 'login is slow' }, { search: 'login' }, false],
    ['number', { number: 27 }, { search: '27' }, true],
    ['number with its sign', { number: 27 }, { search: '#27' }, true],
    ['the end of another number', { number: 127 }, { search: '#27' }, false],
    ['type', { type: 'bug' }, { search: 'bug' }, true],
    ['priority', { priority: 'critical' }, { search: 'crit' }, true],
    ['label', { labels: ['authentication'] }, { search: 'auth' }, true],
    ['how it was closed', { status: 'done', resolution: 'wont_fix' }, { search: "won't" }, true],
    ['two words in two places', { type: 'bug', priority: 'high' }, { search: 'bug high' }, true],
    ['only one of two words', { type: 'bug', priority: 'low' }, { search: 'bug high' }, false],
    ['the end of a word', { title: 'A slow page' }, { search: 'low' }, false],
    ['a later word that starts with it', { title: 'A slow, low page' }, { search: 'low' }, true],
    ['part of a word with a dash', { title: 'Limit sign-in' }, { search: 'sign-in' }, true],
  ])('%s', (_name, todo, filters, expected) => {
    expect(matchesFilters(makeTodo({ id: 't', ...todo }), { ...NO_FILTERS, ...filters })).toBe(expected);
  });
});

const byPriority = (['high', 'critical', 'low', 'medium'] as const).map((p) => makeTodo({ id: p, priority: p }));
const byType = (['feature', 'bug', 'documentation'] as const).map((t) => makeTodo({ id: t, type: t }));
const byUpdated = [
  makeTodo({ id: 'a', updated_at: '2026-01-10T00:00:00.000Z' }),
  makeTodo({ id: 'b', updated_at: '2026-06-15T00:00:00.000Z' }),
  makeTodo({ id: 'c', updated_at: '2026-03-01T00:00:00.000Z' }),
];

describe('sortTodos', () => {
  it.each<[TodoSort, Todo[], string[]]>([
    [{ key: 'priority', dir: 'asc' }, byPriority, ['critical', 'high', 'medium', 'low']],
    [{ key: 'priority', dir: 'desc' }, byPriority, ['low', 'medium', 'high', 'critical']],
    [{ key: 'type', dir: 'asc' }, byType, ['bug', 'documentation', 'feature']],
    [{ key: 'type', dir: 'desc' }, byType, ['feature', 'documentation', 'bug']],
    [{ key: 'updated', dir: 'desc' }, byUpdated, ['b', 'c', 'a']],
    [{ key: 'updated', dir: 'asc' }, byUpdated, ['a', 'c', 'b']],
  ])('%o', (sort, todos, ids) => {
    expect(sortTodos(todos, sort).map((t) => t.id)).toEqual(ids);
  });

  it('returns a copy and leaves the input order alone', () => {
    const original = [makeTodo({ id: 'z', number: 99 }), makeTodo({ id: 'a', number: 1 })];
    expect(sortTodos(original, { key: 'number', dir: 'asc' }).map((t) => t.id)).toEqual(['a', 'z']);
    expect(original.map((t) => t.id)).toEqual(['z', 'a']);
  });
});

describe('extractAllLabels', () => {
  it('returns unique labels sorted, or [] when none exist', () => {
    const todos = [
      makeTodo({ id: 't1', labels: ['backend', 'auth'] }),
      makeTodo({ id: 't2', labels: ['frontend', 'auth'] }),
      makeTodo({ id: 't3', labels: ['backend'] }),
    ];
    expect(extractAllLabels(todos)).toEqual(['auth', 'backend', 'frontend']);
    expect(extractAllLabels([makeTodo({ id: 't4' })])).toEqual([]);
  });
});

describe('newestFirst', () => {
  it('orders by number desc, breaks ties on created_at desc, and does not mutate', () => {
    const input = [
      makeTodo({ id: 'one', number: 1 }),
      makeTodo({ id: 'old', number: 4, created_at: '2026-01-01T00:00:00Z' }),
      makeTodo({ id: 'two', number: 2 }),
      makeTodo({ id: 'new', number: 4, created_at: '2026-02-01T00:00:00Z' }),
    ];
    expect(newestFirst(input).map((t) => t.id)).toEqual(['new', 'old', 'two', 'one']);
    expect(input.map((t) => t.id)).toEqual(['one', 'old', 'two', 'new']);
  });
});
