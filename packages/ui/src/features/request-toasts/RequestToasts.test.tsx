import { session, request, makeControllerFixture } from './request-fixture';
import { ready } from './test-ready';
import { useLayoutStore } from '@/store/layout';
import { useDelegatedGates } from '../chat/gates/delegated-gates-store';
import { endWriting, noteTyping } from '../chat/composer/writing';
import { forgetFailures, holdFailure } from './held-failures';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRequestToastPreferences } from './request-toast-preferences';
import { buildOptionResponse } from '../chat/gates/build-control-response';
import { makeController } from '../chat/controller/__tests__/acp-test-kit';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { OffloadRelease } from '../sessions/runtime/offload-release';
import { daemonWs } from '@/lib/daemon/ws-client';
import { useDirectory } from '../projects/bot-listings';
import { useProjectsStore } from '@/store/projects';
import type { DaemonEvent, Project } from '@qlan-ro/mainframe-types';
import { Toaster } from '@/components/ui/sonner';
import { shownToast } from '@/__tests__/shown-toast';
import { RequestToasts } from './RequestToasts';

// A component wrapper would memoise the children and skip rerenders.
const app = () => (
  <>
    <Toaster visibleToasts={5} />
    <RequestToasts port={1} />
  </>
);

const expectToasts = (count: number) =>
  waitFor(() =>
    expect(document.querySelectorAll('[data-sonner-toast]:not([data-removed="true"]) [data-request-key]')).toHaveLength(
      count,
    ),
  );
vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));

const source = vi.hoisted(() => ({ items: [] as unknown[], active: 'foreground', controllers: new Map() }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (read: (state: unknown) => unknown) => read({ threadListItem: { remoteId: source.active } }),
}));
vi.mock('../chat/orchestration/use-session-items', () => ({ useSessionItems: () => source.items }));

const controller = makeControllerFixture(source);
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
    // Let Sonner’s exit timer finish before teardown.
    await new Promise((resolve) => setTimeout(resolve, 250));
    vi.restoreAllMocks();
    source.controllers.clear();
    forgetFailures();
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
        const button = await ready('Allow once');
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
        act(() => acpClient.emitRequestCancelled(id, 'gate-withdrawn'));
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
    expect(await ready('Allow once')).toBeEnabled();
    const text = await screen.findByText(command, { normalizer: (value) => value });
    expect(text).toHaveAttribute('dir', 'ltr');
    expect(text).toHaveClass('stored-order', 'whitespace-pre-wrap');
  });

  it('waits while a message is written, then says in one notice who waits and what failed', async () => {
    noteTyping('foreground');
    source.items = [session('background'), session('other')];
    controller('other', request('tool'));
    render(app());
    act(() => holdFailure({ chatId: 'broken', session: 'Export statements' }));
    act(() => holdFailure({ chatId: 'broken-2', session: 'Import statements' }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await expectToasts(0);
    act(endWriting);
    await expectToasts(1);
    fireEvent.click(await ready('1 more waiting, 2 failed'));
    fireEvent.click(await screen.findByRole('button', { name: /Export statements\s*Failed/ }));
    expect(await screen.findByText('1 more waiting, 1 failed')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Export statements/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Import statements\s*Failed/ })).toBeVisible();
  });

  it('tells a failure alone when nothing waits', async () => {
    source.items = [];
    noteTyping('foreground');
    render(app());
    act(() => holdFailure({ chatId: 'broken', session: 'Export statements' }));
    expect(screen.queryByText('Export statements')).toBeNull();
    act(endWriting);
    await shownToast('Export statements');
  });

  it('shows only the oldest request, lets me pick another and put it aside without answering', async () => {
    source.items = [session('background'), session('other')];
    controller('background', request('b', 3), request('a', 1));
    const publish = controller('other', request('c', 2));
    render(app());
    const waiting = await ready('2 more waiting');
    await expectToasts(1);
    expect(screen.getByText('Tool request · background')).toBeVisible();
    fireEvent.click(waiting);
    fireEvent.click(await screen.findByRole('button', { name: /other/ }));
    expect(await screen.findByText('Tool request · other')).toBeVisible();
    fireEvent.click(await ready('Later'));
    act(() => publish(request('c', 2), request('d', 4)));
    expect(await screen.findByText('Tool request · background')).toBeVisible();
    expect(screen.getByText('2 more waiting')).toBeVisible();
  });

  it('keeps the request being read when an older request arrives late', async () => {
    source.items = [session('background'), session('older')];
    controller('background', request('new', 2));
    const publish = controller('older');
    render(app());
    await screen.findByText('Tool request · background');
    act(() => publish(request('old', 1)));
    await screen.findByText('1 more waiting');
    await shownToast('Tool request · background');
  });

  it('does not defer a second request on a double Later or a release from another toast', async () => {
    controller('background', request('a'), request('b', 2));
    render(app());
    await screen.findByText('1 more waiting');
    fireEvent.click(await ready('Later'));
    await waitFor(() => expect(screen.queryByText('1 more waiting')).toBeNull());
    fireEvent.click(screen.getByLabelText('Later'));
    await ready('Later');
    fireEvent.click(screen.getByLabelText('Later'), { detail: 1 });
    await expectToasts(1);
  });

  it('shows a request in the selected session when the workspace covers it', async () => {
    source.active = 'background';
    render(
      <>
        <div data-surface="chat" className="invisible" />
        {app()}
      </>,
    );
    await expectToasts(1);
  });

  it('names a bot with its project, as two projects can have a bot of the same name', async () => {
    const bots = [{ id: 'lead', name: 'Coordinator', coordinator: true, chatId: 'background' }];
    useDirectory.setState({ entries: new Map([['p', { loading: false, data: { bots } as never }]]) });
    useProjectsStore.setState({ projects: [{ id: 'p', name: 'Northwind' } as Project] });
    const item = session('background');
    source.items = [{ ...item, title: 'Coordinator', custom: { ...item.custom, projectId: 'p' } }];
    render(app());
    await expectToasts(1);
    expect(screen.getByText('Tool request · Northwind / Coordinator')).toBeInTheDocument();
    useDirectory.setState({ entries: new Map() });
    useProjectsStore.setState({ projects: [] });
  });

  it('pauses between requests when the first is answered', async () => {
    const publish = controller('background', request('a'), request('b', 2));
    render(app());
    await screen.findByText('1 more waiting');
    act(() => publish(request('b', 2)));
    await expectToasts(0);
    await expectToasts(1);
  });

  it('hides the request only while Home shows Needs you', async () => {
    const home = document.createElement('div');
    home.innerHTML = '<div data-testid="home-overview"><div data-testid="needs-you"></div></div>';
    document.body.append(home);
    try {
      render(app());
      home.setAttribute('inert', '');
      await expectToasts(1);
      home.removeAttribute('inert');
      await expectToasts(0);
    } finally {
      home.remove();
    }
  });

  it('avoids repeating a visible workspace chat or a delegated request in that chat', async () => {
    const previous = useLayoutStore.getState();
    try {
      render(app());
      await expectToasts(1);
      const show = (chatId: string) =>
        act(() =>
          useLayoutStore.setState({
            layout: { ...previous.layout, top: ['chat', 'workspace'] },
            run: {
              dir: 'v',
              flex: [1, 1],
              panes: [{ id: 'p', active: 't', tabs: [{ id: 't', title: 'Tab', kind: 'chat', chatId }] }],
            },
          }),
        );
      show('background');
      await expectToasts(0);
      show('parent');
      await expectToasts(1);
      act(() =>
        useDelegatedGates.getState().report({
          chatId: 'background',
          parentChatId: 'parent',
          taskId: 'task',
          topTaskId: 'task',
          title: 'Task',
          parentTitle: undefined,
          entries: [request('tool')],
          adapterId: undefined,
          mode: undefined,
          reply: vi.fn(),
        }),
      );
      await expectToasts(0);
    } finally {
      cleanup();
      useLayoutStore.setState(previous);
      useDelegatedGates.getState().clear('parent', 'task');
    }
  });
});
