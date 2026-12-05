import {
  EMBED_VERSION,
  embedCommand,
  embedRequestId,
  type EmbedEvent,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import type { z } from 'zod';
import type { embedConfig } from '@qlan-ro/mainframe-client-core/embed/bridge';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (json: string) => void };
    mainframeTranscriptReceive?: (command: unknown) => Promise<void>;
  }
}

type EventPayload<T = EmbedEvent> = T extends EmbedEvent ? Omit<T, 'version'> : never;
export function post(event: EventPayload): void {
  window.ReactNativeWebView?.postMessage(JSON.stringify({ ...event, version: EMBED_VERSION }));
}

type Controller = Pick<AcpChatController, 'getState' | 'subscribeState' | 'cancel' | 'sendMessage'>;

function canSend({ chatConfig, loadState }: ReturnType<Controller['getState']>): boolean {
  return (
    loadState.type === 'ready' &&
    chatConfig != null &&
    !chatConfig.delegation &&
    !chatConfig.directoryMissing &&
    chatConfig.status !== 'archived'
  );
}

function observe(controller: Controller): () => void {
  let lastState = '';
  const publish = () => {
    const state = controller.getState();
    const event = {
      type: 'chat-state' as const,
      chatId: state.chatId,
      load: state.loadState.type,
      runState: state.runState.type,
      queuedCount: Object.keys(state.interactions.queued).length,
      gatePending: Object.keys(state.interactions.permissions).length > 0,
      canSend: canSend(state),
    };
    const snapshot = JSON.stringify(event);
    if (lastState === snapshot) return;
    lastState = snapshot;
    post(event);
  };
  const unsubscribe = controller.subscribeState(publish);
  publish();
  return unsubscribe;
}

async function act(controller: Controller, command: { type: 'stop' } | { type: 'send'; text: string }) {
  const state = controller.getState();
  if (command.type === 'stop') {
    if (state.runState.type !== 'running') return false;
    await controller.cancel();
  } else {
    if (!canSend(state)) return false;
    await controller.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: command.text }],
      attachments: [],
      createdAt: new Date(),
      metadata: { custom: {} },
      parentId: null,
      sourceId: null,
      runConfig: undefined,
    });
  }
  return true;
}

export function installBridge({
  init,
  initialConfig,
  openChat,
}: {
  initialConfig?: z.output<typeof embedConfig>;
  init: (config: z.output<typeof embedConfig>) => Controller;
  openChat: (chatId: string) => Controller;
}) {
  let controller: Controller | undefined;
  let unsubscribe: (() => void) | undefined;
  const attach = (next: Controller) => {
    unsubscribe?.();
    controller = next;
    unsubscribe = observe(next);
  };
  window.mainframeTranscriptReceive = async (input) => {
    const id = embedRequestId.safeParse(
      input && typeof input === 'object' && 'requestId' in input ? input.requestId : undefined,
    );
    if (!id.success) return;
    const parsed = embedCommand.safeParse(input);
    let ok = false;
    try {
      if (parsed.success) {
        const command = parsed.data;
        if (command.type === 'init' && !controller) {
          attach(init(command.config));
          ok = true;
        } else if (command.type === 'open-chat' && controller) {
          attach(openChat(command.chatId));
          ok = true;
        } else if (controller && (command.type === 'send' || command.type === 'stop')) {
          ok = await act(controller, command);
        }
      }
    } catch {
      ok = false;
    } finally {
      post({ type: 'result', requestId: id.data, ok });
    }
  };
  if (initialConfig) attach(init(initialConfig));
}
