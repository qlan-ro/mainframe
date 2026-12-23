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
const threads = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => threads.items }));

const initial = useAutomationsStore.getState();
afterEach(() => useAutomationsStore.setState(initial, true));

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
