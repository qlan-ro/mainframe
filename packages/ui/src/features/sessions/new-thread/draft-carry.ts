/**
 * What happens to unsent messages when the active worker changes: everything
 * mounted for the old one goes, the composers included. Each message waits on
 * its own worker, a session's under the session and a new session's here, until
 * the person is back.
 *
 * Only a switch the person made for the new session on screen takes it along:
 * its prose, quotes and attached files go, and what belongs to the old place
 * stays behind (`move-draft.ts`).
 */
import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { useAui, useAuiState } from '@assistant-ui/react';
import { boundSummary } from '@/features/chat/composer/draft-content/bound-content';
import {
  joinText,
  NOTHING_LOCAL,
  proseOnly,
  type DraftRest,
  type LocalRest,
} from '@/features/chat/composer/draft-content/draft-rest';
import { closeUnsentDrafts, reopenUnsentDrafts } from '@/features/chat/composer/unsent/unsent-store';
import { hasStash, parkDraft, peekStash, type DraftStash } from '@/features/chat/runtime/draft-stash';
import { putDraft, takeDrafts } from '@/features/chat/runtime/take-drafts';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import type { Composition } from '@/features/chat/composer/segments/segment-model';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { serializeComposition } from '@/features/chat/composer/segments/serialize-composition';
import { writtenNow } from '@/features/chat/composer/unsent/open-composers';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SwitchOptions } from '@/features/daemon/switch-options';
import { mfToast } from '@/lib/toast';
import { createShelf } from '@/lib/unsent-shelf';
import { isDraftSessionId } from '@/store/layout-persist';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import { clearDraftConfig, getDraftConfig, setDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { isCreatePending } from '../runtime/new-thread-coordinator';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { draftGeneration, endDraftGenerations } from './draft-generation';
import { draftHasContent } from './draft-has-content';
import { sayRemoved } from './move-draft';

/** The place a new session left when it was taken to another worker, with what belongs there. */
export interface LeftDraft {
  local: LocalRest;
  setup?: DraftCfg;
  destination?: { threadId: string; generation: string };
}

interface WaitingDraft {
  message: DraftStash;
  setup?: DraftCfg;
  onScreen: boolean;
  /** It was brought here from another worker. */
  carried: boolean;
  left?: LeftDraft;
}

const NEW = 'new-sessions';
const waiting = createShelf<WaitingDraft[]>();
export const hasWaitingDrafts = () => waiting.entries().some(([, , drafts]) => drafts.length > 0);
const push = (workerId: string, draft: WaitingDraft) =>
  waiting.keep(workerId, NEW, [...(waiting.peek(workerId, NEW) ?? []), draft]);
function pop(workerId: string): WaitingDraft | undefined {
  const drafts = waiting.take(workerId, NEW) ?? [];
  if (drafts.length > 1) waiting.keep(workerId, NEW, drafts.slice(0, -1));
  return drafts[drafts.length - 1];
}

let readSlots: (() => { mainThreadId: string | null; newThreadId: string | null | undefined }) | null = null;
let onScreenId: string | null = null;
export const useCarriedThread = create<{ id: string | null }>(() => ({ id: null }));

/** The draft on screen came from another worker. */
export const isCarriedDraft = (threadId: string | null): boolean =>
  threadId != null && threadId === useCarriedThread.getState().id;

/** The boot selection must not leave a draft that was on screen when the person was last here. */
export const isReopenedDraft = (threadId: string | null): boolean => threadId != null && threadId === onScreenId;

export function chatIdOf(threadId: string): string | undefined {
  if (!isDraftSessionId(threadId)) return threadId;
  const controller = chatControllerRegistry.get(threadId);
  return controller?.hasRemoteId() ? controller.getDaemonId() : undefined;
}

/** Whether a message to this chat, on the active worker, was written and not sent. */
export function hasUnsentMessage(chatId: string): boolean {
  if (hasStash(chatId)) return true;
  const segments = useComposerSegments.getState().byThread;
  return writtenNow().some(({ threadId, text, attachments }) => {
    if (chatIdOf(threadId) !== chatId) return false;
    const { liveQuote, committed = [] } = segments[threadId] ?? {};
    return /\S/.test(text) || attachments.length + committed.length + draftItemsOf(threadId).length > 0 || !!liveQuote;
  });
}

const wordsOf = (text: string, { committed, liveQuote }: Composition = { committed: [], liveQuote: null }) =>
  serializeComposition(committed, { quote: liveQuote?.text ?? null, text });

/** The words of that message with its quotes, for a record that has to outlive the app. */
export function unsentText(chatId: string): string {
  const segments = useComposerSegments.getState().byThread;
  // A session's quotes stay when its composer goes.
  const texts = new Map(segments[chatId] ? [[chatId, '']] : []);
  for (const { threadId, text } of writtenNow())
    if (chatIdOf(threadId) === chatId) texts.set(threadId, joinText(texts.get(threadId) ?? '', text));
  const stashed = peekStash(chatId);
  return joinText(
    stashed ? wordsOf(stashed.text, stashed.rest?.composition) : '',
    ...[...texts].map(([threadId, text]) => wordsOf(text, segments[threadId])),
  );
}

/** Files are only in memory, so the ones in that message don't outlive the app. */
export const hasUnsentFiles = (chatId: string): boolean =>
  !!peekStash(chatId)?.attachments.length ||
  writtenNow().some(({ threadId, attachments }) => attachments.length > 0 && chatIdOf(threadId) === chatId);

const isUnsentDraft = (threadId: string | null | undefined): threadId is string =>
  threadId != null && isDraftSessionId(threadId) && !chatIdOf(threadId) && !isCreatePending(threadId);

/** Whether `threadId` is still the new session it was at `generation`, on screen or behind another one. */
function isAlive(threadId: string, generation: string): boolean {
  const { mainThreadId, newThreadId } = readSlots?.() ?? {};
  return (
    (threadId === mainThreadId || threadId === newThreadId) &&
    draftGeneration(threadId) === generation &&
    isUnsentDraft(threadId)
  );
}

/** Watches the new session on screen: true until it is sent, closed or left for something else. */
export function watchDraft(threadId: string): () => boolean {
  const generation = draftGeneration(threadId);
  return () => readSlots?.().mainThreadId === threadId && isAlive(threadId, generation);
}

function carry(to: string, threadId: string, message: DraftStash, backTo?: LeftDraft): LeftDraft {
  const { rest } = message;
  const { composition, ...local }: DraftRest = rest ?? NOTHING_LOCAL;
  const left: LeftDraft = { local, setup: getDraftConfig(threadId) };
  push(to, {
    message: { ...message, rest: { ...(backTo?.local ?? NOTHING_LOCAL), composition } },
    setup: backTo?.setup,
    onScreen: true,
    carried: true,
    left,
  });
  return left;
}

/** Before the switch to worker `to`. Answers with what a draft that goes along left here. */
export function leaveWorker(to: string, { carry: mode, backTo }: SwitchOptions = {}): LeftDraft | undefined {
  const main = readSlots?.().mainThreadId ?? undefined;
  const chosen = mode && (backTo?.destination?.threadId ?? main);
  const going = isUnsentDraft(chosen) ? chosen : undefined;
  const drafts = takeDrafts(main);
  if (going && mode === 'always' && !drafts.has(going)) drafts.set(going, { text: '', attachments: [] });
  let left: LeftDraft | undefined;
  // The one on screen last: it is the first to come back.
  const ordered = [...drafts].sort(([a], [b]) => Number(a === main) - Number(b === main));
  for (const [threadId, message] of ordered) {
    const chatId = chatIdOf(threadId);
    if (chatId) parkDraft(chatId, message);
    else if (threadId === going) left = carry(to, threadId, message, backTo);
    else {
      const setup = getDraftConfig(threadId);
      push(getActiveDaemon().id, { message, setup, onScreen: threadId === main, carried: isCarriedDraft(threadId) });
    }
    if (isDraftSessionId(threadId)) clearDraftConfig(threadId);
  }
  useCarriedThread.setState({ id: null });
  onScreenId = null;
  closeUnsentDrafts();
  endDraftGenerations();
  return left;
}

export function canUndoDaemonDraft({ destination }: LeftDraft): boolean {
  if (destination && isAlive(destination.threadId, destination.generation)) return true;
  mfToast.info('Nothing to undo', { description: 'That draft was sent or closed.' });
  return false;
}

function openIn(threadId: string, setup: DraftCfg): void {
  setDraftConfig(threadId, setup);
  useNewThreadReady.getState().beginReadyReplacement(threadId);
}

/** `arriving`: the worker was just opened, so the draft gets its own setup back. A New started since keeps the place it was given. */
function reopen(threadId: string, draft: WaitingDraft, arriving: boolean): DraftStash {
  const { message, setup, left } = draft;
  if (draft.carried) useCarriedThread.setState({ id: threadId });
  if (left) left.destination = { threadId, generation: draftGeneration(threadId) };
  if (arriving) {
    if (draft.onScreen) onScreenId = threadId;
    if (setup) openIn(threadId, setup);
    return message;
  }
  const bound = message.rest?.bound;
  if (!setup || !bound || boundSummary(bound) === '') return message;
  sayRemoved(threadId, bound, setup);
  return { ...message, rest: proseOnly(message.rest?.composition) };
}

export function useDraftCarry(): void {
  const aui = useAui();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const arriving = useRef(true);

  useEffect(() => {
    readSlots = () => aui.threads.getState();
    return () => {
      readSlots = null;
    };
  }, [aui]);

  useEffect(() => {
    if (!mainThreadId) return;
    const first = arriving.current;
    arriving.current = false;
    if (!isDraftSessionId(mainThreadId)) return;
    if (!first && (!isUnsentDraft(mainThreadId) || draftHasContent(aui.threads, mainThreadId))) return;
    const draft = pop(getActiveDaemon().id);
    if (draft) putDraft(mainThreadId, aui.composer, reopen(mainThreadId, draft, first));
  }, [aui, mainThreadId]);

  useEffect(() => {
    if (mainThreadId && isDraftSessionId(mainThreadId)) reopenUnsentDrafts(mainThreadId);
  }, [mainThreadId]);
}
