import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatPermissionEntry } from '../chat/controller/chat-thread-state';
import { useRequestToastPreferences } from './request-toast-preferences';
import { RequestToasts } from './RequestToasts';

const source = vi.hoisted(() => ({
  items: [] as unknown[],
  active: 'foreground',
  controllers: new Map<string, unknown>(),
}));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (read: (state: unknown) => unknown) => read({ threadListItem: { remoteId: source.active } }),
}));
vi.mock('../chat/orchestration/use-session-items', () => ({ useSessionItems: () => source.items }));
vi.mock('@/features/sessions/runtime/use-chat-controller', () => ({
  useChatController: (id: string) => source.controllers.get(id),
}));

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
  function resolve(requestId: string) {
    const next = { ...state.interactions.permissions };
    delete next[requestId];
    state.interactions.permissions = next;
    for (const listener of listeners) listener();
  }
  const replyToPermission = vi.fn(async (response: { requestId: string }) => resolve(response.requestId));
  source.controllers.set(id, {
    subscribeLive: () => () => {},
    holdActive: () => () => {},
    subscribeState(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    replyToPermission,
  });
  return { resolve, replyToPermission };
}

describe('request toast sync', () => {
  beforeEach(() => {
    useRequestToastPreferences.setState({ enabled: { tool: true } });
    source.active = 'foreground';
    source.items = [session('background')];
    controller('background', request('tool'));
  });
  afterEach(() => {
    cleanup();
    source.controllers.clear();
    useRequestToastPreferences.persist.clearStorage();
  });

  it.each(['an in-session answer', 'agent withdrawal'])('closes on %s', () => {
    const chat = controller('background', request('tool'));
    render(<RequestToasts port={1} />);
    expect(screen.getByText('Tool Request · background')).toBeInTheDocument();
    act(() => chat.resolve('tool'));
    expect(screen.queryByTestId('request-toast-stack')).toBeNull();
    expect(chat.replyToPermission).not.toHaveBeenCalled();
  });

  it('answers through the session controller and removes the resolved request', () => {
    const chat = controller('background', request('tool'));
    render(<RequestToasts port={1} />);
    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
    expect(chat.replyToPermission).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ requestId: 'tool' }),
      'yes',
    );
    expect(screen.queryByTestId('request-toast-stack')).toBeNull();
  });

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
