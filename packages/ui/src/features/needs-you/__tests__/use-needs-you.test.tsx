import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AutomationInteractionSummary } from '@qlan-ro/mainframe-types';
import { useAutomationsStore } from '../../automations/data/use-automations-store';
import { useNeedsYou } from '../use-needs-you';

const thread = (id: string, custom: Record<string, unknown>) => ({
  id,
  remoteId: id,
  status: 'regular',
  title: id,
  custom: { projectId: 'p', ...custom },
});
const credentials = vi.hoisted(() => ({ waiting: [] as unknown[] }));
vi.mock('../../credentials/requests', () => ({
  useWaitingRequests: () => credentials.waiting,
  useApprovedOn: () => null,
}));
const threads = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => threads.items }));

const initial = useAutomationsStore.getState();
afterEach(() => {
  credentials.waiting = [];
  useAutomationsStore.setState(initial, true);
});

it('lists waiting sessions from every project, then automations waiting for an answer', () => {
  threads.items = [
    thread('asks', { hasPending: true }),
    thread('works', { displayStatus: 'working' }),
    thread('side', { projectId: 'q', sideChatWaiting: true }),
    thread('idle', {}),
  ];
  const interaction = { id: 'form', runId: 'run', title: 'Approve the release' } as AutomationInteractionSummary;
  useAutomationsStore.setState({ interactions: [interaction] });
  const { result } = renderHook(() => useNeedsYou());
  expect(result.current.map(({ kind, id }) => [kind, id])).toEqual([
    ['session', 'asks'],
    ['session', 'side'],
    ['automation', 'form'],
  ]);
});

it.each<[string, Record<string, unknown>]>([
  ['a bot it asked', { askedByChatId: 'asker' }],
  ['its task', { parentChatId: 'asker', delegation: { taskId: 't', role: 'worker', status: 'waiting' } }],
])('lists a credential once when a session waits only because %s wants it', (_what, custom) => {
  const asks = (chatId: string) => ({ id: chatId, grant: { chatId } });
  threads.items = [thread('asker', { delegatedWaiting: true }), thread('answer', { hasPending: true, ...custom })];
  const kinds = () => renderHook(() => useNeedsYou()).result.current.map(({ kind }) => kind);
  credentials.waiting = [asks('answer')];
  expect(kinds()).toEqual(['credential']);
  credentials.waiting = [asks('elsewhere')];
  expect(kinds()).toEqual(['session', 'credential']);
});
