import type { ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';

const Row = () => (
  <MessagePrimitive.Root data-testid="row">
    <MessagePrimitive.Parts />
  </MessagePrimitive.Root>
);
export const components = { UserMessage: Row, AssistantMessage: Row, SystemMessage: Row };

export const make = (count: number): ThreadMessageLike[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `text ${i}`,
  }));

export function Harness({
  messages,
  children,
  isRunning = false,
}: {
  messages: ThreadMessageLike[];
  children: ReactNode;
  isRunning?: boolean;
}) {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (message) => message,
    isRunning,
    onNew: async () => {},
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root>{children}</ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

export const controller = {
  owned: true,
  viewportElement: { current: null },
  isFollowing: () => true,
  beginInteraction: () => () => undefined,
};
