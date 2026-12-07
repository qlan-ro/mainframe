import {
  EMBED_VERSION,
  embedMessageActions,
  embedOpenSession,
  embedQueueRows,
  httpUrl,
} from '@qlan-ro/mainframe-client-core/embed/bridge';

export const transcriptEmbedEnabled = process.env.EXPO_PUBLIC_TRANSCRIPT_EMBED === '1';

export function embedNavigationAllowed(document: string, url: string) {
  return url === document;
}

export function embedExternalLink(value: string, document: string, endpoint: string) {
  try {
    const url = httpUrl(value);
    if (!url) return;
    if ([new URL(document).origin, endpoint].includes(url.origin)) return;
    return url.href;
  } catch {
    return;
  }
}

type BridgeEvent =
  | ReturnType<typeof embedMessageActions.parse>
  | ReturnType<typeof embedOpenSession.parse>
  | { type: 'ready' | 'error' }
  | { type: 'result'; requestId: string; ok: boolean; code?: 'queued_message_gone' | 'send_failed' }
  | { type: 'open-link'; url: string }
  | { type: 'quote'; chatId: string; text: string }
  | {
      type: 'chat-state';
      chatId: string;
      canSend: boolean;
      load: string;
      runState: string;
      queuedCount: number;
      contextPercent?: number;
      queueRows?: { messageId: string; content: string }[];
    };

export function decodeEmbedEvent(data: string): BridgeEvent | undefined {
  try {
    const event = JSON.parse(data);
    if (event?.version !== EMBED_VERSION) return;
    switch (event.type) {
      case 'ready':
      case 'error':
        return event;
      case 'message-actions':
        return embedMessageActions.safeParse(event).data;
      case 'open-session':
        return embedOpenSession.safeParse(event).data;
      case 'quote':
        return typeof event.chatId === 'string' && typeof event.text === 'string' ? event : undefined;
      case 'open-link':
        return typeof event.url === 'string' ? event : undefined;
      case 'result':
        return typeof event.requestId === 'string' &&
          typeof event.ok === 'boolean' &&
          (event.code === undefined ||
            (!event.ok && (event.code === 'queued_message_gone' || event.code === 'send_failed')))
          ? event
          : undefined;
      case 'chat-state':
        return typeof event.chatId === 'string' &&
          typeof event.canSend === 'boolean' &&
          ['idle', 'loading', 'ready', 'error'].includes(event.load) &&
          ['idle', 'running', 'cancelling', 'error'].includes(event.runState) &&
          Number.isSafeInteger(event.queuedCount) &&
          event.queuedCount >= 0 &&
          (event.contextPercent === undefined || Number.isFinite(event.contextPercent)) &&
          (event.queueRows === undefined || embedQueueRows.safeParse(event.queueRows).success)
          ? event
          : undefined;
    }
  } catch {
    return;
  }
}
