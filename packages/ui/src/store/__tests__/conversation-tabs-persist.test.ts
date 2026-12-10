import { expect, it } from 'vitest';
import {
  readTab,
  restoreConversations,
  scrubLegacyConversationTabs,
  takeConversations,
} from '../conversation-tabs-persist';
import type { RunState, RunTab } from '../run-pane';

const large = 'Nested transcript text';
const legacy = {
  id: 'agent-inner',
  kind: 'agent',
  title: 'Nested'.repeat(100),
  chatId: 'chat',
  toolCallId: 'inner',
  messageId: 'message',
  savedNestedCall: {
    type: 'tool-call',
    toolCallId: 'inner',
    toolName: 'Agent',
    args: { prompt: large },
    argsText: large,
    result: large,
    providerMetadata: {
      mainframe: { subagentFact: { status: 'failed', summary: large, nativeAgentId: 'native-inner' } },
    },
  },
} satisfies RunTab;

const topLevel = {
  id: 'agent-outer',
  kind: 'agent',
  title: 'Outer agent',
  chatId: 'chat',
  toolCallId: 'outer',
} satisfies RunTab;

const run: RunState = {
  dir: 'h',
  flex: [1],
  panes: [{ id: 'pane', tabs: [topLevel, legacy], active: legacy.id }],
};

it('persists the top-level agent and omits the nested tab and its layout references', () => {
  const saved = takeConversations(run);
  expect(saved?.panes[0]).toEqual({ id: 'pane', order: [topLevel.id], tabs: [topLevel], active: null });
  expect(restoreConversations(null, saved)?.panes[0]).toEqual({
    id: 'pane',
    tabs: [{ ...topLevel, suppressComposerAutofocus: true }],
    active: topLevel.id,
  });
});

it.each([
  legacy,
  {
    ...topLevel,
    id: legacy.id,
    savedNestedLocator: { parentNativeId: null, nativeAgentId: 'native-inner' },
  },
])('drops legacy nested tabs on load', (nested) => {
  const pane = { id: 'pane', tabs: [topLevel, nested], active: nested.id, order: [topLevel.id, nested.id] };
  const stored = { chat: { ...run, panes: [pane] } };
  const migrated = scrubLegacyConversationTabs(stored);
  expect(migrated).toEqual({ chat: takeConversations(run) });
  expect(scrubLegacyConversationTabs(migrated)).toBe(migrated);
  expect(restoreConversations(null, stored.chat)?.panes[0]?.tabs).toEqual([
    { ...topLevel, suppressComposerAutofocus: true },
  ]);
});

it('joins the chat tabs of a pane the layout lost into the first pane, two panes at most', () => {
  const fork = { id: 'chat-f', kind: 'chat', title: 'Fork', chatId: 'f', role: 'fork' } satisfies RunTab;
  const file = (id: string): RunTab => ({ id, kind: 'code', title: id, path: id });
  const opened: RunState = {
    dir: 'v',
    flex: [1, 1],
    panes: [
      { id: 'n1', tabs: [file('c1')], active: 'c1' },
      { id: 'n2', tabs: [file('c2')], active: 'c2' },
    ],
  };
  const saved = takeConversations({ dir: 'v', flex: [1], panes: [{ id: 'p1', tabs: [fork], active: fork.id }] });
  expect(restoreConversations(opened, saved)?.panes.map((p) => [p.id, p.tabs.map((t) => t.id), p.active])).toEqual([
    ['n1', ['c1', 'chat-f'], 'c1'],
    ['n2', ['c2'], 'c2'],
  ]);
});

it.each([
  ['hologram', 'session'],
  [7, 'session'],
  ['toString', 'session'],
  ['side', 'side'],
  [undefined, undefined],
])('reads a stored role %j as %j', (role, expected) => {
  expect(readTab({ ...topLevel, kind: 'chat', role })?.role).toBe(expected);
});
