/** The keyboard follows a chat or agent tab whose opener goes away, and stays with one that doesn't. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { __resetSideChatRegistryForTests } from '@/features/side-chat/side-chat-ids';
import type { ActivityEntry } from '@/features/session-panel/activity-model';
import { selectOverlayOpen, usePanelControl } from '@/features/session-panel/panel-control-store';
import { useActivityActions } from '@/features/session-panel/use-activity-actions';
import { useLayoutStore } from '@/store/layout';

const threads = {
  getState: () => ({
    mainThreadId: 'main',
    threadItems: [{ id: 'kid', remoteId: 'kid', status: 'regular', title: 'Task', custom: { delegation: {} } }],
  }),
  switchToThread: vi.fn(),
};
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads }),
}));
const composer = vi.hoisted(() => ({ takesFocus: false }));
vi.mock('../ChatTabBody', () => ({
  ChatTabBody: () => (
    <div data-testid="chat-viewport" data-mf-chat-thread tabIndex={-1}>
      <textarea data-testid="message" autoFocus={composer.takesFocus} />
    </div>
  ),
}));
vi.mock('../SideChatTabBody', () => ({ SideChatTabBody: () => null }));
vi.mock('../SubagentTabBody', () => ({
  SubagentTabBody: ({ toolCallId }: { toolCallId: string }) =>
    toolCallId === 'bare' ? (
      <p>Nothing to scroll</p>
    ) : (
      <div data-testid="agent" data-conversation-scroller tabIndex={-1} />
    ),
}));

import { ConversationTabBody } from '../ConversationTabBody';
import { openChatTab, openSubagentTab } from '../conversation-tabs';
import { focusTabBody } from '../tab-focus';

const entry = (overrides: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: 'r',
  kind: 'subagent',
  title: 'Review',
  detail: '',
  state: 'completed',
  startedAt: 1,
  source: { toolCallId: 'call-1', messageId: 'm-1' },
  ...overrides,
});
const task = entry({ kind: 'delegated', delegated: { itemId: 'kid', taskId: 't' } as never });

function Row({ row }: { row: ActivityEntry }) {
  const jumps = { jump: vi.fn(), cancel: vi.fn() };
  const { onActivate } = useActivityActions(row, { chatId: 'main', columnId: 'main', jumps });
  return <button onClick={onActivate}>Row</button>;
}

/** The floating panel over the chat column, a transcript row in it, and the workspace beside. */
function Window({ row = entry() }: { row?: ActivityEntry }) {
  const floating = usePanelControl(selectOverlayOpen('main'));
  const panes = useLayoutStore((s) => s.run?.panes);
  return (
    <>
      {floating && <Row row={row} />}
      <button onClick={() => openSubagentTab({ chatId: 'main', toolCallId: 'call-1', title: 'Review' })}>
        Transcript
      </button>
      <button onClick={() => openChatTab({ chatId: 'other', role: 'session', title: 'Other' })}>Strip</button>
      {panes?.flatMap((pane) =>
        pane.tabs.map((tab) => <ConversationTabBody key={tab.id} tab={tab} active={tab.id === pane.active} />),
      )}
    </>
  );
}

function press(name: string) {
  const button = screen.getByRole('button', { name });
  act(() => button.focus());
  fireEvent.click(button);
  return button;
}

beforeEach(() => {
  composer.takesFocus = false;
  __resetSideChatRegistryForTests();
  usePanelControl.setState({ overlayOpen: { main: true } });
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'main',
  });
});

afterEach(() => vi.useRealTimers());

const target = { chatId: 'main', toolCallId: 'call-1', title: 'Review' };
const openOther = () => openChatTab({ chatId: 'other', role: 'session', title: 'Other' });

it.each([
  ['a sub-agent’s steps', entry(), () => undefined, 'agent'],
  ['a tab that was already in front', entry(), () => openSubagentTab(target), 'agent'],
  ['a tab that was open behind another', entry(), () => (openSubagentTab(target), openOther()), 'agent'],
  ['a delegated task’s transcript', task, () => undefined, 'chat-viewport'],
  ['the composer that took it on opening', task, () => (composer.takesFocus = true), 'message'],
  [
    'a body with nothing to scroll',
    entry({ source: { toolCallId: 'bare' } }),
    () => undefined,
    'workspace-conversation-agent-bare',
  ],
])('goes from the floating session panel to %s', (_, row, before, focused) => {
  before();
  render(<Window row={row} />);
  press('Row');
  expect(screen.queryByRole('button', { name: 'Row' })).toBeNull();
  expect(screen.getByTestId(focused)).toHaveFocus();
});

it('stays on an opener that stays on screen, also for a tab the panel sent it to before', () => {
  render(<Window />);
  for (const name of ['Transcript', 'Strip']) expect(press(name)).toHaveFocus();
  press('Row');
  expect(screen.getByTestId('agent')).toHaveFocus();
  expect(press('Transcript')).toHaveFocus();
});

/** The target in front in one pane, two other tabs in the pane beside it, and the focus on its way to the target. */
function twoPanes(opener: Element | null) {
  openChatTab({ chatId: 'left', role: 'session', title: 'Left' });
  openChatTab({ chatId: 'right', role: 'session', title: 'Right' });
  openSubagentTab(target);
  const run = useLayoutStore.getState().run!;
  const tabs = run.panes[0]!.tabs;
  const own = { id: 'own', tabs: tabs.filter(({ kind }) => kind === 'agent'), active: 'agent-call-1' };
  const beside = { id: 'beside', tabs: tabs.filter(({ kind }) => kind !== 'agent'), active: 'chat-left' };
  const show = (...panes: (typeof own)[]) => useLayoutStore.setState({ run: { ...run, panes } });
  show(own, beside);
  focusTabBody('agent-call-1', opener);
  return { own, beside, show };
}
type Panes = ReturnType<typeof twoPanes>;

it.each<[string, (panes: Panes, opener: Element) => unknown, focused?: string]>([
  ['is kept while nothing else becomes active', ({ own, beside, show }) => show({ ...own }, { ...beside }), 'agent'],
  [
    'is kept when its tab comes to the front of the other pane',
    ({ own, show }) => show({ ...own, id: 'beside' }),
    'agent',
  ],
  [
    'goes to the latest of two',
    () => openChatTab({ chatId: 'left', role: 'session', title: 'Left' }, 'main', { focus: true }),
    'chat-viewport',
  ],
  ['is dropped when its tab is opened again without it', () => openSubagentTab(target)],
  ['is dropped once it expires', () => vi.advanceTimersByTime(250)],
  ['is dropped when its opener disappears', (_, opener) => opener.remove()],
  [
    'is dropped when another tab comes to the front of its pane',
    ({ own, beside, show }) => (show({ ...own, active: 'chat-left' }, beside), show(own, beside)),
  ],
  [
    'is dropped when its tab is gone, and no other comes to the front',
    ({ own, show }) => (useLayoutStore.setState({ run: null }), show(own)),
  ],
  [
    'is dropped when a tab becomes active in the other pane',
    ({ own, beside, show }) => show(own, { ...beside, active: 'chat-right' }),
  ],
  ['is dropped when another session becomes active', () => useLayoutStore.setState({ activeSessionId: 'another' })],
])('focus asked for before the tab mounts %s', async (_, change, focused) => {
  vi.useFakeTimers();
  const opener = document.body.appendChild(document.createElement('button'));
  const panes = twoPanes(opener);
  change(panes, opener);
  await act(async () => undefined);
  render(<Window />);
  if (focused) expect(screen.getAllByTestId(focused)[0]).toHaveFocus();
  else expect(document.body).toHaveFocus();
  opener.remove();
});
