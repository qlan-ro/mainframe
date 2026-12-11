/** Mounts `MarkdownText` and `ReasoningText` behind the real item → thread state → runtime pipeline. */
import { createContext, useContext, useMemo, type ComponentType } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  AuiConfig,
  AuiProvider,
  ExternalThread,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { projectChatThreadRepository } from '../../controller/project-messages';
import { isRunningFromState } from '../../runtime/chat-extras';
import { useNativeThreadMessages } from '../../runtime/use-native-thread-messages';
import { toAuiMessages } from '../../view-model/aui-bridge';
import { convertAcpItems } from '../../view-model/convert-acp-item';
import { MarkdownText } from '../markdown-text';
import { ReasoningText } from '../ReasoningText';

/** `epoch` remounts the parts; `index` mounts one part by its index, so a new one reuses the element. */
interface PartView {
  epoch?: number;
  index?: number;
}
const View = createContext<PartView>({});

const Reasoning = () => (
  <div data-text-part>
    <ReasoningText />
  </div>
);
function Assistant() {
  const { epoch, index } = useContext(View);
  return (
    <MessagePrimitive.Root>
      {index !== undefined ? (
        <MessagePrimitive.PartByIndex index={index} components={{ Text: MarkdownText, Reasoning }} />
      ) : (
        <MessagePrimitive.GroupedParts groupBy={() => []} indicator="never">
          {({ part }) => {
            if (part.type === 'text') return <MarkdownText key={epoch} {...part} />;
            return part.type === 'reasoning' ? <Reasoning /> : null;
          }}
        </MessagePrimitive.GroupedParts>
      )}
    </MessagePrimitive.Root>
  );
}
const Messages = () => (
  <ThreadPrimitive.Messages components={{ AssistantMessage: Assistant, UserMessage: () => null }} />
);

type Thread = ComponentType<{ state: ChatThreadState }>;
const onNew = async () => {};

export const MainThread: Thread = ({ state }) => {
  const messageRepository = useMemo(() => projectChatThreadRepository(state), [state]);
  const isRunning = isRunningFromState(state);
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messageRepository, isRunning, onNew });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <Messages />
    </AssistantRuntimeProvider>
  );
};

function SplitMessages({ state }: { state: ChatThreadState }) {
  const messages = useNativeThreadMessages(state);
  const config = useMemo(() => {
    const isRunning = isRunningFromState(state);
    return AuiConfig({ thread: ExternalThread({ messages: toAuiMessages(messages), isRunning, onNew }) });
  }, [messages, state]);
  return (
    <AuiProvider extends={useAui()} config={config}>
      <Messages />
    </AuiProvider>
  );
}
export const SplitThread: Thread = ({ state }) => {
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages: [], isRunning: false, onNew });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <SplitMessages state={state} />
    </AssistantRuntimeProvider>
  );
};

interface ItemOptions {
  kind?: 'text' | 'reasoning';
  id?: string;
  containerId?: string;
  streaming?: boolean;
  origin?: 'live' | 'replay';
  meta?: Record<string, unknown>;
}
export function item(text: string, options: ItemOptions = {}): AccumulatedItem {
  const { kind = 'text', id = 'm1', containerId = id, streaming, origin = 'live', meta } = options;
  const shared = {
    id,
    origin,
    content: [{ type: 'text' as const, text }],
    meta: { '_mainframe.dev': { containerId, ...(streaming === undefined ? {} : { streaming }), ...meta } },
  };
  return kind === 'text' ? { kind: 'message', role: 'agent', ...shared } : { kind: 'thought', ...shared };
}

export function threadState(items: AccumulatedItem[], { running = true, authoritative = false } = {}): ChatThreadState {
  let state = createChatThreadState('chat');
  if (authoritative)
    state = reduceChatThreadState(state, { type: 'capabilities.updated', authoritativeItemStreaming: true });
  state = reduceChatThreadState(state, { type: 'run.started' });
  const messages = convertAcpItems(items, () => new Date(0));
  state = reduceChatThreadState(state, { type: 'transcript.updated', messages });
  return running ? state : reduceChatThreadState(state, { type: 'run.stopped' });
}

/** The scheduler flushes store updates on a macrotask that fake timers do not cover. */
export const flush = () => act(async () => void (await new Promise((resolve) => setImmediate(resolve))));
export const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
export const textParts = () => [...document.querySelectorAll('[data-text-part]')];
export const shown = (index = 0) => textParts()[index]?.textContent ?? '';

export function mountState(first: ChatThreadState, Thread: Thread = MainThread) {
  const tree = (state: ChatThreadState, view: PartView) => (
    <View.Provider value={view}>
      <Thread state={state} />
    </View.Provider>
  );
  const { rerender, unmount } = render(tree(first, {}));
  const update = async (state: ChatThreadState, view: PartView = {}) => {
    rerender(tree(state, view));
    await flush();
  };
  return { update, unmount };
}

export function mount(items: AccumulatedItem[], running = true) {
  const { update, unmount } = mountState(threadState(items, { running }));
  return { unmount, update: (next: AccumulatedItem[], on = true) => update(threadState(next, { running: on })) };
}

export function installRevealClock() {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    });
  });
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}
