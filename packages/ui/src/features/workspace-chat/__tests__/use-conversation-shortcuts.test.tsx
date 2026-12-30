/** ⌘⇧\\ opens recent chats beside the conversation. ⌘\\ closes the one in front without stranding a keyboard that was in it. */
import type { AssistantClient } from '@assistant-ui/react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useRecentChats } from '@/features/recent-chats/recent-chats';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { useConversationShortcuts } from '../use-conversation-shortcuts';

const chat = (id: string): RunTab => ({ id: `chat-${id}`, kind: 'chat', title: id, chatId: id, role: 'fork' });
const file: RunTab = { id: 'c1', kind: 'code', title: 'a.ts', path: 'a.ts' };

/** The window's landmarks, as the app marks them. */
function App({ threads }: { threads?: object }) {
  useShortcutDispatcher();
  useConversationShortcuts({ threads } as unknown as AssistantClient);
  const { layout, run } = useLayoutStore();
  return (
    <>
      <button type="button" data-tut="workspace">
        Workspace
      </button>
      <div role="tablist" aria-label="Workspace tabs">
        {run?.panes.map((pane) =>
          pane.tabs.map((t) => (
            <div key={t.id} role="tab" tabIndex={0} aria-selected={t.id === pane.active}>
              {t.title}
            </div>
          )),
        )}
      </div>
      {layout.top.includes('chat') && <textarea data-mf-composer-input="" aria-label="column" />}
      {run?.panes.map((pane) => (
        <section key={pane.id}>
          {pane.tabs
            .filter((t) => t.kind === 'chat')
            .map((t) => (
              <div key={t.id} data-conversation-tab={t.id === pane.active ? 'active' : 'hidden'}>
                <button type="button">{`Open ${t.chatId}`}</button>
                <textarea data-mf-composer-input="" aria-label={t.chatId} />
              </div>
            ))}
        </section>
      ))}
    </>
  );
}

const close = () =>
  act(() => void fireEvent.keyDown(document.activeElement!, { code: 'Backslash', key: '\\', metaKey: true }));

const column = () => screen.getByLabelText('column');
it.each<[string, (RunTab[] | RunTab)[], from: () => HTMLElement, to: () => HTMLElement, alone?: boolean]>([
  ['a composer to the conversation’s', [chat('fork')], () => screen.getByLabelText('fork'), column],
  ['a button to the conversation’s composer', [chat('fork')], () => screen.getByText('Open fork'), column],
  [
    'a composer to that of the chat that comes in front',
    [[chat('task'), chat('fork')]],
    () => screen.getByLabelText('fork'),
    () => screen.getByLabelText('task'),
  ],
  [
    'a composer to the tab that comes in front, with no chat on screen',
    [[file, chat('fork')]],
    () => screen.getByLabelText('fork'),
    () => screen.getByRole('tab', { name: 'a.ts' }),
    true,
  ],
  ...(
    [
      ['elsewhere', [[file, chat('fork')]], () => screen.getByText('Workspace')],
      ['nowhere', [chat('fork')], () => document.body],
      ['another pane’s chat', [chat('fork'), chat('task')], () => screen.getByText('Open task')],
    ] as const
  ).map(([name, panes, at]) => [`${name} nowhere else`, panes, at, at] as never),
])('⌘\\ closes the chat tab in front, and the keyboard goes from %s', (_, panes, from, to, alone) => {
  useLayoutStore.setState({
    sessions: new Map(),
    activeSessionId: 'main',
    layout: { top: alone ? ['workspace'] : ['chat', 'workspace'], topFlex: {} },
    run: {
      dir: 'v',
      flex: panes.map(() => 1),
      panes: panes.map((pane, index) => {
        const tabs = [pane].flat();
        return { id: `p${index}`, tabs, active: tabs[tabs.length - 1]!.id };
      }),
    },
  });
  render(<App />);
  act(() => from().focus());
  expect(from()).toHaveFocus();
  close();
  expect(screen.queryByLabelText('fork')).toBeNull();
  expect(to()).toHaveFocus();
});

const press = (shiftKey: boolean) =>
  act(() => void fireEvent.keyDown(window, { code: 'Backslash', key: '\\', metaKey: true, shiftKey }));
const tabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs.map((tab) => tab.chatId ?? tab.id));

it('⌘⇧\\ opens the chats visited before this one, latest first, and stops when none is left', () => {
  const item = (id: string, status = 'regular') => ({ id, remoteId: id, status, title: id });
  const threadItems = [
    item('main'),
    item('b'),
    item('c'),
    item('old', 'archived'),
    { id: '__LOCALID_1', status: 'new' },
  ];
  useRecentChats.setState({
    chats: ['main', '__LOCALID_1', 'old', 'c', 'b'].map((id) => ({ workerId: 'local', id })),
  });
  useLayoutStore.setState({
    sessions: new Map(),
    activeSessionId: 'main',
    layout: { top: ['chat'], topFlex: {} },
    run: null,
  });
  render(<App threads={{ getState: () => ({ mainThreadId: 'main', threadItems }) }} />);
  press(true);
  expect(tabs()).toEqual(['c']);
  press(true);
  press(true);
  expect(tabs()).toEqual(['c', 'b']);
});

it('⌘\\ leaves a file in front alone', () => {
  useLayoutStore.setState({
    sessions: new Map(),
    activeSessionId: 'main',
    layout: { top: ['chat', 'workspace'], topFlex: {} },
    run: { dir: 'v', flex: [1], panes: [{ id: 'p0', tabs: [chat('fork'), file], active: 'c1' }] },
  });
  render(<App />);
  press(false);
  expect(tabs()).toEqual(['fork', 'c1']);
});
