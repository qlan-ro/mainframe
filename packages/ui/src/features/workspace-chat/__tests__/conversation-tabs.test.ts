/** Opening and closing chat and agent tabs (W8, W9, R13): one per conversation, never a copy of the chat column's own. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetSideChatRegistryForTests, registerSideChat } from '@/features/side-chat/side-chat-ids';
import { restoreConversations, takeConversations } from '@/store/conversation-tabs-persist';
import { useLayoutStore } from '@/store/layout';
import type { RunTab } from '@/store/run-pane';
import { closeChatTab, findChatTab, openChatTab, openSubagentTab, sessionRun } from '../conversation-tabs';
import { canOpenBeside, openSessionBeside, openTaskTab } from '../open-session';
import { openWorkflowAgentTab } from '../workflow-agent-tabs';

const layout = () => useLayoutStore.getState();
const tabs = () => layout().run?.panes.flatMap((pane) => pane.tabs) ?? [];
const FORK = { chatId: 'fork-1', role: 'fork', title: 'Fork' } as const;

beforeEach(() => {
  __resetSideChatRegistryForTests();
  registerSideChat('side-1', 'main');
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: 'main',
  });
});

const subagent = (toolCallId: string) =>
  openSubagentTab({ chatId: 'main', messageId: 'm-1', title: 'reviewer', toolCallId });
const workflow = (taskId: string, agentIndex: number) =>
  openWorkflowAgentTab({ chatId: 'main', title: 'reviewer', taskId, agentIndex });
const kept = (open: () => void) => () => {
  open();
  layout().keepTab(layout().run!.panes[0]!.active!);
};
const agentTab = { kind: 'agent', mode: 'permanent', title: 'reviewer', chatId: 'main' } as const;
const workflowTab = (taskId: string, agentIndex: number): RunTab => ({
  id: `workflow-agent-${taskId}-${agentIndex}`,
  ...agentTab,
  workflowAgent: { taskId, agentIndex },
});

it.each<[string, (() => unknown)[], RunTab[]]>([
  [
    'chats',
    [() => openChatTab(FORK), () => openChatTab({ ...FORK, chatId: 'fork-2' })],
    [
      { id: 'chat-fork-1', kind: 'chat', ...FORK },
      { id: 'chat-fork-2', kind: 'chat', ...FORK, chatId: 'fork-2' },
    ],
  ],
  [
    'kept sub-agents',
    [kept(() => subagent('call-1')), kept(() => subagent('call-2'))],
    [
      { id: 'agent-call-1', ...agentTab, toolCallId: 'call-1', messageId: 'm-1' },
      { id: 'agent-call-2', ...agentTab, toolCallId: 'call-2', messageId: 'm-1' },
    ],
  ],
  [
    'kept workflow agents, by their run and index',
    [kept(() => workflow('task-1', 0)), kept(() => workflow('task-1', 1)), kept(() => workflow('task-2', 0))],
    [workflowTab('task-1', 0), workflowTab('task-1', 1), workflowTab('task-2', 0)],
  ],
])('gives each one tab of %s, in front when opened again, and kept through a reload', (_, openers, expected) => {
  for (const open of openers) open();
  expect(tabs()).toEqual(expected);
  expect(layout().layout.top).toEqual(['chat', 'workspace']);
  openers[0]!();
  expect(tabs()).toEqual(expected);
  expect(layout().run!.panes[0]!.active).toBe(expected[0]!.id);
  const stored = JSON.parse(JSON.stringify(takeConversations(layout().run)));
  expect(restoreConversations(null, stored)?.panes[0]?.tabs).toMatchObject(expected);
});

it('puts the next agent into the tab of the last one, beside the files, until that tab is kept', () => {
  subagent('call-1');
  layout().openFileTab({ kind: 'code', path: 'src/Nav.tsx', title: 'Nav.tsx' }, 'preview');
  const ids = () => tabs().map((tab) => tab.path ?? tab.id);
  workflow('task-1', 0);
  expect(ids()).toEqual(['workflow-agent-task-1-0', 'src/Nav.tsx']);
  expect(layout().run!.panes[0]!.active).toBe('workflow-agent-task-1-0');
  layout().keepTab('workflow-agent-task-1-0');
  subagent('call-2');
  subagent('call-3');
  expect(ids()).toEqual(['workflow-agent-task-1-0', 'src/Nav.tsx', 'agent-call-3']);
});

it('opens no copy of the session beside itself, and another session’s off screen', () => {
  expect(openChatTab({ ...FORK, chatId: 'main' })).toBe(false);
  expect(openChatTab(FORK, 'other')).toBe(true);
  expect(tabs()).toEqual([]);
  expect(layout().layout.top).toEqual(['chat']);
  expect(findChatTab(sessionRun('other'), 'fork-1')?.tab.role).toBe('fork');
});

it('closes the tab of the chat alone, and an emptied workspace with it', () => {
  openChatTab(FORK);
  closeChatTab('fork-9');
  expect(tabs()).toHaveLength(1);
  closeChatTab('fork-1');
  expect(tabs()).toEqual([]);
  expect(layout().layout.top).toEqual(['chat']);
});

describe('a session beside the conversation', () => {
  type Threads = Parameters<typeof openTaskTab>[0];
  const unarchive = vi.fn().mockResolvedValue(undefined);
  const switchToThread = vi.fn();
  const threads = (mainThreadId: string, ...threadItems: object[]) =>
    ({
      getState: () => ({ mainThreadId, threadItems }),
      item: () => ({ unarchive }),
      switchToThread,
    }) as unknown as Threads;

  it.each([
    ['another session', 'main', 'other', true],
    ['the conversation itself', 'main', 'main', false],
    ['a draft', 'main', '__LOCALID_1', false],
    ['anything, while the conversation is a draft', '__LOCALID_1', 'other', false],
    ['anything, with no conversation', null, 'other', false],
    ['a side chat, which opens through its parent', 'main', 'side-1', false],
  ])('can be %s: %s, %s, %s', (_, active, id, expected) => {
    expect(canOpenBeside(active, id)).toBe(expected);
  });

  it.each([
    ['a session', {}, 'session'],
    ['a fork', { parentChatId: 'main' }, 'fork'],
    ['a delegated task', { parentChatId: 'main', delegation: { taskId: 't' } }, 'task'],
  ])('opens %s as one, under its own title and the daemon’s id', (_, custom, role) => {
    // Both were created in this run, so the list still holds them by their local ids.
    const main = { id: '__LOCALID_main', remoteId: 'main' };
    const other = { id: '__LOCALID_5x', remoteId: 'chat-5', title: 'Race review', custom };
    openSessionBeside(threads('__LOCALID_main', main, other), '__LOCALID_5x');
    expect(tabs()).toEqual([{ id: 'chat-chat-5', kind: 'chat', title: 'Race review', chatId: 'chat-5', role }]);
  });

  it('opens an archived task as it is, and a task in the column with nothing to stand beside', () => {
    const kid = { id: 'kid', remoteId: 'kid', status: 'regular', title: 'T' };
    openTaskTab(threads('__LOCALID_1', kid), 'kid');
    expect(tabs()).toEqual([]);
    expect(switchToThread).toHaveBeenCalledExactlyOnceWith('kid');
    openTaskTab(threads('main', { ...kid, status: 'archived' }), 'kid');
    expect(unarchive).not.toHaveBeenCalled();
    expect(tabs().map(({ chatId }) => chatId)).toEqual(['kid']);
    expect(switchToThread).toHaveBeenCalledOnce();
  });
});
