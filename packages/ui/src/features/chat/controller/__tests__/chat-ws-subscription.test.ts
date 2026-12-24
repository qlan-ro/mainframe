/**
 * The side-band WS subscription: when it subscribes and warms the transcript, which events pass, and
 * how the controller's session resume waits for that warm-up.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';

vi.mock('../../../../lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn(),
  trustWorkspace: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), permission: vi.fn() } }));

import { mfToast } from '@/lib/toast';
import { resumeChat, trustWorkspace } from '../../../../lib/api/chats';
import { ChatWsSubscription } from '../chat-ws-subscription';
import { CHAT_ID, PORT, makeController, makeFakeWs } from './acp-test-kit';

const WARM_UP = [PORT, CHAT_ID, { waitFor: 'transcript', initialWindow: true }];
const trustRequired = (chatId: string): DaemonEvent => ({ type: 'chat.trustRequired', chatId, projectPath: '/p' });
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resumeChat).mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('ChatWsSubscription', () => {
  function setup(connected = true) {
    const socket = { connected };
    const ws = makeFakeWs(socket);
    const subscribe = vi.spyOn(ws.fakeClient, 'subscribe');
    const unsubscribe = vi.spyOn(ws.fakeClient, 'unsubscribe');
    const events: DaemonEvent[] = [];
    const host = { disposed: false };
    const sub = new ChatWsSubscription({
      chatId: CHAT_ID,
      port: PORT,
      ws: ws.fakeClient,
      onEvent: (event) => events.push(event),
      onLive: () => {},
      isDisposed: () => host.disposed,
    });
    const setConnected = (value: boolean) => {
      socket.connected = value;
      ws.connectionListeners.forEach((listener) => listener());
    };
    return { sub, ws, host, events, subscribe, unsubscribe, setConnected };
  }

  it('subscribes and warms once, and passes events on until disposed or detached', () => {
    const { sub, ws, host, events, subscribe, unsubscribe } = setup();
    sub.attach();
    sub.attach();
    expect(subscribe.mock.calls).toEqual([[CHAT_ID]]);
    expect(vi.mocked(resumeChat).mock.calls).toEqual([WARM_UP]);

    ws.pushEvent({ type: 'subscribe:ack', chatId: CHAT_ID });
    expect(events).toEqual([]);
    ws.pushEvent({ type: 'subscribe:ack', chatId: 'other-chat' });
    expect(events).toEqual([{ type: 'subscribe:ack', chatId: 'other-chat' }]);

    host.disposed = true;
    ws.pushEvent(trustRequired(CHAT_ID));
    expect(events).toHaveLength(1);

    sub.detach();
    expect(unsubscribe.mock.calls).toEqual([[CHAT_ID]]);
    expect(() => ws.pushEvent(trustRequired(CHAT_ID))).toThrow('handler not yet registered');
  });

  it.each([
    ['after a drop, again', { connected: true, warmUp: 'done' }, 1],
    ['for the first time, not again', { connected: false, warmUp: 'done' }, 0],
    ['for the first time, again if the warm-up had failed', { connected: false, warmUp: 'failed' }, 1],
  ])('subscribes and warms when the socket opens %s', async (_case, { connected, warmUp }, times) => {
    if (warmUp === 'failed') vi.mocked(resumeChat).mockRejectedValueOnce(new Error('daemon not up yet'));
    const { sub, subscribe, setConnected } = setup(connected);
    sub.attach();
    await sub.whenTranscriptReady();
    vi.mocked(resumeChat).mockClear();
    subscribe.mockClear();

    if (connected) setConnected(false);
    expect(subscribe).not.toHaveBeenCalled();
    setConnected(true);

    expect(subscribe.mock.calls).toEqual(Array(times).fill([CHAT_ID]));
    expect(vi.mocked(resumeChat).mock.calls).toEqual(Array(times).fill(WARM_UP));
  });

  it('retries a warm-up that fails on an open socket once, and stops after that', async () => {
    vi.mocked(resumeChat).mockRejectedValue(new Error('daemon busy'));
    const { sub } = setup();
    sub.attach();
    await sub.whenTranscriptReady();
    await nextTask();
    expect(resumeChat).toHaveBeenCalledTimes(2);
  });

  it('only observes offers while idle, is a full viewer while active, and observes again on reconnect', () => {
    const { sub, ws, events, subscribe, unsubscribe, setConnected } = setup();
    sub.attach(false);
    expect(resumeChat).not.toHaveBeenCalled();
    const offers: DaemonEvent = { type: 'worktree.offer.snapshot', chatId: CHAT_ID, offers: [] };
    ws.pushEvent(offers);
    ws.pushEvent({ type: 'error', error: 'unrelated' });
    expect(events).toEqual([offers]);

    sub.setTranscriptWarmup(true);
    expect(resumeChat).toHaveBeenCalledTimes(1);
    sub.setTranscriptWarmup(false);
    setConnected(false);
    setConnected(true);
    sub.detach();

    expect(subscribe.mock.calls).toEqual([[CHAT_ID, true], [CHAT_ID], [CHAT_ID, true]]);
    expect(unsubscribe.mock.calls).toEqual([[CHAT_ID]]);
    expect(resumeChat).toHaveBeenCalledTimes(1);
  });
});

describe('the controller', () => {
  it.each([
    ['a chat opened', false, true],
    ['a chat opened and left meanwhile', false, false],
    ['a loaded chat switched to', true, true],
    ['a loaded chat switched to and left meanwhile', true, false],
  ])('resumes %s once the transcript is warm, if still active', async (_case, preloaded, stillActive) => {
    const { ctrl, acpClient } = makeController(CHAT_ID, { active: false });
    if (preloaded) await ctrl.load();
    let warmed!: () => void;
    vi.mocked(resumeChat).mockReturnValueOnce(new Promise<void>((resolve) => (warmed = resolve)));
    ctrl.subscribeLive();
    ctrl.setActive(true);
    const loaded = ctrl.load();
    await nextTask();
    expect(acpClient.resumeCalls).toHaveLength(0);

    if (!stillActive) ctrl.setActive(false);
    warmed();
    await loaded;
    await nextTask();
    expect(acpClient.resumeCalls).toHaveLength(stillActive ? 1 : 0);
    expect(ctrl.getState().loadState.type).toBe('ready');
    ctrl.dispose();
  });

  it('still reads the history when the warm-up fails', async () => {
    vi.mocked(resumeChat).mockRejectedValueOnce(new Error('warm-up failed'));
    const { ctrl, acpClient } = makeController();
    ctrl.subscribeLive();
    await ctrl.load();
    expect(acpClient.resumeCalls).toHaveLength(1);
    expect(ctrl.getState().loadState.type).toBe('ready');
    expect(console.warn).toHaveBeenCalled();
    ctrl.dispose();
  });

  it('asks to trust this chat’s untrusted workspace, without calling it a failure', () => {
    const { ctrl, ws } = makeController();
    ctrl.subscribeLive();
    const { runState } = ctrl.getState();
    ws.pushEvent(trustRequired('other-chat'));
    expect(mfToast.permission).not.toHaveBeenCalled();

    ws.pushEvent(trustRequired(CHAT_ID));
    expect(mfToast.permission).toHaveBeenCalledOnce();
    expect(mfToast.error).not.toHaveBeenCalled();
    expect(ctrl.getState().runState).toBe(runState);

    const { action } = vi.mocked(mfToast.permission).mock.calls[0]![1] as { action: { onClick: () => void } };
    action.onClick();
    expect(trustWorkspace).toHaveBeenCalledExactlyOnceWith(0, CHAT_ID);
  });
});
