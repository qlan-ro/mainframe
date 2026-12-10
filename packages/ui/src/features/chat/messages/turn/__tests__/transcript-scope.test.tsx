import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SideChatScopeProvider } from '@/features/side-chat/side-chat-scope';
import { useUiPrefs } from '@/store/ui-prefs';
import { buildChatExtras } from '../../../runtime/chat-extras';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import * as rows from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/tool-row';
import { TurnTranscript } from '../TurnTranscript';
import { NestedTranscriptScope, RootTranscriptScope, useTranscriptScope } from '../transcript-scope';
import { assistant, bash, prompt, running, stamps, text, tool } from './fixtures';

const { drawn } = vi.hoisted(() => ({ drawn: [] as string[] }));
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: vi.fn().mockResolvedValue([]) }));
// Every assistant message renders through one boundary inside `AssistantSlice`.
vi.mock('../../MessageRenderBoundary', () => ({
  MessageRenderBoundary: ({ children }: { children: ReactNode }) => {
    drawn.push('message');
    return <>{children}</>;
  },
}));
vi.mock('../WorkHeader', () => ({
  workId: (key: string) => key,
  WorkHeader: () => {
    drawn.push('header');
    return null;
  },
}));

function NestedProbe() {
  const scope = useTranscriptScope();
  return (
    <output data-testid="nested-scope">
      {JSON.stringify({ ...scope, pendingToolIds: [...scope.pendingToolIds] })}
    </output>
  );
}
interface Scene {
  messages: ThreadMessage[];
  state: ChatThreadState;
  sideId?: string;
}
function ScopeFixture({ messages, state, sideId = 'side-root' }: Scene) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    messages,
    isRunning: true,
    onNew: async () => {},
    extras: buildChatExtras({} as AcpChatController, 31415, state),
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TooltipProvider>
        <SideChatScopeProvider value={{ parentChatId: 'parent-chat', sideChatId: sideId }}>
          <RootTranscriptScope>
            <ThreadPrimitive.Root>
              <ThreadPrimitive.Viewport>
                <TurnTranscript />
                <NestedTranscriptScope live cancelled={false} messageId="outer-message" toolCallId="outer-call">
                  <NestedTranscriptScope live cancelled={false} messageId="inner-message" toolCallId="inner-call">
                    <NestedProbe />
                  </NestedTranscriptScope>
                </NestedTranscriptScope>
              </ThreadPrimitive.Viewport>
            </ThreadPrimitive.Root>
          </RootTranscriptScope>
        </SideChatScopeProvider>
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}
async function show(scene: Scene) {
  const view = render(<ScopeFixture {...scene} />);
  const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  await flush();
  return async (next: Scene) => {
    view.rerender(<ScopeFixture {...next} />);
    await flush();
  };
}
const state = createChatThreadState('scope-chat');
const active = (value: string) =>
  assistant([tool({ toolCallId: 'active-read', ...running }), text(value)], 'active', { running: true });

it('renders no settled turn, nor a row of one, for a chunk streamed into the last with new extras', async () => {
  const build = vi.spyOn(rows, 'toolRowFacts');
  useUiPrefs.setState({ finishedWork: 'open' });
  const settled = [0, 1, 2, 3].flatMap((turn) => [
    prompt(`Ask ${turn}`, `u${turn}`),
    assistant([bash(`settled-${turn}`, 'ls'), text(`Answer ${turn}`)], `a${turn}`, {
      stamps: stamps(`u${turn}`, ['work', 'answer']),
    }),
  ]);
  const messages = (value: string) => [...settled, prompt('Next', 'between'), active(value)];
  const settledRows = () => build.mock.calls.filter(([part]) => part.toolCallId.startsWith('settled-')).length;
  const update = await show({ messages: messages('S'), state });
  const built = settledRows();
  expect(built).toBeGreaterThanOrEqual(4);
  expect(drawn).toContain('header');
  drawn.length = 0;
  for (const value of ['St', 'Str', 'Stre']) await update({ messages: messages(value), state: { ...state } });
  expect(await screen.findByText('Stre')).toBeInTheDocument();
  // The streaming message alone, with room for a second render of each chunk.
  expect(new Set(drawn)).toEqual(new Set(['message']));
  expect(drawn.length).toBeLessThanOrEqual(6);
  expect(settledRows()).toBe(built);
  build.mockRestore();
});

it('carries the root’s identity and pending calls through nested scopes, as they change', async () => {
  const messages = [active('awaiting input')];
  const scope = () => JSON.parse(screen.getByTestId('nested-scope').textContent!);
  const update = await show({ messages, state });
  expect(scope().pendingToolIds).toEqual([]);
  const request = { requestId: 'request', toolUseId: 'active-read', toolName: 'Read', input: {}, suggestions: [] };
  const permissions = { request: { requestId: 'request', askedAt: 1, options: [], request } };
  await update({ messages, state: { ...state, interactions: { ...state.interactions, permissions } } });
  expect(scope()).toMatchObject({
    rootThreadId: 'side-root',
    chatId: 'scope-chat',
    ancestors: ['["outer-message","outer-call"]', '["inner-message","inner-call"]'],
    pendingToolIds: ['active-read'],
  });
  await update({ messages, state: { ...state, chatId: 'other-chat' }, sideId: 'other-root' });
  expect(scope()).toMatchObject({ rootThreadId: 'other-root', chatId: 'other-chat', pendingToolIds: [] });
});
