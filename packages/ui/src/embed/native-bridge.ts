import { EMBED_VERSION, embedCommand, type EmbedEvent } from '@qlan-ro/mainframe-client-core/embed/bridge';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { isRunningFromState } from '@/features/chat/runtime/chat-extras';

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (json: string) => void };
    mainframeTranscriptReceive?: (command: unknown) => void;
  }
}

type EventPayload<T = EmbedEvent> = T extends EmbedEvent ? Omit<T, 'version'> : never;
export function post(event: EventPayload): void {
  window.ReactNativeWebView?.postMessage(JSON.stringify({ ...event, version: EMBED_VERSION }));
}

function canSend(controller: AcpChatController): boolean {
  const { chatConfig, loadState } = controller.getState();
  return (
    loadState.type === 'ready' &&
    chatConfig != null &&
    !chatConfig.delegation &&
    !chatConfig.directoryMissing &&
    chatConfig.status !== 'archived'
  );
}

export function installBridge(controller: AcpChatController): void {
  let lastState = '';
  const publish = () => {
    const state = controller.getState();
    const event = {
      type: 'chat-state' as const,
      chatId: state.chatId,
      load: state.loadState.type,
      running: isRunningFromState(state),
      queuedCount: Object.keys(state.interactions.queued).length,
      gatePending: Object.keys(state.interactions.permissions).length > 0,
      canSend: canSend(controller),
    };
    const snapshot = JSON.stringify(event);
    if (lastState === snapshot) return;
    lastState = snapshot;
    post(event);
  };

  window.mainframeTranscriptReceive = async (input) => {
    const parsed = embedCommand.safeParse(input);
    if (!parsed.success) return;
    const command = parsed.data;
    let ok = false;
    try {
      if (canSend(controller)) {
        if (command.type === 'stop') await controller.cancel();
        else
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
        ok = true;
      }
    } catch {
      ok = false;
    } finally {
      post({ type: 'result', requestId: command.requestId, ok });
    }
  };

  controller.subscribeState(publish);
  post({ type: 'ready' });
  publish();
}
