/**
 * A daemon switch remounts everything that belongs to the old daemon, the open
 * draft included. Its prose, quotes and attached files go along to the new
 * daemon's draft; what belongs to the old place stays behind (`move-draft.ts`).
 */
import { create } from 'zustand';
import { useEffect } from 'react';
import { useAui, useAuiState, type Attachment } from '@assistant-ui/react';
import {
  boundSummary,
  putBound,
  takeBound,
  type BoundContent,
} from '@/features/chat/composer/draft-content/bound-content';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { restoreDraft } from '@/features/chat/composer/unsent/restore-draft';
import {
  closeUnsentDrafts,
  reopenUnsentDrafts,
  type SubmittedDraft,
} from '@/features/chat/composer/unsent/unsent-store';
import { getDraftConfig, setDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { isDraftSessionId } from '@/store/layout-persist';
import { mfToast } from '@/lib/toast';
import { draftGeneration, endDraftGenerations } from './draft-generation';
import { parkOpenMessage } from './parked-message';
import { isCreatePending } from '../runtime/new-thread-coordinator';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';

interface OpenDraft {
  threadId: string;
  text: string;
  attachments: readonly Attachment[];
}

export interface LeftDraft {
  prose: SubmittedDraft;
  bound: BoundContent;
  setup?: DraftCfg;
  destination?: { threadId: string; generation: string };
}

type CarriedDraft = { prose: SubmittedDraft; restore?: LeftDraft; move?: LeftDraft };

let readOpenDraft: (() => OpenDraft | undefined) | null = null;
let carried: CarriedDraft | null = null;
export const useCarriedThread = create<{ id: string | null }>(() => ({ id: null }));
let holdOpen = false;

/** Run on opens the draft on the other worker even when nothing is written in it yet. */
export function holdDraftOpen(on: boolean): void {
  holdOpen = on;
}

const isEmpty = ({ text, attachments, composition }: SubmittedDraft) =>
  text === '' && attachments.length === 0 && !composition?.committed.length && !composition?.liveQuote;

/** Before a daemon switch: takes the open draft along. Undefined when no draft is open. */
export function leaveDaemonDraft(carry = true): LeftDraft | undefined {
  parkOpenMessage();
  const open = carry ? readOpenDraft?.() : undefined;
  useCarriedThread.setState({ id: null });
  const left: LeftDraft | undefined = open && {
    prose: {
      text: open.text,
      composition: useComposerSegments.getState().byThread[open.threadId],
      items: [],
      attachments: [...open.attachments],
      references: {},
    },
    bound: takeBound(open.threadId),
    setup: getDraftConfig(open.threadId),
  };
  carried =
    left && (holdOpen || !isEmpty(left.prose) || boundSummary(left.bound) !== '')
      ? { prose: left.prose, move: left }
      : null;
  closeUnsentDrafts();
  endDraftGenerations();
  return left;
}

/** An Undo of the switch: the draft goes back as it was, with what was written in it since. */
export function returnToDaemonDraft(left: LeftDraft): void {
  carried = { prose: carried?.prose ?? left.prose, move: carried?.move, restore: left };
}

export function canUndoDaemonDraft({ destination }: LeftDraft): boolean {
  if (destination) {
    const { threadId, generation } = destination;
    if (
      readOpenDraft?.()?.threadId === threadId &&
      draftGeneration(threadId) === generation &&
      !isCreatePending(threadId) &&
      !chatControllerRegistry.get(threadId)?.hasRemoteId()
    ) {
      return true;
    }
  }
  mfToast.info('Nothing to undo', { description: 'That draft was sent or closed.' });
  return false;
}

function openIn(threadId: string, setup: DraftCfg): void {
  setDraftConfig(threadId, setup);
  useNewThreadReady.getState().beginReadyReplacement(threadId);
}

/** The boot selection must not leave a draft the user brought along. */
export const isCarriedDraft = (threadId: string | null): boolean =>
  threadId != null && threadId === useCarriedThread.getState().id;

export function useDraftCarry(): void {
  const aui = useAui();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);

  useEffect(() => {
    readOpenDraft = () => {
      const { mainThreadId: threadId, newThreadId } = aui.threads.getState();
      if (!threadId || threadId !== newThreadId) return undefined;
      const { text, attachments } = readLiveComposerState(aui.composer);
      return { threadId, text, attachments };
    };
    return () => {
      readOpenDraft = null;
    };
  }, [aui]);

  useEffect(() => {
    if (!mainThreadId || !isDraftSessionId(mainThreadId)) return;
    reopenUnsentDrafts(mainThreadId);
    if (!carried) return;
    const { prose, restore, move } = carried;
    carried = null;
    useCarriedThread.setState({ id: mainThreadId });
    if (move) move.destination = { threadId: mainThreadId, generation: draftGeneration(mainThreadId) };
    if (restore?.setup) openIn(mainThreadId, restore.setup);
    restoreDraft(mainThreadId, aui.composer, prose);
    if (restore) putBound(mainThreadId, restore.bound);
  }, [aui, mainThreadId]);
}
