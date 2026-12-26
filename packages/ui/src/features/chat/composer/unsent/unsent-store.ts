/**
 * The one owner of a message that is not in yet, wherever it was sent from. It is kept until the
 * daemon has it, or the person edits or removes it: no composer, tab or controller has to live on.
 *
 * An entry belongs to a thread, not to a composer: the draft's id, then the session's once the draft
 * became one. Every composer of that thread shows a failed one. A failed one of a session is also
 * written down, for after a restart (`unsent-record.ts`).
 */
import type { AppendMessage, Attachment } from '@assistant-ui/react';
import type { PromptRemedy } from '@qlan-ro/mainframe-types';
import type { PendingUserMessage } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isDraftSessionId } from '@/store/layout-persist';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { sendFailureReason, sendRefusal, sendRemedyOf } from '../../controller/describe-send-error';
import type { DraftItem } from '../draft-content/draft-content-store';
import type { Composition } from '../segments/segment-model';
import { afterRestart, merged, packed, unpacked, written, type StoredEntry } from './unsent-record';

/** A composer's content as it was submitted. Never changed after. */
export interface SubmittedDraft {
  readonly text: string;
  readonly composition?: Composition;
  readonly items: readonly DraftItem[];
  readonly attachments: readonly Attachment[];
  readonly references: Readonly<Record<string, string>>;
  /** After a restart: its files and captures are with the daemon, and the entry's `message` names them. */
  readonly uploaded?: true;
}

export interface UnsentMessage {
  /** Also the `clientId` of its bubble. */
  readonly id: string;
  readonly threadId: string;
  readonly daemonId: string;
  /** What Edit puts back. Without it (a send with no composer) Edit starts from `message`. */
  readonly draft?: SubmittedDraft;
  /** The draft's setup when it was submitted: where its captures and annotations belong. */
  readonly setup?: DraftCfg;
  readonly existingSession?: boolean;
  /** What goes out, files and key included, for a Retry to send again. Undefined until its session exists. */
  readonly message?: PendingUserMessage;
  /** The page has no message box: a failed one keeps its bubble. The phone keeps the copy a restart needs. */
  readonly inTranscript?: true;
  /** From a temporary session: never written down. */
  readonly temporary?: true;
  /** The files a restart lost: they had not been uploaded. */
  readonly lostFiles?: readonly string[];
  /** The prompt was handed to the connection: without a refusal, the agent may have it. */
  readonly prompted: boolean;
  readonly previousDeliveryUnknown?: boolean;
  /** Undefined while it is on its way. */
  readonly failure?: {
    readonly reason: string;
    readonly delivery: 'none' | 'unknown';
    readonly remedy?: PromptRemedy;
  };
}

interface UnsentState {
  entries: readonly UnsentMessage[];
}

const STORAGE_KEY = 'mf:unsent';

export const useUnsentMessages = create<UnsentState>()(
  persist((): UnsentState => ({ entries: [] }), {
    name: STORAGE_KEY,
    storage: guardedStorage(),
    version: 1,
    partialize: ({ entries }) => ({ entries: entries.flatMap(written).map(packed) }),
    merge: (stored, current) => ({
      entries: merged((stored as { entries: StoredEntry[] } | undefined)?.entries.map(unpacked) ?? [], current.entries),
    }),
  }),
);

/** Where a draft's entries wait while no draft of their daemon is open. */
const NO_DRAFT = '__LOCALID_closed';

/** Another window may have changed the record: every change starts from what is stored now. */
function change(next: (entries: readonly UnsentMessage[]) => readonly UnsentMessage[]): void {
  void useUnsentMessages.persist?.rehydrate();
  const { entries } = useUnsentMessages.getState();
  const changed = next(entries);
  if (changed !== entries) useUnsentMessages.setState({ entries: changed });
}

function update(id: string | undefined, edit: (entry: UnsentMessage) => UnsentMessage): void {
  if (getUnsent(id)) change((entries) => entries.map((entry) => (entry.id === id ? edit(entry) : entry)));
}

function keep(test: (entry: UnsentMessage) => boolean): void {
  if (!useUnsentMessages.getState().entries.every(test)) change((entries) => entries.filter(test));
}

export function holdUnsent(entry: Omit<UnsentMessage, 'id' | 'daemonId' | 'prompted'> & { id?: string }): string {
  const id = entry.id ?? crypto.randomUUID();
  change((entries) => [
    ...entries.filter((other) => other.id !== id),
    { ...entry, id, daemonId: getActiveDaemon().id, prompted: false },
  ]);
  return id;
}

/** The message as it goes out, for the session it goes to. A send nobody held is held from here. */
export function recordSend(
  message: PendingUserMessage,
  { inTranscript = false, temporary = false }: { inTranscript?: boolean; temporary?: boolean } = {},
): void {
  const { clientId: id, chatId: threadId } = message;
  if (!getUnsent(id)) {
    holdUnsent({ id, threadId, existingSession: true, message, ...(inTranscript && { inTranscript }) });
  }
  update(id, (entry) => ({ ...entry, threadId, message, ...(temporary && { temporary }) }));
}

/** Its files are with the daemon: every later attempt names them. */
export function recordUpload(id: string, attachmentIds: readonly string[]): void {
  update(id, (entry) => ({ ...entry, message: entry.message && { ...entry.message, attachmentIds } }));
}

export function getUnsent(id: string | undefined): UnsentMessage | undefined {
  return id === undefined ? undefined : useUnsentMessages.getState().entries.find((entry) => entry.id === id);
}

/** Whether a thread has an entry, on its way or failed. */
export function hasUnsent(threadId: string): boolean {
  const daemonId = getActiveDaemon().id;
  return useUnsentMessages.getState().entries.some((e) => e.threadId === threadId && e.daemonId === daemonId);
}

/** What a chat of the active daemon has that did not go in. */
export function failedUnsentOf(threadId: string): UnsentMessage[] {
  const daemonId = getActiveDaemon().id;
  return useUnsentMessages
    .getState()
    .entries.filter((entry) => entry.failure && entry.threadId === threadId && entry.daemonId === daemonId);
}

/** The draft became a session. */
export function moveUnsent(id: string, threadId: string): void {
  update(id, (entry) => ({ ...entry, threadId }));
}

/** The prompt is about to be written. */
export function markPrompted(id: string | undefined): void {
  update(id, (entry) => ({ ...entry, prompted: true }));
}

/** A Retry is on its way: nothing to restore until it settles. */
export function markRetrying(id: string | undefined): void {
  update(id, ({ failure, ...entry }) => ({
    ...entry,
    prompted: false,
    previousDeliveryUnknown: entry.previousDeliveryUnknown || failure?.delivery === 'unknown',
  }));
}

/** Accepted, restored or discarded. */
export function dropUnsent(id: string | undefined): void {
  keep((entry) => entry.id !== id);
}

export function failUnsent(id: string | undefined, error: unknown): void {
  update(id, (entry) => ({
    ...entry,
    failure: {
      reason: sendFailureReason(error),
      remedy: sendRemedyOf(error),
      delivery:
        entry.previousDeliveryUnknown || (entry.prompted && sendRefusal(error) === undefined) ? 'unknown' : 'none',
    },
  }));
}

/** The draft or the session is gone. */
export function dropUnsentOf(threadId: string): void {
  const daemonId = getActiveDaemon().id;
  keep((entry) => entry.threadId !== threadId || entry.daemonId !== daemonId);
}

/** A daemon switch ends every open draft; the ids of the next ones are new. */
export function closeUnsentDrafts(): void {
  change((entries) =>
    entries.map((entry) => (isDraftSessionId(entry.threadId) ? { ...entry, threadId: NO_DRAFT } : entry)),
  );
}

/** Gives a draft what an earlier draft of this daemon left. */
export function reopenUnsentDrafts(threadId: string): void {
  const daemonId = getActiveDaemon().id;
  const waits = (entry: UnsentMessage) => entry.threadId === NO_DRAFT && entry.daemonId === daemonId;
  if (!isDraftSessionId(threadId) || !useUnsentMessages.getState().entries.some(waits)) return;
  change((entries) => entries.map((entry) => (waits(entry) ? { ...entry, threadId } : entry)));
}

// ── The message's link to its entry ──────────────────────────────────────────

const META_KEY = 'mainframeUnsentId';

export function unsentMetadata(id: string): { custom: Record<string, unknown> } {
  return { custom: { [META_KEY]: id } };
}

export function unsentIdOf(message: Pick<AppendMessage, 'metadata'>): string | undefined {
  const id = message.metadata?.custom?.[META_KEY];
  return typeof id === 'string' ? id : undefined;
}

// ── Other windows, and the end of this one ───────────────────────────────────

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) void useUnsentMessages.persist?.rehydrate();
  });
  // What is on its way when the app goes gets its answer nowhere: written down as failed, the next start shows it.
  window.addEventListener('pagehide', () => change((entries) => entries.map(afterRestart)));
}
