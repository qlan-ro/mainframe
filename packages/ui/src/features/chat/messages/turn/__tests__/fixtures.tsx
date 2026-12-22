import { useMemo, type ReactNode } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadAssistantMessage,
  type ThreadMessage,
  type ToolCallMessagePart,
} from '@assistant-ui/react';
import type { TranscriptPresentation, TurnItemMeta } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TranscriptScrollProvider, type TranscriptScrollController } from '../../../thread/transcript-scroll-context';
import { TranscriptScopeProvider } from '../transcript-scope';
import { TurnTranscript } from '../TurnTranscript';

export function tool(overrides: Partial<ToolCallMessagePart> = {}): ToolCallMessagePart {
  return {
    type: 'tool-call',
    toolCallId: 'read-a',
    toolName: 'Read',
    args: { file_path: '/src/a.ts' },
    argsText: '{"file_path":"/src/a.ts"}',
    result: 'const a = 1;',
    providerMetadata: { mainframe: { acpStatus: 'completed' } },
    ...overrides,
  };
}
export const bash = (toolCallId: string, command: string, overrides: Partial<ToolCallMessagePart> = {}) =>
  tool({ toolCallId, toolName: 'Bash', args: { command }, result: 'done', ...overrides });
export const running = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } } as const;
export const failed = {
  isError: true,
  result: 'Exit code 1\nboom',
  providerMetadata: { mainframe: { acpStatus: 'failed' } },
} as const;
/** Refused before it ran (#563): ACP says `failed`, the daemon's `toolDenied` says why. */
export const denied = {
  isError: true,
  result: 'User denied permission',
  providerMetadata: { mainframe: { acpStatus: 'failed', denied: true } },
} as const;

export const text = (value: string) => ({ type: 'text', text: value }) as const;

export function assistant(
  content: ThreadAssistantMessage['content'],
  id = 'message',
  options: {
    running?: boolean;
    presentation?: Partial<TranscriptPresentation>;
    custom?: object;
    /** The daemon's turn stamp of each part, in order (todo #467). */
    stamps?: readonly TurnItemMeta[];
  } = {},
): ThreadAssistantMessage {
  const presentation = options.presentation && {
    version: 1,
    provider: 'claude',
    turnId: 'turn',
    state: 'completed',
    finalEligible: false,
    ...options.presentation,
  };
  const partSources = presentation
    ? Object.fromEntries(
        content.map((_, index) => [index, [{ sourceMessageId: id, sourceBlockIndex: index, presentation }]]),
      )
    : undefined;
  return {
    id,
    role: 'assistant',
    createdAt: new Date(2026, 10, 24, 11, 18),
    content,
    status: options.running ? { type: 'running' } : { type: 'complete', reason: 'stop' },
    metadata: {
      unstable_state: null,
      unstable_annotations: [],
      unstable_data: [],
      steps: [],
      custom: {
        mainframe: {
          ...(partSources && { partSources }),
          ...(options.stamps && { turn: options.stamps[0], partTurns: options.stamps }),
          ...options.custom,
        },
      },
    },
  } as ThreadAssistantMessage;
}
/** A turn stamp as the daemon sends it on an item: turn `turn`, part 0 unless `more` says. */
export const stamp = (turn: string, role: TurnItemMeta['role'], more: Partial<TurnItemMeta> = {}): TurnItemMeta => ({
  id: `turn:${turn}`,
  part: 0,
  role,
  ...more,
});
/** Stamps for a message's parts in turn `turn`: each role in order, the same `more` on each. */
export const stamps = (turn: string, roles: readonly TurnItemMeta['role'][], more: Partial<TurnItemMeta> = {}) =>
  roles.map((role) => stamp(turn, role, more));
/** A prompt the daemon stamped: it opens turn `id` (part 0), or goes on in `turn` at `more.part`. */
export const prompt = (
  value: string,
  id = 'user',
  more: Partial<TurnItemMeta> & { turn?: string } = {},
  custom = {},
) => {
  const { turn = id, ...rest } = more;
  return user(value, id, { ...custom, turn: stamp(turn, 'prompt', rest) });
};
export const user = (value: string, id = 'user', custom: object = {}): Extract<ThreadMessage, { role: 'user' }> =>
  ({
    id,
    role: 'user',
    createdAt: new Date(2026, 10, 24, 11, 17),
    content: [{ type: 'text', text: value }],
    attachments: [],
    metadata: { custom: { mainframe: custom } },
  }) as unknown as Extract<ThreadMessage, { role: 'user' }>;
export const system = (id: string, custom: object): ThreadMessage =>
  ({
    id,
    role: 'system',
    createdAt: new Date(2026, 10, 24, 11, 18),
    content: [{ type: 'text', text: '' }],
    metadata: { custom: { mainframe: custom } },
  }) as unknown as ThreadMessage;

/** The plain list's scroll owner, as the fixture needs it: `PlainMessages` and the progress indicator draw. */
export const plainList = (): TranscriptScrollController => ({
  owned: true,
  viewportElement: { current: null },
  isFollowing: () => true,
  beginInteraction: () => () => undefined,
});

interface Props {
  messages: readonly ThreadMessage[];
  rootId: string;
  isRunning?: boolean;
  extras?: unknown;
  pending?: string[];
  scroll?: TranscriptScrollController;
  children?: ReactNode;
  /** What the app puts around the transcript, inside its scope. */
  wrap?: (transcript: ReactNode) => ReactNode;
}

/** The transcript over a real runtime. `rootId` scopes the disclosure stores, so give each test its own. */
export function TurnFixture({
  messages,
  rootId,
  isRunning,
  extras,
  pending,
  scroll,
  children,
  wrap = (transcript) => transcript,
}: Props) {
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    messages,
    extras,
    isRunning: isRunning ?? messages.some((message) => message.status?.type === 'running'),
    onNew: async () => {},
  });
  const scope = useMemo(
    () => ({ rootThreadId: rootId, chatId: 'chat-fixture', ancestors: [], pendingToolIds: new Set(pending) }),
    [rootId, pending],
  );
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <TooltipProvider>
        <TranscriptScopeProvider value={scope}>
          <TranscriptScrollProvider value={scroll ?? null}>
            <ThreadPrimitive.Root>
              <ThreadPrimitive.Viewport
                data-testid="turn-viewport"
                data-mf-chat-thread=""
                data-mf-chat-id="chat-fixture"
              >
                {wrap(<TurnTranscript />)}
                {children}
              </ThreadPrimitive.Viewport>
            </ThreadPrimitive.Root>
          </TranscriptScrollProvider>
        </TranscriptScopeProvider>
      </TooltipProvider>
    </AssistantRuntimeProvider>
  );
}

const AGENT_WORK = '[data-testid="chat-agent-steps"] [data-testid^="chat-work-toggle-"]';

/**
 * Opens every folded record of an agent's own turns on screen (`nested-turns.tsx`): a finished agent's steps fold
 * into its "Worked for" record, as a chat's turns do. Opening one can show another's, so it goes until none is left.
 */
export function openAgentWork(): void {
  for (let guard = 0; guard < 20; guard++) {
    const folded = document.querySelector<HTMLElement>(`${AGENT_WORK}[aria-expanded="false"]`);
    if (!folded) return;
    fireEvent.click(folded);
  }
}

/** The chat's own turn records, without an agent's inside them. */
export const chatWork = (): HTMLElement[] =>
  screen.getAllByTestId(/^chat-work-toggle-/).filter((toggle) => !toggle.closest('[data-testid="chat-agent-steps"]'));
