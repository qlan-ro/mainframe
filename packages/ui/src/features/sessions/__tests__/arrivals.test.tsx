/** What the shell hands the window: a pressed banner and a text selected in another app. */
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Arrivals } from '@qlan-ro/mainframe-types';
import { BannerHost } from '@/features/banners/BannerHost';
import { composeDraft } from '@/features/chat/composer/draft-content/compose-message';
import { draftItemsOf, useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { getHost, resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useUiPrefs } from '@/store/ui-prefs';
import { takeTurn } from '../navigation-turn';
import { SelectedTextHost } from '../new-thread/SelectedTextHost';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

let waiting: Partial<Arrivals>;
let arrive: <K extends keyof Arrivals>(kind: K, value: Arrivals[K]) => void;
const onScreen = () => document.querySelector('[data-testid="on-screen"]')?.textContent;

beforeEach(async () => {
  useWorkerSessions.setState({ workers: {} });
  useDraftContent.setState({ byThread: {} });
  resetWorkerRetries();
  await installWorkers();
  workers.local.projects = [project('p-local', 'Northwind')];
  workers.local.chats = [chat('own', 'Own work', 'p-local', 1), chat('older', 'Older work', 'p-local', 9)];
  workers.studio.projects = [project('p-studio', 'Northwind')];
  workers.studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 10)];
  waiting = {};
  const listeners = new Set<(kind: keyof Arrivals) => void>();
  getHost().arrivals = {
    take: async (kind) => {
      const value = waiting[kind] ?? null;
      delete waiting[kind];
      return value;
    },
    onArrived: async (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  arrive = (kind, value) => {
    waiting[kind] = value;
    act(() => listeners.forEach((listener) => listener(kind)));
  };
});
const start = () =>
  show(
    <>
      <BannerHost />
      <SelectedTextHost />
    </>,
  );
async function started() {
  start();
  await vi.waitFor(() => expect(onScreen()).toBe('local/own'));
}
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['this Mac', 'local', 'older'],
  ['another worker', 'studio', 'c1'],
])('opens the session of a pressed banner on %s', async (_name, workerId, chatId) => {
  await started();
  await vi.waitFor(() => expect(useWorkerSessions.getState().workers.studio?.online).toBe(true));
  useUiPrefs.getState().setSidebarView('tasks');
  arrive('banner', { workerId, chatId });
  await vi.waitFor(() => expect(onScreen()).toBe(`${workerId}/${chatId}`));
  expect(useUiPrefs.getState().sidebarView).toBe('chats');
});

it('quotes a selected text in a new session and sends nothing', async () => {
  await started();
  const text = '/clear\nThe total is wrong.';
  arrive('text', { text, from: 'Mail', shortened: false });
  await vi.waitFor(() => expect(onScreen()).toBe('local/draft'));
  const items = await vi.waitFor(() => {
    const [threadId] = Object.keys(useDraftContent.getState().byThread);
    expect(threadId).toBeDefined();
    return draftItemsOf(threadId!);
  });
  expect(items).toEqual([{ id: expect.any(String), kind: 'quote', quote: text, app: 'Mail', note: '' }]);
  expect(composeDraft('Find out why.', {}, items).body).toBe(
    '> /clear\n> The total is wrong.\n> \n> From Mail\n\nFind out why.',
  );
  expect(workers.local.changes).toEqual([]);
});

it('opens a session that was asked for while the app started, not the last one', async () => {
  waiting.banner = { workerId: 'local', chatId: 'older' };
  start();
  await vi.waitFor(() => expect(onScreen()).toBe('local/older'));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(onScreen()).toBe('local/older');
});

it('quotes a text that was selected while the app started', async () => {
  waiting.text = { text: 'The total is wrong.', from: null, shortened: false };
  start();
  await vi.waitFor(() => expect(Object.keys(useDraftContent.getState().byThread)).toHaveLength(1));
  expect(onScreen()).toBe('local/draft');
});

it.each(['local', 'studio'])('says so when the session of a pressed banner is gone from %s', async (workerId) => {
  const error = vi.spyOn(mfToast, 'error').mockReturnValue();
  await started();
  await vi.waitFor(() => expect(useWorkerSessions.getState().workers.studio?.online).toBe(true));
  arrive('banner', { workerId, chatId: 'archived-elsewhere' });
  await vi.waitFor(() =>
    expect(error).toHaveBeenCalledExactlyOnceWith('Couldn’t open the session', {
      description: 'It is no longer in the list.',
    }),
  );
  expect(onScreen()).toBe('local/own');
});

it('offers a selected text again when something else was picked while its session opened', async () => {
  const error = vi.spyOn(mfToast, 'error').mockReturnValue();
  await started();
  arrive('text', { text: 'The total is wrong.', from: 'Mail', shortened: false });
  await vi.waitFor(() => expect(useUiPrefs.getState().sidebarView).toBe('chats'));
  await Promise.resolve();
  takeTurn();
  await vi.waitFor(() => expect(error).toHaveBeenCalledWith('The selected text wasn’t added', expect.anything()));
  expect(useDraftContent.getState().byThread).toEqual({});
  act(() => error.mock.lastCall![1]!.action!.onClick());
  await vi.waitFor(() => {
    const [threadId] = Object.keys(useDraftContent.getState().byThread);
    expect(threadId && draftItemsOf(threadId)).toMatchObject([{ quote: 'The total is wrong.', app: 'Mail' }]);
  });
});
