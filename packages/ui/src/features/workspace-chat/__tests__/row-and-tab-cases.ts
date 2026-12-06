import type { ThreadAssistantMessage } from '@assistant-ui/react';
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
  const ordinaryLiveRun = session === 'running' && live && connected && !pending && !cancelled;
  if (ordinaryLiveRun) return true;
  if (result !== 'none') return false;
  const staleTaskList = list === 'running' && session === 'running' && live !== connected && !pending && !cancelled;
  if (staleTaskList) return true;
  if (!live || !connected) return false;
  if (list === 'empty' && session === 'idle') return !pending && !cancelled;
  if (list === 'empty' && session === 'cancelling') return !(pending && cancelled);
  const approvalDuringWork = list === 'mixed' && session === 'running' && pending;
  const cancelledAfterTasksSettled = list === 'mixed, settled' && session === 'running' && !pending && cancelled;
  return approvalDuringWork || cancelledAfterTasksSettled;
});

export function caseInputs({ result, list, live, connected, cancelled, session }: (typeof matrix)[number]) {
  return {
    message: matrixMessage(result, cancelled, session !== 'idle'),
    tasks: LISTS[list]!,
    live: live && connected,
    stoppable: (list === 'running' || list === 'mixed') && live && connected,
  };
}

function assistantMessage(
  id: string,
  content: ThreadAssistantMessage['content'],
  running = false,
): ThreadAssistantMessage {
  return {
    id,
    role: 'assistant',
    createdAt: new Date(0),
    content,
    status: running ? { type: 'running' } : { type: 'complete', reason: 'stop' },
    metadata: { unstable_state: null, unstable_annotations: [], unstable_data: [], steps: [], custom: {} },
  };
}

function matrixMessage(result: string, cancelled: boolean, running: boolean) {
  const step = assistantMessage('step', [
    {
      type: 'tool-call',
      toolName: 'Bash',
      toolCallId: 't-1',
      args: { command: 'ls' },
      argsText: '{"command":"ls"}',
      providerMetadata: { mainframe: { acpStatus: 'in_progress' } },
    },
  ]);
  return assistantMessage(
    'm-1',
    [
      {
        type: 'tool-call',
        toolName: 'Task',
        toolCallId: 'call-1',
        args: { subagent_type: 'reviewer', description: 'Review', prompt: 'Look' },
        argsText: '{"subagent_type":"reviewer","description":"Review","prompt":"Look"}',
        messages: [step],
        ...RESULTS[result],
        ...(cancelled && { providerMetadata: { mainframe: { acpStatus: 'cancelled' } } }),
      },
    ],
    running,
  );
}

export function expectAgreement(row: string, tab: string | null, cancelled: boolean) {
  if (row === 'stopped') expect(tab === 'stopped' || cancelled).toBe(true);
  else expect(AGREES[tab ?? 'none']).toContain(row);
  expect(row === 'running').toBe(tab === 'running');
}
