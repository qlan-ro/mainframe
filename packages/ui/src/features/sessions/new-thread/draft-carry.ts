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
import { proseOnly, type DraftRest, type LocalRest } from '@/features/chat/composer/draft-content/draft-rest';
import {
  carryDraft,
  closeDrafts,
  NO_DRAFT,
  placedIn,
  recordsHere,
  recordsOf,
  reopenDrafts,
  useRecordsOf,
} from '@/features/chat/outbox/outbox';
import { parkDraft, type DraftStash } from '@/features/chat/runtime/draft-stash';
import { putDraft, takeDrafts } from '@/features/chat/runtime/take-drafts';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import type { SwitchOptions } from '@/features/daemon/switch-options';
import { mfToast } from '@/lib/toast';
import { createShelf } from '@/lib/unsent-shelf';
import { isDraftSessionId } from '@/store/layout-persist';
import {
  clearDraftConfig,
  keepTemporary,
  endTemporary,
  wasTemporary,
  getDraftConfig,
  setDraftConfig,
  type DraftCfg,
} from '../runtime/draft-config';
import { isCreatePending } from '../runtime/new-thread-coordinator';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { draftGeneration, endDraftGenerations } from './draft-generation';
import { draftHasContent } from './draft-has-content';
import { temporaryAt } from './draft-privacy';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import { isDraftOpening, useIsDraftOpening } from './draft-opening';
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
  temporary?: boolean;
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
  waiting
    .entries()
    .flatMap(([worker, , drafts]) => drafts.map(({ message, temporary }) => ({ worker, message, temporary })));
export function forgetWaiting(worker: string, project: string) {
  const remain = waiting.take(worker, NEW)?.filter((draft) => draft.setup?.projectId !== project);
  if (remain?.length) waiting.keep(worker, NEW, remain);
}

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
  const { composition, ...local }: DraftRest = rest ?? proseOnly();
  const left: LeftDraft = { local, setup: getDraftConfig(threadId) };
  sayWaiting(carryDraft(threadId, to));
  push(to, {
    message: { ...message, setup: backTo?.setup, rest: { ...(backTo?.local ?? proseOnly()), composition } },
    setup: backTo?.setup,
    temporary: wasTemporary(threadId) || temporaryAt(threadId),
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
  for (const [threadId, content] of ordered) {
    const message = {
      ...content,
      boxId: placedIn(chatIdOf(threadId) ?? threadId)[0]?.id ?? content.boxId ?? crypto.randomUUID(),
    };
    const chatId = chatIdOf(threadId);
    if (chatId) {
      const title = chatControllerRegistry.get(chatId)?.getState().chatConfig?.title;
      parkDraft(chatId, {
        ...message,
        parked: { temporary: temporaryAt(chatId), title, workerLabel: getActiveDaemon().label },
      });
    } else if (threadId === going) left = carry(to, threadId, message, backTo);
    else {
      const setup = getDraftConfig(threadId);
      push(getActiveDaemon().id, {
        message,
        setup,
        temporary: wasTemporary(threadId) || temporaryAt(threadId),
        onScreen: threadId === main,
        carried: isCarriedDraft(threadId),
      });
    }
    if (isDraftSessionId(threadId)) clearDraftConfig(threadId);
    endTemporary(threadId);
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
  const box = !placedIn(threadId).length
    ? recordsOf(NO_DRAFT).find((record) => record.box && !record.typed && record.state === 'returned')
    : undefined;
  const setup = box?.setup;
  reopenDrafts(threadId, box?.id);
  if (setup && !isDraftOpening(threadId) && !getDraftConfig(threadId))
    openIn(threadId, { ...setup, task: undefined, taskKey: undefined });
}

/** `arriving`: the worker was just opened, so the draft gets its own setup back. A New started since keeps the place it was given. */
function reopen(threadId: string, draft: WaitingDraft, arriving: boolean): DraftStash {
  const { message, setup, left } = draft;
  reopenDrafts(threadId, message.boxId);
  if (draft.temporary) {
    keepTemporary(threadId);
    const current = getDraftConfig(threadId);
    if (current) setDraftConfig(threadId, { ...current, temporary: true });
  }
  if (draft.carried) useCarriedThread.setState({ id: threadId });
  if (left) left.destination = { threadId, generation: draftGeneration(threadId) };
  if (arriving || (!isDraftOpening(threadId) && !getDraftConfig(threadId))) {
    if (draft.onScreen) onScreenId = threadId;
    if (setup) openIn(threadId, setup);
    return message;
  }
  const { bound, file } = message.rest ?? proseOnly();
  if (!setup || !boundSummary(bound, file ? 1 : 0, !!(setup.task || setup.taskKey))) return message;
  const current = getDraftConfig(threadId);
  if (current && current.projectId === setup.projectId && (setup.task || setup.taskKey)) {
    setDraftConfig(threadId, { ...current, task: setup.task, taskKey: setup.taskKey });
  }
  sayRemoved(threadId, bound, setup, file);
  return { ...message, rest: proseOnly(message.rest?.composition) };
}

export function useDraftCarry(): void {
  const aui = useAui();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const arriving = useRef(true);
  const opening = useIsDraftOpening(mainThreadId);

  useEffect(() => {
    readSlots = () => aui.threads.getState();
    const stop = readChatsFrom(() => aui.threads.getState().threadItems);
    return () => {
      readSlots = null;
      stop();
    };
  }, [aui]);

  useEffect(() => {
    if (!mainThreadId || opening) return;
    const first = arriving.current;
    arriving.current = false;
    if (!isDraftSessionId(mainThreadId)) return;
    if (!first && (!isUnsentDraft(mainThreadId) || draftHasContent(aui.threads, mainThreadId))) return;
    const draft = pop(getActiveDaemon().id);
    if (draft) putDraft(mainThreadId, aui.composer, reopen(mainThreadId, draft, first));
  }, [aui, mainThreadId, opening]);

  // They may arrive after the new session is on screen.
  const closed = useRecordsOf(NO_DRAFT).length > 0;
  useEffect(() => {
    if (closed && isUnsentDraft(mainThreadId)) reopenClosed(mainThreadId);
  }, [mainThreadId, closed]);
}
