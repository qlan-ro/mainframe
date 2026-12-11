import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { useRequestToastPreferences } from './request-toast-preferences';
import { buildOptionResponse } from '../chat/gates/build-control-response';
import { makeController } from '../chat/controller/__tests__/acp-test-kit';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { OffloadRelease } from '../sessions/runtime/offload-release';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { Toaster } from '@/components/ui/sonner';
import { RequestToasts } from './RequestToasts';

// A plain factory, not a component: the React Compiler would memoise a wrapper's
// children, and `rerender` would then never reach RequestToasts.
const app = () => (
  <>
    <Toaster visibleToasts={5} />
    <RequestToasts port={1} />
  </>
);

/** Request toasts on screen: sonner keeps a dismissed toast for its exit animation, marked removed. */
const liveToasts = () =>
  [...document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"])')].filter((toast) =>
    toast.querySelector('[data-request-key]'),
  );
const expectToasts = (count: number) =>
  waitFor(() =>
    expect(liveToasts().map((toast) => toast.querySelector('[data-title]')?.textContent)).toHaveLength(count),
  );
const groupToast = (title: string) =>
  liveToasts().find((toast) => toast.querySelector('[data-title]')?.textContent === title);

vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

const source = vi.hoisted(() => ({
  items: [] as unknown[],
  active: 'foreground',
  controllers: new Map<string, unknown>(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (read: (state: unknown) => unknown) => read({ threadListItem: { remoteId: source.active } }),
}));
vi.mock('../chat/orchestration/use-session-items', () => ({ useSessionItems: () => source.items }));

function session(id: string, status = 'active') {
  return { id, remoteId: id, title: id, status: 'regular', custom: { status, hasPending: true } };
}

function request(id: string, askedAt = 1): ChatPermissionEntry {
  return {
    requestId: id,
    askedAt,
    request: { requestId: id, toolUseId: id, suggestions: [], toolName: 'Read', input: { file_path: 'README.md' } },
    options: [{ optionId: 'yes', kind: 'allow_once', name: 'Allow once' }],
  };
}

function controller(id: string, ...entries: ChatPermissionEntry[]) {
  const listeners = new Set<() => void>();
  const state = {
    interactions: { permissions: Object.fromEntries(entries.map((entry) => [entry.requestId, entry])) },
    worktreeOffers: {},
    switching: null,
  };
  source.controllers.set(id, {
    subscribeLive: () => () => {},
    holdActive: () => () => {},
    subscribeState(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
  });
  return (...next: ChatPermissionEntry[]) => {
    state.interactions.permissions = Object.fromEntries(next.map((entry) => [entry.requestId, entry]));
    listeners.forEach((listener) => listener());
  };
}

const getOrCreate = chatControllerRegistry.getOrCreate.bind(chatControllerRegistry);

describe('request toast sync', () => {
  beforeEach(() => {
    vi.spyOn(chatControllerRegistry, 'getOrCreate').mockImplementation(
      (id, port) => (source.controllers.get(id) as ReturnType<typeof getOrCreate> | undefined) ?? getOrCreate(id, port),
    );
    useRequestToastPreferences.setState({ enabled: { tool: true } });
    source.active = 'foreground';
    source.items = [session('background')];
    controller('background', request('tool'));
  });
  afterEach(async () => {
    cleanup();
    // Sonner removes a dismissed toast on a 200 ms timer; let it fire while the
    // DOM still exists, or it lands after the environment is torn down.
    await new Promise((resolve) => setTimeout(resolve, 250));
    vi.restoreAllMocks();
    source.controllers.clear();
    useRequestToastPreferences.persist.clearStorage();
  });

  it.each(['session', 'toast'])(
    'sends one answer when the %s answers first and closes on daemon withdrawal',
    async (first) => {
      const id = 'background';
      const { ctrl, acpClient } = makeController(id);
      source.controllers.set(id, ctrl);
      await ctrl.load();
      const view = render(app());
      const raise = (requestId: string) => {
        const entry = request(requestId);
        act(() =>
          acpClient.emitPermissionRequest(`gate-${requestId}`, {
            sessionId: id,
            title: 'Read',
            options: entry.options,
            _meta: { '_mainframe.dev': { controlRequest: entry.request } },
          }),
        );
      };
      try {
        raise('tool');
        const reply = vi.spyOn(ctrl, 'replyToPermission');
        const entry = ctrl.getState().interactions.permissions.tool!;
        const answerInSession = () => ctrl.replyToPermission(buildOptionResponse(entry, entry.options[0]!), 'yes');
        const button = await screen.findByRole('button', { name: 'Allow once' });
        await act(async () => {
          if (first === 'session') void answerInSession();
          fireEvent.click(button);
          if (first === 'toast') void answerInSession();
        });
        expect(reply).toHaveBeenCalledTimes(2);
        expect(acpClient.respondCalls.map(({ id }) => id)).toEqual(['gate-tool']);
        await expectToasts(0);

        raise('withdrawn');
        await expectToasts(1);
        act(() => acpClient.emitGateResolved(id, 'gate-withdrawn'));
        await expectToasts(0);
        expect(acpClient.respondCalls).toHaveLength(1);
      } finally {
        view.unmount();
        ctrl.dispose();
      }
    },
  );

  it('shows a session’s request once despite a stale local alias, hides it in the foreground, and closes it when the session ends', async () => {
    const current = session('background');
    const alias = { ...current, id: '__LOCALID_old', custom: { ...current.custom, hasPending: false } };
    source.items = [current, alias];
    const view = render(app());
    expect(await screen.findByText('Tool Request · background')).toBeInTheDocument();
    await expectToasts(1);
    source.active = 'background';
    view.rerender(app());
    await expectToasts(0);
    // Back within sonner's exit animation: the toast returns and can still be dismissed.
    source.active = 'foreground';
    view.rerender(app());
    await expectToasts(1);
    source.items = [session('background', 'ended')];
    view.rerender(app());
    await expectToasts(0);
  });

  it('offers a worktree found by an idle session, active or not, and shows the switch until it settles', async () => {
    source.items = [{ ...session('background'), custom: { status: 'active', hasPending: false } }];
    source.active = 'background';
    const offer = { branchName: 'design', worktreePath: '/tmp/design', detectedAt: 1 };
    const listeners = new Set<() => void>();
    const state = { interactions: { permissions: {} }, worktreeOffers: {}, switching: null as object | null };
    const set = (next: Partial<typeof state>) => {
      Object.assign(state, next);
      listeners.forEach((listener) => listener());
    };
    const dismissWorktreeOffer = vi.fn(async () => {});
    source.controllers.set('background', {
      getState: () => state,
      subscribeState: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      subscribeLive: () => {
        set({ worktreeOffers: { [offer.worktreePath]: offer } });
        return () => {};
      },
      dismissWorktreeOffer,
      acceptWorktreeOffer: async (worktreePath: string) => set({ switching: { phase: 'restarting', worktreePath } }),
      clearWorktreeSwitch: () => set({ switching: null }),
    });
    const view = render(app());
    expect(await screen.findByText('New worktree · background')).toBeInTheDocument();
    source.active = 'foreground';
    view.rerender(app());
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay here' })));
    expect(dismissWorktreeOffer).toHaveBeenCalledExactlyOnceWith('/tmp/design');

    fireEvent.click(screen.getByRole('button', { name: 'Switch session' }));
    expect(await screen.findByText('Switching worktree · background')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stay here' })).toBeDisabled();
    act(() => set({ worktreeOffers: {} }));
    expect(await screen.findByText('Switching worktree · background')).toBeInTheDocument();
    act(() => set({ switching: { phase: 'settled', worktreePath: '/tmp/design' } }));
    expect(state.switching).toBeNull();
    await expectToasts(0);
  });

  it('keeps observing offers after a mounted background probe is offloaded', async () => {
    const chatId = 'background';
    const worktreePath = '/tmp/design';
    source.controllers.clear();
    useRequestToastPreferences.setState({ enabled: {} });
    const listeners = new Set<(event: DaemonEvent) => void>();
    const onEvent = vi.spyOn(daemonWs, 'onEvent').mockImplementation((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    });
    const subscribe = vi.spyOn(daemonWs, 'subscribe').mockImplementation(() => {});
    const offload = new OffloadRelease(daemonWs, {
      getThreadItems: () => [{ id: chatId, remoteId: chatId }],
      getMainThreadId: () => 'foreground',
      getTabChats: () => new Set(),
      detachItem: vi.fn(),
      markForStash: vi.fn(),
      disposeController: (id) => chatControllerRegistry.dispose(id),
    });
    const emit = (event: DaemonEvent) => act(() => [...listeners].forEach((listener) => listener(event)));
    const offer = { chatId, branchName: 'design', worktreePath, detectedAt: 1 };
    const view = render(app());
    try {
      emit({ type: 'worktree.offer.raised', chatId, offer });
      expect(await screen.findByText('New worktree · background')).toBeInTheDocument();
      const original = chatControllerRegistry.get(chatId);
      emit({ type: 'chat.offloaded', chatId });
      expect(chatControllerRegistry.get(chatId)).not.toBe(original);
      emit({ type: 'worktree.offer.raised', chatId, offer });
      expect(await screen.findByText('New worktree · background')).toBeInTheDocument();
      emit({ type: 'worktree.offer.resolved', chatId, worktreePath, outcome: 'dismissed' });
      await expectToasts(0);
    } finally {
      view.unmount();
      offload.dispose();
      chatControllerRegistry.disposeAll();
      subscribe.mockRestore();
      onEvent.mockRestore();
    }
  });

  it.each(["printf '%s' 'a  b'", 'אבג (abc)'])('keeps actionable command text in stored order: %s', async (command) => {
    const entry = request('tool');
    entry.request = { ...entry.request, toolName: 'Bash', input: { command } };
    controller('background', entry);
    render(app());
    expect(await screen.findByRole('button', { name: 'Allow once' })).toBeEnabled();
    const text = await screen.findByText(`Bash · ${command}`, { normalizer: (value) => value });
    expect(text).toHaveAttribute('dir', 'ltr');
    expect(text).toHaveClass('stored-order', 'whitespace-pre-wrap');
  });

  it('shows three requests apart and folds a fourth into one group per session, oldest first, keeping the focus', async () => {
    source.items = [session('background'), session('other')];
    controller('background', request('b', 3), request('a', 1));
    const publish = controller('other', request('c', 2));
    const order = (root: ParentNode) =>
      [...root.querySelectorAll('[data-request-key]')].map(
        (node) => JSON.parse(node.getAttribute('data-request-key')!)[2],
      );
    render(app());
    await waitFor(() => expect(order(document)).toEqual(['b', 'c', 'a']));
    expect(screen.queryByTestId('request-toast-session-group')).toBeNull();

    screen.getAllByRole('button', { name: 'Allow once' })[2]!.focus();
    act(() => publish(request('d', 4), request('c', 2)));
    await waitFor(() => expect(groupToast('background')?.querySelector('summary')).toHaveFocus());
    const groups = ['background', 'other'].map((chat) => {
      const toast = groupToast(chat)!;
      return [toast.querySelector('summary')!.textContent, ...order(toast)];
    });
    expect(groups).toEqual([
      ['2 pending requests', 'a', 'b'],
      ['2 pending requests', 'c', 'd'],
    ]);
  });
});
