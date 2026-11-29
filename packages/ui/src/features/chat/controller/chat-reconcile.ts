/**
 * Optimistic-send reconcile helpers — pure functions the controller composes.
 *
 * Reconcile = count-aware + server-authoritative (judo-A): each confirmed
 * server user-message clears at most one optimistic pending, oldest-first, by a
 * normalized-text multiset. No time window, no empty-text wildcard, no
 * over-clearing of legitimate duplicate sends. Every facade transcript
 * refresh feeds the SAME matcher with the full confirmed user-message list.
 */
import type { AppendMessage } from '@assistant-ui/react';
import type { PromptSendMeta } from '@qlan-ro/mainframe-types';
import type { ChatThreadState, PendingUserMessage } from './chat-thread-state';
import { toUploadItems } from '../composer/attachment-adapter';
import type { UploadAttachmentItem } from '../../../lib/api/attachments';
import type { LocalAttachmentPreview } from './local-attachments';

import { sendRefusal } from './describe-send-error';

let localIdCounter = 0;

export function createLocalId(prefix: string): string {
  localIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${localIdCounter.toString(36)}`;
}

export function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

// Sentinel key for attachment-only (no meaningful text) messages, so an empty
// server text can never wildcard-match a text-bearing pending.
const ATTACHMENT_KEY = '\0attachment';

export function reconcileKey(text: string): string {
  const fp = normalizeText(text);
  return fp.length > 0 ? fp : ATTACHMENT_KEY;
}

/** Any part list with `{type:'text', text}` members — DisplayContent and aui parts both qualify. */
export interface ReconcilableContent {
  readonly type: string;
  readonly text?: string;
}

export function contentKey(content: readonly ReconcilableContent[]): string {
  const textBlock = content.find((c) => c.type === 'text' && typeof c.text === 'string');
  return reconcileKey(textBlock?.text ?? '');
}

/** Parsed optimistic-send input: trimmed text + the daemon upload payload. */
export interface SendInput {
  text: string;
  uploadItems: UploadAttachmentItem[];
}

/**
 * Extract the trimmed text + upload items from an aui AppendMessage. Returns
 * null for a non-user message or an empty send (no text and no attachments), so
 * the controller can early-return without dispatching anything.
 */
export function parseSendInput(message: AppendMessage): SendInput | null {
  if (message.role !== 'user') return null;
  const textPart = message.content.find((p) => p.type === 'text');
  const text = textPart?.type === 'text' ? textPart.text.trim() : '';
  const uploadItems = toUploadItems(message.attachments);
  if (!text && uploadItems.length === 0) return null;
  return { text, uploadItems };
}

/**
 * Build the optimistic pending user-message for a send. `sendMeta` is what a
 * retry must re-carry (e.g. a `/command` invocation); `attachments` are the
 * composer's bytes, previewed until the daemon's echo replaces the pending.
 */
export function buildPendingMessage(
  chatId: string,
  text: string,
  sendMeta: PromptSendMeta = {},
  attachments: readonly LocalAttachmentPreview[] = [],
): PendingUserMessage {
  return {
    clientId: sendMeta.steer ? crypto.randomUUID() : createLocalId('local'),
    chatId,
    text,
    createdAt: Date.now(),
    status: 'pending',
    ...(Object.keys(sendMeta).length > 0 ? { sendMeta } : {}),
    ...(attachments.length > 0 ? { attachments: [...attachments] } : {}),
  };
}

export function uncertainSteer(pending: PendingUserMessage): boolean {
  return (
    pending.status === 'failed' &&
    pending.stage === 'send' &&
    pending.sendMeta?.steer === true &&
    sendRefusal(pending.error) === undefined
  );
}

export function reconcilePendings(
  pendings: Readonly<Record<string, PendingUserMessage>>,
  serverMessages: readonly { messageId?: string; content: readonly ReconcilableContent[] }[],
): string[] {
  const remaining = new Map<string, number>();
  const matched: string[] = [];
  for (const m of serverMessages) {
    const pending = m.messageId ? pendings[m.messageId] : undefined;
    if (pending?.sendMeta?.steer) {
      matched.push(pending.clientId);
      continue;
    }
    const k = contentKey(m.content);
    remaining.set(k, (remaining.get(k) ?? 0) + 1);
  }
  const oldestFirst = Object.values(pendings)
    .filter((p): p is PendingUserMessage => p.status === 'pending' && !p.sendMeta?.steer)
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const p of oldestFirst) {
    const k = reconcileKey(p.text);
    const n = remaining.get(k) ?? 0;
    if (n > 0) {
      remaining.set(k, n - 1);
      matched.push(p.clientId);
    }
  }
  return matched;
}

// ---------------------------------------------------------------------------
// Optimistic-pending reducer slice (delegated to by reduceChatThreadState)
// ---------------------------------------------------------------------------

export type LocalMessageEvent =
  | { type: 'local.message.queued'; pending: PendingUserMessage }
  | { type: 'local.message.reconciled'; clientId: string }
  | {
      type: 'local.message.failed';
      clientId: string;
      error: unknown;
      stage?: 'upload' | 'send';
      attachmentIds?: string[];
      /** Fallback source when the pending was already removed from state (e.g. a race with a correct reconcile) — the failure indicator must still render (R3.3). */
      pending?: PendingUserMessage;
    }
  | { type: 'local.message.attachments_restored'; clientId: string }
  | { type: 'local.message.retrying'; clientId: string }
  /** A queued send's previews, keyed by daemon attachment id, for its queue ref to render. */
  | { type: 'local.attachments.queued'; previews: Record<string, LocalAttachmentPreview> };

function removePending(state: ChatThreadState, clientId: string): ChatThreadState {
  if (!(clientId in state.pendingUserMessages)) return state;
  const pendingUserMessages = { ...state.pendingUserMessages };
  delete pendingUserMessages[clientId];
  return { ...state, pendingUserMessages };
}

export function reduceLocalMessageEvent(state: ChatThreadState, event: LocalMessageEvent): ChatThreadState {
  switch (event.type) {
    case 'local.message.queued':
      return {
        ...state,
        pendingUserMessages: {
          ...state.pendingUserMessages,
          [event.pending.clientId]: event.pending,
        },
      };

    case 'local.message.reconciled':
      return removePending(state, event.clientId);

    case 'local.message.failed': {
      const existing = state.pendingUserMessages[event.clientId];
      if (!existing && event.pending?.sendMeta?.steer) return state;
      const current = existing ?? event.pending;
      if (!current) return state;
      const { attachments, ...rest } = current;
      const steer = current.sendMeta?.steer === true;
      const sendMeta =
        steer && event.attachmentIds ? { ...current.sendMeta, attachmentIds: event.attachmentIds } : current.sendMeta;
      return {
        ...state,
        pendingUserMessages: {
          ...state.pendingUserMessages,
          [event.clientId]: {
            ...rest,
            sendMeta,
            ...(steer && attachments && { attachments }),
            status: 'failed',
            error: event.error,
            stage: event.stage,
          },
        },
        // A send that failed ends no run: it reached nobody.
        ...(!state.run?.confirmed && { runState: { type: 'error', error: event.error }, run: null }),
      };
    }

    case 'local.message.attachments_restored': {
      const current = state.pendingUserMessages[event.clientId];
      if (!current || current.attachmentsRestored) return state;
      return {
        ...state,
        pendingUserMessages: {
          ...state.pendingUserMessages,
          [event.clientId]: { ...current, attachmentsRestored: true },
        },
      };
    }

    case 'local.attachments.queued':
      return Object.keys(event.previews).length === 0
        ? state
        : { ...state, queuedAttachmentPreviews: { ...state.queuedAttachmentPreviews, ...event.previews } };

    case 'local.message.retrying': {
      const current = state.pendingUserMessages[event.clientId];
      if (!current) return state;
      const retrying: PendingUserMessage = { ...current, status: 'pending' };
      delete retrying.error;
      delete retrying.stage;
      delete retrying.attachmentsRestored;
      return {
        ...state,
        pendingUserMessages: {
          ...state.pendingUserMessages,
          [event.clientId]: retrying,
        },
      };
    }
  }
}
