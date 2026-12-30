import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERAL_DEFAULTS, type DaemonEvent } from '@qlan-ro/mainframe-types';
import { BannerHost } from '@/features/banners/BannerHost';
import { SHARED_MS, watchSessions } from '@/features/banners/session-banners';
import { getHost, resetHostForTesting } from '@/lib/host';
import { useSettingsStore } from '@/store/settings';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, shown, workers } from './workers-fixture';

const { local, studio } = workers;
const STUDIO = {
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: studio.baseUrl,
  token: 'studio-token',
} as const;

beforeEach(async () => {
  useWorkerSessions.setState({ workers: {} });
  resetWorkerRetries();
  await installWorkers();
  studio.projects = [project('p-studio', 'Northwind')];
  studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 10)];
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('raises a banner when a session on another worker asks for attention, and for nothing else', async () => {
  const notify = vi.spyOn(getHost(), 'notify').mockResolvedValue(true);
  show();
  await vi.waitFor(() => expect(studio.sockets.size).toBe(1));
  const send = (kind: string) =>
    studio.send({
      type: 'chat.notification',
      chatId: 'asks',
      level: 'success',
      title: 'Approval needed',
      body: 'Approve it',
      kind,
    } as DaemonEvent);
  send('task_complete');
  expect(notify).not.toHaveBeenCalled();
  send('attention_request');
  expect(notify).toHaveBeenCalledExactlyOnceWith('Approval needed', 'Approve it', {
    workerId: 'studio',
    chatId: 'asks',
  });
});

describe('with Settings never opened', () => {
  let notify: ReturnType<typeof vi.spyOn>;
  let stop: () => void;
  const { notifications } = GENERAL_DEFAULTS;
  const off = {
    ...GENERAL_DEFAULTS,
    notifications: { ...notifications, chat: { ...notifications.chat, taskComplete: false } },
  };
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useSettingsStore.setState(useSettingsStore.getInitialState(), true);
    notify = vi.spyOn(getHost(), 'notify').mockResolvedValue(true);
    local.projects = [project('p-local', 'Northwind')];
    local.chats = [chat('own', 'Own work', 'p-local', 1)];
    stop = watchSessions();
  });
  afterEach(() => stop());

  async function finish(worker: typeof studio, id: string) {
    await vi.waitFor(() => expect(worker.sockets.size).toBeGreaterThan(0));
    const now = new Date(Date.now() + 1000).toISOString();
    act(() => worker.update({ id, unreadAt: now, updatedAt: now }));
    await advance(SHARED_MS + 1000);
  }

  it.each([
    ['tells about a finished session when the switch is on', GENERAL_DEFAULTS, 1],
    ['stays silent when it was saved as off', off, 0],
  ])('%s', async (_name, general, times) => {
    local.general = general;
    show(<BannerHost />);
    await finish(studio, 'c1');
    expect(notify).toHaveBeenCalledTimes(times);
  });

  it('follows the switch of the worker it moved to', async () => {
    studio.general = off;
    show(<BannerHost />);
    await vi.waitFor(() => expect(useSettingsStore.getState().generalLoaded).toBe(true));
    await act(() => shown.switchTo({ ...STUDIO }));
    await finish(local, 'own');
    expect(notify).not.toHaveBeenCalled();
  });

  it('follows a switch turned off on the phone once another app is in front', async () => {
    show(<BannerHost />);
    await vi.waitFor(() => expect(useSettingsStore.getState().generalLoaded).toBe(true));
    local.general = off;
    act(() => void window.dispatchEvent(new Event('blur')));
    await finish(studio, 'c1');
    expect(notify).not.toHaveBeenCalled();
  });
});
