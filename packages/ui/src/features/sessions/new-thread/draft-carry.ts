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
  NOTHING_LOCAL,
  proseOnly,
  type DraftRest,
  type LocalRest,
} from '@/features/chat/composer/draft-content/draft-rest';
import {
  carryDraft,
  closeDrafts,
  isClosedDraft,
  NO_DRAFT,
  recordsHere,
  recordsOf,
  reopenDrafts,
  useOutbox,
} from '@/features/chat/outbox/outbox';
import { parkDraft, type DraftStash } from '@/features/chat/runtime/draft-stash';
import { putDraft, takeDrafts } from '@/features/chat/runtime/take-drafts';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { SwitchOptions } from '@/features/daemon/switch-options';
import { mfToast } from '@/lib/toast';
import { createShelf } from '@/lib/unsent-shelf';
import { isDraftSessionId } from '@/store/layout-persist';
import { clearDraftConfig, getDraftConfig, setDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { isCreatePending } from '../runtime/new-thread-coordinator';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { draftGeneration, endDraftGenerations } from './draft-generation';
import { draftHasContent } from './draft-has-content';
import { isDraftOpening } from './draft-opening';
import { sayRemoved } from './move-draft';
import { chatIdOf, flushBox, readChatsFrom } from './unsent-in-chat';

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
/** The new sessions of every worker that no composer holds. */
export const waitingDrafts = () =>
  waiting.entries().flatMap(([worker, , drafts]) => drafts.map(({ message, setup }) => ({ worker, message, setup })));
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

function sayWaiting(rows: number): void {
  if (rows === 0) return;
  const place = workerInSentence(getActiveDaemon().label);
  mfToast.info(
    rows === 1 ? `A message that wasn’t sent stays on ${place}` : `${rows} messages that weren’t sent stay on ${place}`,
    { description: 'You find it above the message box of a new session there.' },
  );
}

function carry(to: string, threadId: string, message: DraftStash, backTo?: LeftDraft): LeftDraft {
  const { rest } = message;
  const { composition, ...local }: DraftRest = rest ?? NOTHING_LOCAL;
  const left: LeftDraft = { local, setup: getDraftConfig(threadId) };
  sayWaiting(carryDraft(threadId, to));
  push(to, {
    message: { ...message, setup: backTo?.setup, rest: { ...(backTo?.local ?? NOTHING_LOCAL), composition } },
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
  for (const chat of new Set(
    recordsHere()
      .filter((r) => r.state === 'placed')
      .map((r) => r.chat),
  ))
    flushBox(chat);
  const drafts = takeDrafts();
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
  closeDrafts();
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

/** What a closed app left of new sessions. One written elsewhere is put where it was, unless a place was picked already. */
function reopenClosed(threadId: string): void {
  const setup = recordsOf(NO_DRAFT).find((record) => record.box && record.setup)?.setup;
  reopenDrafts(threadId);
  if (setup && !isDraftOpening(threadId) && !getDraftConfig(threadId))
    openIn(threadId, { ...setup, task: undefined, taskKey: undefined });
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
  const { bound, file } = message.rest ?? NOTHING_LOCAL;
  if (!setup || !boundSummary(bound, file ? 1 : 0, !!(setup.task || setup.taskKey))) return message;
  sayRemoved(threadId, bound, setup, file);
  return { ...message, rest: proseOnly(message.rest?.composition) };
}

export function useDraftCarry(): void {
  const aui = useAui();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const arriving = useRef(true);

  useEffect(() => {
    readSlots = () => aui.threads.getState();
    const stop = readChatsFrom(() => aui.threads.getState().threadItems);
    return () => {
      readSlots = null;
      stop();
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

  // They may arrive after the new session is on screen.
  const closed = useOutbox((s) => s.records.some(isClosedDraft));
  useEffect(() => {
    if (closed && isUnsentDraft(mainThreadId)) reopenClosed(mainThreadId);
  }, [mainThreadId, closed]);
}
