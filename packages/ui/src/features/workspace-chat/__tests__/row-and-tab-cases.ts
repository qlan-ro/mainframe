import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { expect } from 'vitest';

type Status = BackgroundTask['status'];
export const tasks = (...statuses: Status[]) =>
  statuses.map(
    (status, id) => ({ id: `bg-${id}`, kind: 'agent', toolUseId: 'call-1', status, startedAt: id }) as BackgroundTask,
  );
const LISTS: Record<string, BackgroundTask[] | null> = {
  null: null,
  empty: [],
  running: tasks('running'),
  completed: tasks('completed'),
  failed: tasks('failed'),
  stopped: tasks('stopped'),
  mixed: tasks('failed', 'running', 'completed', 'running'),
  'mixed, settled': tasks('completed', 'stopped', 'failed', 'stopped'),
};
const RESULTS: Record<string, Pick<ToolPart, 'result' | 'isError'>> = {
  none: {},
  text: { result: 'Two races.' },
  error: { result: 'It broke.', isError: true },
  'error, no result yet': { isError: true },
};
const BOTH = [true, false];

/** What a row may say next to each word of its tab's. A silent tab leaves the row anything that claims no work. */
const AGREES: Record<string, readonly string[]> = {
  running: ['running'],
  'needs-you': ['needs-you', 'awaiting-approval'],
  failed: ['failed'],
  stopped: ['stopped'],
  none: ['success', 'unknown', 'failed'],
};

const SESSIONS = ['idle', 'running', 'cancelling'] as const;
const CONNECTIONS = [
  { live: true, connected: true },
  { live: false, connected: true },
  { live: true, connected: false },
] as const;

export const matrix = Object.keys(RESULTS).flatMap((result) =>
  Object.keys(LISTS).flatMap((list) =>
    CONNECTIONS.flatMap((connection) =>
      SESSIONS.flatMap((session) =>
        BOTH.flatMap((pending) =>
          BOTH.map((cancelled) => ({ result, list, ...connection, session, pending, cancelled })),
        ),
      ),
    ),
  ),
);

export const renderedCases = matrix.filter(({ result, list, session, live, connected, pending, cancelled }) => {
  if (session === 'running' && live && connected && !pending && !cancelled) return true;
  if (result !== 'none') return false;
  if (list === 'running' && session === 'running' && live !== connected && !pending && !cancelled) return true;
  if (!live || !connected) return false;
  if (list === 'empty' && session === 'idle') return !pending && !cancelled;
  if (list === 'empty' && session === 'cancelling') return !(pending && cancelled);
  return (
    (list === 'mixed' && session === 'running' && pending) ||
    (list === 'mixed, settled' && session === 'running' && !pending && cancelled)
  );
});

export function caseInputs({ result, list, live, connected, cancelled }: (typeof matrix)[number]) {
  return {
    result: {
      ...RESULTS[result],
      ...(cancelled && { providerMetadata: { mainframe: { acpStatus: 'cancelled' } } }),
    },
    tasks: LISTS[list]!,
    live: live && connected,
    stoppable: (list === 'running' || list === 'mixed') && live && connected,
  };
}

export function expectAgreement(row: string, tab: string | null, cancelled: boolean) {
  if (row === 'stopped') expect(tab === 'stopped' || cancelled).toBe(true);
  else expect(AGREES[tab ?? 'none']).toContain(row);
  expect(row === 'running').toBe(tab === 'running');
}
