import { expect, it } from 'vitest';
import { projectDisplayMessages, type ProjectionInput } from '../project-display';
import { ProjectionCache } from '../projection-cache';
import { FIRST_SEEN, message, toolCall } from './projection-fixtures';

function createProjection() {
  const cache = new ProjectionCache();
  return (items: ProjectionInput['items'], overrides: Partial<ProjectionInput> = {}) =>
    projectDisplayMessages({ chatId: 'chat', items, queued: [], firstSeenAt: () => FIRST_SEEN, ...overrides }, cache);
}

it('reuses settled messages when a separate container streams', () => {
  const project = createProjection();
  const settled = message('settled', 'finished');
  const before = project([settled, message('live', 'stream')]);
  const after = project([settled, message('live', 'streaming')]);

  expect(after[0]).toBe(before[0]);
  expect(after[1]).not.toBe(before[1]);
  expect(after[1]?.content[0]).toMatchObject({ text: 'streaming' });
});

it('invalidates an ancestor when a nested task gains, changes or loses a child', () => {
  const project = createProjection();
  const root = toolCall('root', {}, { subagent: true });
  const task = toolCall('task', {}, { subagent: true, parentToolCallId: root.id });
  const child = (text: string) => message('child', text, { parentToolCallId: task.id });
  const empty = project([root, task])[0];
  const added = project([root, task, child('first')])[0];
  const changed = project([root, task, child('second')])[0];
  const removed = project([root, task])[0];

  expect(added).not.toEqual(empty);
  expect(changed?.content[0]).toMatchObject({ calls: [{ calls: [{ text: 'second' }] }] });
  expect(removed).toEqual(empty);
});

it('keeps stopped variants stable and preserves the unmarked content', () => {
  const project = createProjection();
  const items = [message('assistant', 'partial reply')];
  const clean = project(items)[0];
  const stopped = project(items, { interrupted: true })[0];

  expect(stopped?.metadata?.interrupted).toBe(true);
  expect(project(items, { interrupted: true })[0]).toBe(stopped);
  expect(project(items)[0]).toBe(clean);
  expect(clean?.metadata?.interrupted).toBeUndefined();
});

it('invalidates when the timestamp fallback or image capability changes', () => {
  const project = createProjection();
  const items = [toolCall('read')];
  const before = project(items)[0];
  const later = project(items, { firstSeenAt: () => '2026-12-05T00:00:00.000Z' })[0];
  const lazy = project(items, { firstSeenAt: () => later!.timestamp, lazyToolImages: true })[0];

  expect(later?.timestamp).not.toBe(before?.timestamp);
  expect(lazy).not.toBe(later);
});
