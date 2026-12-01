import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatPermissionEntry } from '../chat/controller/chat-thread-state';
import { useRequestToastPreferences } from './request-toast-preferences';
import { buildOptionResponse } from '../chat/gates/build-control-response';
import { makeController } from '../chat/controller/__tests__/acp-test-kit';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { OffloadRelease } from '../sessions/runtime/offload-release';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { RequestToasts } from './RequestToasts';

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
  afterEach(() => {
    cleanup();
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
      const view = render(<RequestToasts port={1} />);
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
        const button = screen.getByRole('button', { name: 'Allow once' });
        await act(async () => {
          if (first === 'session') void answerInSession();
          fireEvent.click(button);
          if (first === 'toast') void answerInSession();
        });
        expect(reply).toHaveBeenCalledTimes(2);
        expect(acpClient.respondCalls.map(({ id }) => id)).toEqual(['gate-tool']);
        expect(screen.queryByTestId('request-toast-stack')).toBeNull();

        raise('withdrawn');
        expect(screen.getByTestId('request-toast-stack')).toBeInTheDocument();
        act(() => acpClient.emitGateResolved(id, 'gate-withdrawn'));
        expect(screen.queryByTestId('request-toast-stack')).toBeNull();
        expect(acpClient.respondCalls).toHaveLength(1);
      } finally {
        view.unmount();
        ctrl.dispose();
      }
    },
  );

  it('closes on session end and hides the foreground session’s requests', () => {
    const view = render(<RequestToasts port={1} />);
    source.active = 'background';
    view.rerender(<RequestToasts port={1} />);
    expect(screen.queryByTestId('request-toast-stack')).toBeNull();
    source.active = 'foreground';
    view.rerender(<RequestToasts port={1} />);
    expect(screen.getByTestId('request-toast-stack')).toBeInTheDocument();
    source.items = [session('background', 'ended')];
    view.rerender(<RequestToasts port={1} />);
    expect(screen.queryByTestId('request-toast-stack')).toBeNull();
  });

  it.each([
    ['Switch session', 'acceptWorktreeOffer'],
    ['Stay here', 'dismissWorktreeOffer'],
  ] as const)('keeps an active session offer visible and handles %s', (label, action) => {
    source.active = 'background';
    const original = source.controllers.get('background') as { getState(): object };
    const handler = vi.fn(async () => {});
    const state = {
      ...original.getState(),
      worktreeOffers: {
        '/tmp/design': { branchName: 'design', worktreePath: '/tmp/design', detectedAt: 1 },
      },
    };
    source.controllers.set('background', { ...original, getState: () => state, [action]: handler });
    const view = render(<RequestToasts port={1} />);
    expect(screen.getByText('New worktree · background')).toBeInTheDocument();
    source.active = 'foreground';
    view.rerender(<RequestToasts port={1} />);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(handler).toHaveBeenCalledExactlyOnceWith('/tmp/design');
  });

  it('discovers a cold idle offer and shows restart progress until settlement', () => {
    source.items = [{ ...session('background'), custom: { status: 'active', hasPending: false } }];
    const path = '/tmp/design';
    const offer = { branchName: 'design', worktreePath: path, detectedAt: 1 };
    const listeners = new Set<() => void>();
    let offers: Record<string, typeof offer> = {};
    let switching: { phase: 'restarting' | 'settled'; worktreePath: string } | null = null;
    const publish = () => listeners.forEach((listener) => listener());
    source.controllers.set('background', {
      getState: () => ({ interactions: { permissions: emptyPermissions }, worktreeOffers: offers, switching }),
      subscribeState: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      subscribeLive: () => {
        offers = { [path]: offer };
        publish();
        return () => {};
      },
      acceptWorktreeOffer: async () => {
        switching = { phase: 'restarting', worktreePath: path };
        publish();
      },
      clearWorktreeSwitch: () => {
        switching = null;
        publish();
      },
    });
    const emptyPermissions = {};
    render(<RequestToasts port={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Switch session' }));
    expect(screen.getByRole('button', { name: 'Stay here' })).toBeDisabled();
    act(() => {
      offers = {};
      publish();
    });
    expect(screen.getByText('Switching worktree · background')).toBeInTheDocument();
    act(() => {
      switching = { phase: 'settled', worktreePath: path };
      publish();
    });
    expect(switching).toBeNull();
    expect(screen.queryByTestId('request-toast-stack')).toBeNull();
  });

  it('keeps observing offers after a mounted background probe is offloaded', () => {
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
    const view = render(<RequestToasts port={1} />);
    try {
      emit({ type: 'worktree.offer.raised', chatId, offer });
      expect(screen.getByText('New worktree · background')).toBeInTheDocument();
      const original = chatControllerRegistry.get(chatId);
      emit({ type: 'chat.offloaded', chatId });
      expect(chatControllerRegistry.get(chatId)).not.toBe(original);
      emit({ type: 'worktree.offer.raised', chatId, offer });
      expect(screen.getByText('New worktree · background')).toBeInTheDocument();
      emit({ type: 'worktree.offer.resolved', chatId, worktreePath, outcome: 'dismissed' });
      expect(screen.queryByTestId('request-toast-stack')).toBeNull();
    } finally {
      view.unmount();
      offload.dispose();
      chatControllerRegistry.disposeAll();
      subscribe.mockRestore();
      onEvent.mockRestore();
    }
  });

  it.each(["printf '%s' 'a  b'", 'אבג (abc)'])('keeps actionable command text in stored order: %s', (command) => {
    const entry = request('tool');
    entry.request = { ...entry.request, toolName: 'Bash', input: { command } };
    controller('background', entry);
    render(<RequestToasts port={1} />);
    expect(screen.getByRole('button', { name: 'Allow once' })).toBeEnabled();
    const text = screen.getByText(`Bash · ${command}`, { normalizer: (value) => value });
    expect(text).toHaveAttribute('dir', 'ltr');
    expect(text).toHaveClass('stored-order', 'whitespace-pre-wrap');
  });

  it('moves focus to the session summary when a focused card becomes grouped', () => {
    source.items = [session('background'), session('other')];
    controller('background', request('a'), request('b', 2));
    const publish = controller('other', request('c', 3));
    render(<RequestToasts port={1} />);
    screen.getAllByRole('button', { name: 'Allow once' })[0]!.focus();
    act(() => publish(request('c', 3), request('d', 4)));
    expect(screen.getAllByTestId('request-toast-session-group')[0]).toHaveFocus();
  });

  it('reads the canonical status when a stale local alias shares the session id', () => {
    const current = session('background');
    source.items = [
      current,
      {
        ...current,
        id: '__LOCALID_old',
        custom: { ...current.custom, hasPending: false },
      },
    ];
    render(<RequestToasts port={1} />);
    expect(screen.getByText('Tool Request · background')).toBeInTheDocument();
  });

  it('groups multiple requests by session and preserves their order', () => {
    source.items = [session('background'), session('other')];
    controller('background', request('b', 3), request('a', 1));
    controller('other', request('d', 4), request('c', 2));
    render(<RequestToasts port={1} />);
    expect(screen.getAllByTestId('request-toast-session-group').map((node) => node.textContent)).toEqual([
      'background · 2 pending requests',
      'other · 2 pending requests',
    ]);
  });
});
