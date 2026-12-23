/**
 * A sub-agent's transcript row and its Agent tab, drawn side by side for the same
 * call (T1c, W8): in every state the tab's rule knows, what one says never
 * contradicts the other, and one says "running" exactly when the other does.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessage,
  type ToolCallMessagePart,
} from '@assistant-ui/react';
import { ConnectionStatusProvider, type ConnectionStatus } from '@/app/ConnectionStatusContext';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { RootTranscriptScope } from '@/features/chat/messages/turn/transcript-scope';
import { TurnTranscript } from '@/features/chat/messages/turn/TurnTranscript';
import { assistant, bash, running, text, tool, user } from '@/features/chat/messages/turn/__tests__/fixtures';
import { STATUS_WORDS } from '@/features/chat/messages/turn/tool-icons';
import { buildChatExtras, isRunningFromState } from '@/features/chat/runtime/chat-extras';
import { TranscriptScrollProvider } from '@/features/chat/thread/transcript-scroll-context';
import { useUiPrefs } from '@/store/ui-prefs';
import { connectTaskStops } from '@/features/session-panel/__tests__/task-stop-kit';
import { NOTHING_LISTED, type ChatTasksState } from '../chat-tasks';

const { world, controller } = vi.hoisted(() => ({
  world: {
    state: null as unknown,
    messages: [] as unknown[],
    list: null as unknown,
  },
  controller: {
    load: vi.fn(async () => undefined),
    loadEarlier: vi.fn(async () => true),
    isHistoryContext: () => false,
    subscribeLive: () => () => undefined,
    holdActive: () => () => undefined,
  },
}));

vi.mock('@/features/chat/messages/AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn(async () => []),
  readBackgroundTaskOutput: vi.fn(),
  stopBackgroundTask: vi.fn(),
}));
vi.mock('@/lib/daemon/acp-clients', () => import('@/features/session-panel/__tests__/task-stop-kit'));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => controller, get: () => undefined },
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => 31415,
}));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));
vi.mock('@/features/chat/runtime/use-chat-thread-runtime', () => ({
  useControllerState: () => world.state,
  CHAT_ATTACHMENT_ADAPTER: {},
}));
vi.mock('@/features/chat/runtime/use-native-thread-messages', () => ({
  useNativeThreadMessages: () => world.messages,
}));
// The store both read, at the point where they read it: each on its own hook, as in the app.
vi.mock('../chat-tasks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../chat-tasks')>()),
  openChatTasks: () => ({ subscribe: () => () => undefined }),
  findChatTasks: () => ({
    state: world.list,
    setConnected: () => undefined,
    setEvents: () => undefined,
    watch: () => () => undefined,
  }),
}));

import { SubagentTabBody } from '../SubagentTabBody';
import { caseInputs, expectAgreement, expectedLabel, matrix, renderedCases, tasks } from './row-and-tab-cases';

interface Scene {
  messages: readonly ThreadMessage[];
  session?: 'idle' | 'running' | 'cancelling';
  pending?: string;
  list?: ChatTasksState;
  connected?: boolean;
  run?: ChatThreadState['run'];
  adapterId?: string;
}

interface Drawn {
  row: string;
  tab: string | null;
  /** The words of the tab's status. */
  label: string | null;
  shimmers: boolean;
  /** The Stop controls in the row and in the tab, by their own ids. */
  stops: [row: number, tab: number];
}

let roots = 0;

function Both({ scene, toolCallId }: { scene: Scene; toolCallId: string }) {
  const { messages, connected = true } = scene;
  const state = world.state as ChatThreadState;
  const runtime = useExternalStoreRuntime<ThreadMessage>({
    messages,
    isRunning: isRunningFromState(state),
    extras: buildChatExtras(controller as unknown as AcpChatController, 31415, state),
    onNew: async () => undefined,
  });
  return (
    <ConnectionStatusProvider
      value={{ state: connected ? 'connected' : 'reconnecting', daemonStatus: '' } as ConnectionStatus}
    >
      <AssistantRuntimeProvider runtime={runtime}>
        <TooltipProvider>
          <TranscriptScrollProvider value={null}>
            <RootTranscriptScope>
              <ThreadPrimitive.Root>
                <TurnTranscript />
              </ThreadPrimitive.Root>
            </RootTranscriptScope>
          </TranscriptScrollProvider>
          <SubagentTabBody tabId="agent-tab" chatId={state.chatId} toolCallId={toolCallId} title="agent" active />
        </TooltipProvider>
      </AssistantRuntimeProvider>
    </ConnectionStatusProvider>
  );
}

/** What the row and the tab say, by their own elements. */
async function draw(scene: Scene, toolCallId = 'call-1'): Promise<Drawn> {
  world.messages = [...scene.messages];
  world.list = scene.list ?? NOTHING_LISTED;
  const chatId = `chat-${++roots}`;
  // The daemon announces the background agent the list names on the chat's connection.
  (await connectTaskStops()).agent(chatId, 'call-1');
  world.state = {
    ...createChatThreadState(chatId),
    loadState: { type: 'ready' },
    runState: { type: scene.session ?? 'idle' },
    run: scene.run ?? null,
    chatConfig: { adapterId: scene.adapterId ?? 'claude' },
    interactions: {
      permissions: scene.pending ? { r: { request: { toolUseId: scene.pending } } } : {},
      queued: {},
    },
  } as unknown as ChatThreadState;
  render(<Both scene={scene} toolCallId={toolCallId} />);
  // The virtualized list draws its first rows a task later.
  await act(async () => new Promise((resolve) => setTimeout(resolve)));
  const outer = screen.queryByTestId('chat-row-call-1-toggle');
  if (toolCallId !== 'call-1' && outer?.getAttribute('aria-expanded') === 'false') fireEvent.click(outer);
  const line = screen.getAllByTestId(`chat-row-${toolCallId}`)[0]!.firstElementChild!;
  const tab = screen.queryByTestId(`workspace-agent-status-${toolCallId}`);
  // Trace speaks the status as "Failed:", its space a node of its own.
  const word = line.querySelector('.sr-only')!.textContent!.replace(/:\s*$/, '');
  const [row] = Object.entries(STATUS_WORDS).find(([, said]) => said === word)!;
  const rowStops = within(line as HTMLElement).queryAllByRole('button', { name: /^Stop / }).length;
  const tabStops = screen.queryAllByTestId(`workspace-agent-stop-${toolCallId}`).length;
  expect(line.querySelector('.animate-spin, [data-slot=spinner]')).toBeNull();
  const trace = line.querySelector('[data-slot=trace-line]');
  const shimmers =
    trace?.getAttribute('data-status') === 'running' &&
    trace.classList.contains('data-[status=running]:*:data-[slot=trace-title]:shimmer');
  return {
    row,
    tab: tab?.dataset.status ?? null,
    label: tab?.textContent ?? null,
    shimmers,
    stops: [rowStops, tabStops],
  };
}

const step = () => assistant([bash('t-1', 'ls', running)], 'step') as ThreadMessage;
const agent = (over: Partial<ToolCallMessagePart> = {}) =>
  tool({
    toolCallId: 'call-1',
    toolName: 'Task',
    args: { subagent_type: 'reviewer', description: 'Review', prompt: 'Look' },
    result: undefined,
    providerMetadata: undefined,
    messages: [step()],
    ...over,
  });
const inTurn = (part: ToolCallMessagePart, isRunning = false) => [
  user('Go', 'u1'),
  assistant([part], 'm-1', { running: isRunning }),
];

beforeEach(() => {
  useUiPrefs.setState({ finishedWork: 'open' });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const cases = process.env.MF_FULL_ROW_AND_TAB_MATRIX === '1' ? matrix : renderedCases;

it.each(cases)('%j', async (entry) => {
  const { session, pending, connected, live } = entry;
  const inputs = caseInputs(entry);
  const { row, tab, label, shimmers, stops } = await draw({
    messages: [user('Go', 'u1'), inputs.message],
    session,
    pending: pending ? 't-1' : undefined,
    list: { tasks: inputs.tasks, live },
    connected,
  });
  expectAgreement(row, tab, entry);
  expect(label).toBe(expectedLabel(entry)?.replace('-', ' ') ?? null);
  expect(shimmers).toBe(tab === 'running');
  expect(stops).toEqual(inputs.stoppable ? [1, 1] : [0, 0]);
});

const left = agent(running);
const next = [user('Next', 'u2'), assistant([text('Hi')], 'm-2', { running: true })];
const inner = agent({ toolCallId: 'inner', ...running });
const around = (over: Partial<ToolCallMessagePart>) =>
  inTurn(agent({ ...over, messages: [assistant([inner], 'n') as ThreadMessage] }), true);
const launched = agent({ result: 'Async agent launched successfully.' });
const list = { tasks: tasks('running'), live: true };
const runAfter = (after: string | null) => ({ after, confirmed: true }) as never;

it.each<[string, Scene, row: string, tab: string | null, stops?: [number, number], toolCallId?: string]>([
  ['in an earlier part, the run unknown', { messages: [...inTurn(left), ...next] }, 'unknown', null],
  [
    'in an earlier part the run is not in',
    { messages: [...inTurn(left), ...next], run: runAfter('m-1') },
    'unknown',
    null,
  ],
  [
    'in an earlier part of the run in progress',
    { messages: [...inTurn(left), ...next], run: runAfter(null) },
    'running',
    'running',
  ],
  [
    'a task of which the list names',
    { messages: [...inTurn(launched), ...next], session: 'idle', list },
    'running',
    'running',
    [1, 1],
  ],
  ['left open by a session that is idle', { messages: inTurn(left), session: 'idle' }, 'unknown', null],
  // The question is the gate's card, so the row is a plain running line (T1k); the tab still says it waits on you.
  ['that itself asks to be allowed', { messages: inTurn(left, true), pending: 'call-1' }, 'running', 'needs-you'],
  [
    'of a CLI that can’t stop one agent',
    { messages: inTurn(left, true), list, adapterId: 'codex' },
    'running',
    'running',
  ],
  ['started by an agent that runs', { messages: around(running) }, 'running', 'running', [0, 0], 'inner'],
  ['started by an agent that came back', { messages: around({ result: 'Done.' }) }, 'unknown', null, [0, 0], 'inner'],
])('a call %s', async (_, scene, row, tab, stops = [0, 0], toolCallId = 'call-1') => {
  const drawn = await draw({ session: 'running', ...scene }, toolCallId);
  expect(drawn).toMatchObject({ row, tab, stops, shimmers: row === 'running' });
});
