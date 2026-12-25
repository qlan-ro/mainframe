import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatState, image, renderTranscriptPage } from './transcript-page.test-utils';

vi.mock('./rules-answer', () => ({ answerRules: vi.fn() }));
vi.mock('expo-haptics', () => ({ selectionAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../../lib/copy', () => ({ copyText: vi.fn() }));
vi.mock('../../../lib/auth', () => ({
  getActiveDaemonTarget: async () => ({ baseUrl: 'https://daemon.example', token: 'fixture-token' }),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A transcript page for chat `first`, opened with the viewer's running-steps choice. */
async function page(showRunningSteps: boolean, { acknowledged = true } = {}) {
  const view = renderTranscriptPage({ display: { showRunningSteps } });
  await view.emit({ type: 'ready' });
  if (acknowledged) await view.ack('init');
  const choose = (shown: boolean, generation = 'page') =>
    view.change({ generation, display: { showRunningSteps: shown } });
  return { ...view, choose };
}

it.each([true, false])('opens the chat with the viewer’s running-steps choice: %s', async (shown) => {
  const view = await page(shown, { acknowledged: false });
  expect(view.written()).toEqual([
    expect.objectContaining({ type: 'init', config: expect.objectContaining({ showRunningSteps: shown }) }),
  ]);
});

it('sends a changed choice to the open page, without opening the chat again', async () => {
  const view = await page(false);
  for (const showRunningSteps of [true, false]) {
    await view.choose(showRunningSteps);
    expect(view.written().at(-1)).toMatchObject({ type: 'preferences', showRunningSteps });
    await view.ack('preferences');
  }
  expect(view.types()).toEqual(['init', 'preferences', 'preferences']);
});

it('delivers the mentioned-files choice too, with the other as it was', async () => {
  const view = await page(true);
  await view.change({ display: { showRunningSteps: true, showMentionedFiles: true } });
  expect(view.written().at(-1)).toMatchObject({
    type: 'preferences',
    showRunningSteps: true,
    showMentionedFiles: true,
  });
});

it('opens a recovered page with the choice made while it loaded, and writes nothing else to it', async () => {
  const view = await page(false);
  await view.choose(false, 'reloaded');
  await view.choose(true, 'reloaded');
  await view.emit({ type: 'ready' });
  expect(view.types()).toEqual(['init', 'init']);
  expect(view.written()[1].config.showRunningSteps).toBe(true);
});

it('gives a changed choice to the open page while a send still waits for its reply', async () => {
  const view = await page(false);
  const send = view.request({ type: 'send', key: 'k1', text: 'Look at this', images: [image] });
  await act(async () => undefined);
  await view.choose(true);
  expect(view.types()).toEqual(['init', 'send', 'preferences']);
  expect(view.written().at(-1)).toMatchObject({ showRunningSteps: true });
  await view.ack('preferences');
  expect(send.settled.value).toBeUndefined();
});

it.each([
  ['refused', (view: Awaited<ReturnType<typeof page>>) => view.ack('preferences', { ok: false })],
  ['unanswered', () => act(async () => vi.advanceTimersByTimeAsync(35_000))],
])('writes a choice the page %s again on its next state, until it takes it', async (_what, miss) => {
  const view = await page(false);
  await view.choose(true);
  await miss(view);
  expect(view.types()).toEqual(['init', 'preferences']);
  await view.emit(chatState({ runState: 'running' }));
  expect(view.types()).toEqual(['init', 'preferences', 'preferences']);
  expect(view.written().at(-1)).toMatchObject({ showRunningSteps: true });
  await view.ack('preferences');
  await view.emit(chatState());
  expect(view.written()).toHaveLength(3);
});

it('brings a page up to a choice made while its init was on the way', async () => {
  const view = await page(false, { acknowledged: false });
  await view.choose(true);
  expect(view.types()).toEqual(['init']);
  await view.ack('init');
  expect(view.types()).toEqual(['init', 'preferences']);
  expect(view.written().at(-1)).toMatchObject({ showRunningSteps: true });
});

it.each(['before', 'after'])('restores grouping when the viewer reverses %s a lost reply times out', async (when) => {
  const view = await page(false);
  await view.choose(true);
  if (when === 'before') await view.choose(false);
  await act(async () => vi.advanceTimersByTimeAsync(35_000));
  if (when === 'after') await view.choose(false);
  expect(view.written().slice(1)).toMatchObject([
    { type: 'preferences', showRunningSteps: true },
    { type: 'preferences', showRunningSteps: false },
  ]);
  await view.ack('preferences');
  await view.emit(chatState());
  expect(view.written()).toHaveLength(3);
});

it('keeps an unanswered choice on the old page from triggering a resend on the new one', async () => {
  const view = await page(false);
  await view.choose(true);
  await view.choose(false, 'reloaded');
  await view.emit({ type: 'ready' });
  await view.ack('init');
  await view.emit(chatState());
  expect(view.types()).toEqual(['init', 'preferences', 'init']);
  expect(view.written().at(-1)).toMatchObject({ config: { showRunningSteps: false } });
});

it('delivers another change made while the page confirms the restored choice', async () => {
  const view = await page(false);
  await view.choose(true);
  await act(async () => vi.advanceTimersByTimeAsync(35_000));
  await view.choose(false);
  await view.choose(true);
  await view.ack('preferences');
  expect(view.written().slice(1)).toMatchObject([
    { showRunningSteps: true },
    { showRunningSteps: false },
    { showRunningSteps: true },
  ]);
});

it('waits for a fresh init after visiting another server without opening a chat', async () => {
  const view = await page(false);
  await view.change({ generation: 'other', chatId: undefined });
  await view.emit({ type: 'ready' });
  await view.change({ generation: 'page', chatId: 'first' });
  await view.emit({ type: 'ready' });
  await view.choose(true);
  expect(view.types()).toEqual(['init', 'init']);
  await view.ack('init');
  expect(view.types()).toEqual(['init', 'init', 'preferences']);
  expect(view.written().at(-1)).toMatchObject({ showRunningSteps: true });
});
