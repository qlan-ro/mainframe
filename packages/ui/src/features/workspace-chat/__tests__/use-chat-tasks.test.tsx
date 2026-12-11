/** useChatTasks — the task list of a chat: what is kept of it, and when it is asked for again. */
import { answer, made, mount, open, pass, refuse, requests, row, AGES, type Hook } from './chat-tasks-fixture';
import { act } from '@testing-library/react';
import { expect, it } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';

it('asks once more for an agent the list leaves out, then lets it be until the next event', async () => {
  const hook = mount({ events: { 'bg-1': { kind: 'agent' } } });
  await answer(0);
  await pass(999);
  expect(made()).toBe(1);
  await pass(1);
  expect(made()).toBe(2);
  // A refusal in between is no second chance.
  await refuse(1);
  await pass(1_000);
  expect(made()).toBe(3);
  await answer(2);
  await pass(AGES);
  expect(made()).toBe(3);

  hook.event();
  expect(made()).toBe(4);
  await answer(3);
  // An event while it waits asks at once.
  hook.event();
  expect(made()).toBe(5);
  await answer(4);
  await pass(1_000);
  await answer(5, row('running'));
  expect(hook.statuses()).toEqual(['running']);
  await pass(AGES);
  expect(made()).toBe(6);
  hook.event();
  await answer(6);
  hook.set({ visible: false });
  await pass(AGES);
  expect(made()).toBe(7);
});

it.each([
  ['in front', { visible: false }, { visible: true }],
  ['on a new connection', { connected: false }, { connected: true }],
])('asks once more again for an agent the list leaves out, once %s', async (_, away, back) => {
  const hook = mount({ events: { 'bg-1': { kind: 'agent' } } });
  await answer(0);
  await pass(1_000);
  await answer(1);
  hook.set(away);
  hook.set(back);
  await answer(2);
  await pass(1_000);
  expect(made()).toBe(4);
  await answer(3);
  await pass(AGES);
  expect(made()).toBe(4);
});

it('does not ask again for other work the list leaves out', async () => {
  mount({ events: { a: { kind: 'bash' }, b: { kind: 'workflow' }, c: { kind: 'other' } } });
  await answer(0);
  await pass(AGES);
  expect(made()).toBe(1);
});

const stopped = row('stopped');
const nextRun = row('running', { startedAt: 2 });
const elsewhere = row('running', { toolUseId: 'call-2' });
it.each([
  ['a settled row, whatever is said of that run', [stopped], [row('running')], [stopped]],
  ['a settled row that is gone', [stopped], [], [stopped]],
  ['the next run of a settled task', [stopped], [nextRun], [nextRun]],
  ['the same task under another call beside the settled one', [stopped], [elsewhere], [stopped, elsewhere]],
  ['no running row that is gone', [row('running')], [], []],
])('keeps %s', async (_, before, after, kept) => {
  const hook = mount();
  expect(hook.get()).toEqual({ tasks: null, live: true });
  await answer(0, ...before);
  expect(hook.get()).toEqual({ tasks: before, live: true });
  hook.event();
  await answer(1, ...after);
  expect(hook.get().tasks).toEqual(kept);
});

it.each([
  ['chat', (hook: Hook) => hook.set({ chatId: 'other' }), { chatId: 'other', daemonId: 'local' }],
  [
    'daemon, whose chat has the same id',
    () => act(() => setActiveDaemon({ ...getActiveDaemon(), id: 'remote' })),
    { chatId: 'parent', daemonId: 'remote' },
  ],
])('never shows one’s rows for another %s', async (_, change, request) => {
  const hook = mount();
  await answer(0, row('failed'));
  hook.renders.length = 0;
  change(hook);
  expect(hook.renders.map(({ tasks }) => tasks)).toEqual(hook.renders.map(() => null));
  expect(requests[1]).toMatchObject(request);
  await answer(1, row('running'));
  expect(hook.statuses()).toEqual(['running']);
});

it('shares one request between the tabs of a chat: on showing, on an event and on a retry', async () => {
  const tabs = [mount(), mount()];
  mount({ chatId: 'other' });
  expect(requests.map(({ chatId }) => chatId)).toEqual(['parent', 'other']);
  await answer(1);
  await answer(0, row('running'));
  expect(tabs.map((tab) => tab.statuses())).toEqual([['running'], ['running']]);
  const events = {};
  for (const tab of tabs) tab.set({ events });
  expect(made()).toBe(3);
  await refuse(2);
  await pass(1_000);
  expect(made()).toBe(4);
  await answer(3, row('completed'));
  await pass(AGES);
  expect(made()).toBe(4);
  expect(tabs.map((tab) => tab.statuses())).toEqual([['completed'], ['completed']]);
});

const HIDDEN = ['hidden', (hook: Hook) => hook.set({ visible: false })] as const;
const CLOSED = ['closed', (hook: Hook) => hook.unmount()] as const;
it.each([HIDDEN, CLOSED])('goes on while one of two tabs is %s, and stops with the last', async (_, leave) => {
  const [one, two] = [mount(), mount()];
  leave(one);
  expect(open()).toBe(1);
  await answer(0, row('failed'));
  expect(two.statuses()).toEqual(['failed']);
  two.event();
  expect(made()).toBe(2);
  leave(two);
  expect(open()).toBe(1);
  await pass(AGES);
  expect(made()).toBe(2);
  // Nothing is remembered once no tab reads it.
  one.unmount();
  two.unmount();
  expect(mount().statuses()).toBeNull();
});

it.each([HIDDEN, CLOSED, ['disconnected', (hook: Hook) => hook.set({ connected: false })]] as const)(
  'gives up its request, and its retry, once the tab is %s',
  async (_, leave) => {
    leave(mount());
    expect(open()).toBe(0);
    await pass(AGES);
    expect(made()).toBe(1);
    expect(console.warn).not.toHaveBeenCalled();

    const retrying = mount({ chatId: 'other' });
    await refuse(1);
    leave(retrying);
    await pass(AGES);
    expect(made()).toBe(2);
  },
);

it('asks once more after a burst of events, once the first is answered, and not for a render that is none', async () => {
  const hook = mount();
  for (let i = 0; i < 3; i++) hook.event();
  expect(made()).toBe(1);
  await answer(0, row('running'));
  expect(hook.statuses()).toEqual(['running']);
  expect(made()).toBe(2);
  // An event waits for the retry, which answers it too.
  await refuse(1);
  hook.event();
  expect(made()).toBe(2);
  await pass(1_000);
  expect(made()).toBe(3);
  await answer(2, row('completed'));
  hook.set({});
  await pass(AGES);
  expect(made()).toBe(3);
});

it('waits longer after each refusal, and from the start again after an answer or in front', async () => {
  const hook = mount();
  await answer(0, row('running'));
  hook.event();
  await refuse(1);
  for (const wait of [1_000, 2_000, 4_000, 8_000, 10_000, 10_000]) {
    const before = made();
    await pass(wait - 1);
    expect(made()).toBe(before);
    await pass(1);
    expect(made()).toBe(before + 1);
    expect(hook.statuses()).toEqual(['running']);
    await refuse(before);
  }
  hook.set({ visible: false });
  hook.set({ visible: true });
  expect(made()).toBe(9);
  await refuse(8);
  await pass(1_000);
  await refuse(9);
  await pass(2_000);
  await answer(10, row('completed'));
  expect(hook.statuses()).toEqual(['completed']);
  hook.event();
  await refuse(11);
  await pass(1_000);
  expect(made()).toBe(13);
});

it('gives up a request that never answers before it asks again, and takes no late answer to it', async () => {
  const hook = mount();
  await pass(14_999);
  expect(open()).toBe(1);
  await pass(1);
  expect([made(), open()]).toEqual([1, 0]);
  await pass(1_000);
  expect([made(), open()]).toEqual([2, 1]);
  await answer(1, row('completed'));
  await answer(0, row('running'));
  expect(hook.statuses()).toEqual(['completed']);
  await pass(AGES);
  expect([made(), open()]).toEqual([2, 1]);
});
