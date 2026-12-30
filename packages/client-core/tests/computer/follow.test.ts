import { expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { followComputer } from '../../src/computer/follow';

function rig(answers: (string | Error | Promise<string>)[]) {
  const heard = new Set<(event: DaemonEvent) => void>();
  const read = vi.fn(async () => {
    const next = answers.shift();
    if (next instanceof Error) throw next;
    return next!;
  });
  const onEvent = (listener: (event: DaemonEvent) => void) => {
    heard.add(listener);
    return () => heard.delete(listener);
  };
  const say = (event: object) => heard.forEach((listener) => listener(event as DaemonEvent));
  return { follower: followComputer(read, onEvent, 'chat'), read, say };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

it.each<[string, object, boolean]>([
  ['its own chat', { type: 'computer.updated', chatId: 'chat' }, true],
  ['the worker', { type: 'computer.updated' }, true],
  ['a new connection', { type: 'connection.ready' }, true],
  ['another chat', { type: 'computer.updated', chatId: 'other' }, false],
  ['something else', { type: 'chat.ended', chatId: 'chat' }, false],
])('reads again only for news of it: %s', async (_name, event, again) => {
  const { follower, say } = rig(['ready', 'active']);
  follower.subscribe(() => {});
  await settle();
  expect(follower.get().value).toBe('ready');
  say(event);
  await settle();
  expect(follower.get().value).toBe(again ? 'active' : 'ready');
});

it('ignores an answer that a later one overtook', async () => {
  let late = (_: string) => {};
  const slow = new Promise<string>((resolve) => (late = resolve));
  const { follower, say } = rig([slow, 'stopped']);
  follower.subscribe(() => {});
  say({ type: 'computer.updated', chatId: 'chat' });
  await settle();
  late('active');
  await settle();
  expect(follower.get().value).toBe('stopped');
});

it('keeps what it knew when a later read fails, and tells an error only while it knows nothing', async () => {
  const lost = new Error('offline');
  const { follower, read } = rig([lost, 'active', lost]);
  const stop = follower.subscribe(() => {});
  await settle();
  expect(follower.get()).toEqual({ error: lost });
  await follower.refresh();
  await follower.refresh();
  expect(follower.get()).toEqual({ value: 'active' });
  stop();
  expect(read).toHaveBeenCalledTimes(3);
});
