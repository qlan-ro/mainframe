/** useChatTasks — how long the last list still says what runs. */
import { answer, made, mount, pass, refuse, requests, row, AGES } from './chat-tasks-fixture';
import { expect, it } from 'vitest';

it.each([
  ['refused', (at: number) => refuse(at)],
  ['left hanging', () => undefined],
])('counts 30 s from the latest list while every later request is %s, until one is answered', async (_, end) => {
  const hook = mount();
  await refuse(0);
  expect(hook.get()).toEqual({ tasks: null, live: false });
  await pass(1_000);
  await answer(1, row('running'));
  // A refusal made up for in time.
  hook.event();
  await refuse(2);
  expect(hook.live()).toBe(true);
  await pass(1_000);
  await answer(3, row('running'));
  await pass(AGES);
  expect(hook.live()).toBe(true);

  hook.event();
  await answer(4, row('running'));
  hook.event();
  for (let s = 0; s < 29; s++) {
    if (!requests[requests.length - 1]!.signal.aborted) await end(made() - 1);
    await pass(1_000);
  }
  await pass(999);
  expect(hook.get()).toEqual({ tasks: [row('running')], live: true });
  await pass(1);
  expect(hook.get()).toEqual({ tasks: [row('running')], live: false });
  await pass(16_000);
  await answer(made() - 1, row('running'));
  expect(hook.live()).toBe(true);
  // However old, while nothing is refused.
  await pass(AGES);
  hook.event();
  expect(hook.live()).toBe(true);
  await refuse(made() - 1);
  expect(hook.live()).toBe(false);
});

it('counts 30 s out of sight, and gives a list the daemon refuses to renew no more time', async () => {
  const hook = mount();
  await answer(0, row('running'));
  hook.set({ visible: false });
  hook.event();
  await pass(29_000);
  expect(made()).toBe(1);
  hook.set({ visible: true });
  expect(made()).toBe(2);
  expect(hook.get()).toEqual({ tasks: [row('running')], live: true });
  await answer(1, row('running'));
  hook.set({ visible: false });
  await pass(30_000);
  hook.set({ visible: true });
  expect(hook.live()).toBe(false);
  await answer(2, row('running'));
  expect(hook.live()).toBe(true);

  await pass(28_000);
  hook.event();
  await refuse(3);
  expect(hook.live()).toBe(true);
  hook.set({ visible: false });
  await pass(17_000);
  hook.set({ visible: true });
  expect(hook.live()).toBe(false);
});

it('counts nothing from before the connection was lost, nor before the first list over a new one', async () => {
  const hook = mount({ connected: false });
  expect(hook.get()).toEqual({ tasks: null, live: false });
  expect(made()).toBe(0);
  hook.set({ connected: true });
  expect(hook.live()).toBe(false);
  hook.set({ connected: false });
  hook.set({ connected: true });
  await answer(0, row('running'));
  expect(hook.get()).toEqual({ tasks: null, live: false });
  await answer(1, row('running'));
  expect(hook.get()).toEqual({ tasks: [row('running')], live: true });
  // Nor when it was lost behind another tab.
  hook.set({ visible: false });
  hook.set({ connected: false });
  hook.set({ connected: true });
  hook.set({ visible: true });
  expect(hook.live()).toBe(false);
  await answer(2);
  expect(hook.get()).toEqual({ tasks: [], live: true });
});
