import type { ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import {
  NestedTranscriptScope,
  SubagentTranscriptScope,
  TranscriptScopeProvider,
} from '../../../messages/turn/transcript-scope';
import { ResultText } from '../ResultText';

vi.mock('../../../runtime/chat-extras', () => ({ useChatExtras: () => ({ state: { chatId: 'column' } }) }));
vi.mock('../../ToolResultExpand', () => ({
  ToolResultExpand: ({ chatId, toolUseId, agentId }: { chatId: string; toolUseId: string; agentId?: string }) => (
    <div data-testid="expand">{`${chatId}:${toolUseId}:${agentId ?? 'own'}`}</div>
  ),
}));

const part = {
  type: 'tool-call',
  toolCallId: 'call',
  toolName: 'Read',
  args: {},
  argsText: '',
  result: { content: 'first lines', truncated: true, fullBytes: 9000 },
  status: { type: 'complete' },
} as unknown as ToolPart;

it.each<[string, string, (text: ReactNode) => ReactNode]>([
  ['the thread’s chat', 'column:call:own', (text) => text],
  [
    'the transcript’s own chat, where a tab shows another than the conversation',
    'parent:call:own',
    (text) => (
      <TranscriptScopeProvider
        value={{ rootThreadId: 'parent', chatId: 'parent', ancestors: [], pendingToolIds: new Set() }}
      >
        {text}
      </TranscriptScopeProvider>
    ),
  ],
  [
    'a saved sub-agent’s transcript',
    'column:call:worker',
    (text) => <SubagentTranscriptScope subagentId="worker">{text}</SubagentTranscriptScope>,
  ],
  [
    'a delegated task’s own chat, not the surrounding sub-agent',
    'task-chat:call:own',
    (text) => (
      <SubagentTranscriptScope subagentId="worker">
        <NestedTranscriptScope messageId="m" toolCallId="t" live={false} cancelled={false} chatId="task-chat">
          {text}
        </NestedTranscriptScope>
      </SubagentTranscriptScope>
    ),
  ],
])('reads a cut result from %s', (_source, read, within) => {
  render(within(<ResultText part={part} />));
  expect(screen.getByTestId('expand').textContent).toBe(read);
});
