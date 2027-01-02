import { PREVIEW_DOCUMENTS } from '@qlan-ro/mainframe-client-core/api/html-previews';
import {
  EMBED_VERSION,
  embedBotAnswer,
  embedFindState,
  embedLinkActions,
  embedMessageActions,
  embedOpenSession,
  embedPageState,
  embedHeldRows,
  embedQueueRows,
  embedRulesRequest,
  embedSends,
  embedTakeBack,
  embedSessionCommands,
  embedSessionConfig,
  httpUrl,
  type EmbedResultCode,
} from '@qlan-ro/mainframe-client-core/embed/bridge';
import { embedUnsettledSend, type EmbedUnsettledSend } from '@qlan-ro/mainframe-client-core/embed/unsettled-send';

const RESULT_CODES: readonly unknown[] = [
  'queued_message_gone',
  'send_failed',
  'held_changed',
] satisfies EmbedResultCode[];

/** The verified archive's hash names the document, so a WebView cache from an older build never serves it. */
export function transcriptDocumentUrl(server: string, sha256: string) {
  const url = new URL('/transcript.html', server);
  url.searchParams.set('v', sha256);
  return url.href;
}

/** The page itself, and what its HTML previews load in their frames: iOS asks for both. */
export function embedNavigationAllowed(document: string, { url, isTopFrame }: { url: string; isTopFrame?: boolean }) {
  if (url === document) return true;
  if (isTopFrame !== false) return false;
  return url === 'about:srcdoc' || httpUrl(url)?.pathname.startsWith(PREVIEW_DOCUMENTS) === true;
}

export function embedExternalLink(value: string, document: string, endpoint: string) {
  try {
    if (/^mailto:/i.test(value)) return value;
    const url = httpUrl(value);
    if (!url) return;
    if ([new URL(document).origin, endpoint].includes(url.origin)) return;
    return url.href;
  } catch {
    return;
  }
}

export type BridgeEvent =
  | ReturnType<typeof embedBotAnswer.parse>
  | ReturnType<typeof embedMessageActions.parse>
  | ReturnType<typeof embedLinkActions.parse>
  | ReturnType<typeof embedOpenSession.parse>
  | ReturnType<typeof embedSessionCommands.parse>
  | ReturnType<typeof embedSessionConfig.parse>
  | ReturnType<typeof embedFindState.parse>
  | ReturnType<typeof embedPageState.parse>
  | ReturnType<typeof embedRulesRequest.parse>
  | ReturnType<typeof embedSends.parse>
  | ReturnType<typeof embedTakeBack.parse>
  | { type: 'ready' | 'error' | 'archive-outdated' }
  | { type: 'result'; requestId: string; ok: boolean; code?: EmbedResultCode; unsettled?: EmbedUnsettledSend }
  | { type: 'open-link'; url: string }
  | { type: 'quote'; chatId: string; text: string }
  | {
      type: 'chat-state';
      chatId: string;
      gatePending?: boolean;
      canSend: boolean;
      load: string;
      runState: string;
      queuedCount: number;
      hasMessages: boolean;
      contextPercent?: number;
      queueRows?: ReturnType<typeof embedQueueRows.parse>;
      heldRows?: ReturnType<typeof embedHeldRows.parse>;
    };

/** Only the page's own events: a frame inside it reaches the app too, but doesn't know `secret`. */
export function decodeEmbedEvent(data: string, secret: string): BridgeEvent | undefined {
  try {
    const { secret: given, ...event } = JSON.parse(data);
    if (event.version !== EMBED_VERSION) return;
    // The page learns the secret from the first command, which answers its `ready`.
    if (event.type !== 'ready' && given !== secret) return;
    switch (event.type) {
      case 'ready':
      case 'error':
        return event;
      case 'message-actions':
        return embedMessageActions.safeParse(event).data;
      case 'link-actions':
        return embedLinkActions.safeParse(event).data;
      case 'bot-answer':
        return embedBotAnswer.safeParse(event).data;
      case 'open-session':
        return embedOpenSession.safeParse(event).data;
      case 'commands':
        return embedSessionCommands.safeParse(event).data;
      case 'config':
        return embedSessionConfig.safeParse(event).data;
      case 'project-rules':
        return embedRulesRequest.safeParse(event).data;
      case 'sends':
        return embedSends.safeParse(event).data;
      case 'take-back':
        return embedTakeBack.safeParse(event).data;
      case 'find-state':
        return embedFindState.safeParse(event).data;
      case 'page':
        return embedPageState.safeParse(event).data;
      case 'quote':
        return typeof event.chatId === 'string' && typeof event.text === 'string' ? event : undefined;
      case 'open-link':
        return typeof event.url === 'string' ? event : undefined;
      case 'result':
        return typeof event.requestId === 'string' &&
          typeof event.ok === 'boolean' &&
          (event.code === undefined || (!event.ok && RESULT_CODES.includes(event.code))) &&
          (event.unsettled === undefined || embedUnsettledSend.safeParse(event.unsettled).success)
          ? event
          : undefined;
      case 'chat-state':
        if (typeof event.chatId === 'string' && event.hasMessages === undefined) {
          return { type: 'archive-outdated' };
        }
        return typeof event.chatId === 'string' &&
          typeof event.canSend === 'boolean' &&
          (event.gatePending === undefined || typeof event.gatePending === 'boolean') &&
          typeof event.hasMessages === 'boolean' &&
          ['idle', 'loading', 'ready', 'error'].includes(event.load) &&
          ['idle', 'running', 'cancelling', 'error'].includes(event.runState) &&
          Number.isSafeInteger(event.queuedCount) &&
          event.queuedCount >= 0 &&
          (event.contextPercent === undefined || Number.isFinite(event.contextPercent)) &&
          (event.queueRows === undefined || embedQueueRows.safeParse(event.queueRows).success) &&
          (event.heldRows === undefined || embedHeldRows.safeParse(event.heldRows).success)
          ? event
          : undefined;
    }
  } catch {
    return;
  }
}

export type BridgeFailure =
  | 'archive-outdated'
  | 'startup-timeout'
  | 'connection-settings'
  | 'init-rejected'
  | 'init-timeout'
  | 'init-unavailable'
  | 'open-chat';

export type CommandOutcome =
  | 'accepted'
  | 'send_failed'
  | 'queued_message_gone'
  | 'held_changed'
  | 'rejected'
  | 'timeout'
  | 'page-reset'
  | 'unavailable';

/** The held rows a Send was bound to changed, or a Stop overtook it: nothing was sent. */
export class HeldBatchChanged extends Error {
  constructor() {
    super('The held messages changed before they could be sent.');
    this.name = 'HeldBatchChanged';
  }
}

export function commandDiagnostic(type: string, outcome: CommandOutcome, started: number) {
  if (process.env.EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS === '1') {
    console.info('[shared transcript]', type, outcome, Date.now() - started);
  }
  return outcome;
}

export const emptyTranscriptState = {
  chatId: '',
  load: 'idle',
  canSend: false,
  running: false,
  gatePending: false,
  queuedCount: 0,
  hasMessages: false,
  stopping: false,
  contextPercent: undefined as number | undefined,
  queueRows: [] as ReturnType<typeof embedQueueRows.parse>,
  heldRows: [] as ReturnType<typeof embedHeldRows.parse>,
};
