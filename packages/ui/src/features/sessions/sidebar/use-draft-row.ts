import { useCallback } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { purgeChat } from '@/features/chat/outbox/outbox';
import { useFileReferences } from '@/features/chat/file-reference/file-reference-store';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import type { DraftRowModel } from '../new-thread/draft-row';
import { useDraftReturnTarget } from '../new-thread/use-draft-return-target';
import { useDraftConfigStore, endTemporary } from '../runtime/draft-config';
import { emptyDraftComposer } from '../new-thread/draft-has-content';
import { resetNewThreadDraft } from '../new-thread/reset-new-thread-draft';
import { markDraftDiscarded } from '../new-thread/discarded-drafts';
import { takeTurn, useIsSelectionElsewhere } from '../navigation-turn';
import { useDraftNavigationCleanup } from './use-draft-navigation-cleanup';

export interface DraftRowState {
  model: DraftRowModel | null;
  selected: boolean;
  onSelect: () => void;
  onDiscard: () => void;
}

export function useDraftRow(allItems: SessionItem[]): DraftRowState {
  const aui = useAui();
  const newThreadId = useAuiState((s) => s.threads.newThreadId);
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const draftId = useDraftConfigStore((s) => (mainThreadId && s.drafts.has(mainThreadId) ? mainThreadId : newThreadId));
  const draftCfg = useDraftConfigStore((s) => (draftId ? s.drafts.get(draftId) : undefined));

  const model: DraftRowModel | null =
    draftCfg != null && draftId != null ? { newThreadId: draftId, projectId: draftCfg.projectId } : null;
  const elsewhere = useIsSelectionElsewhere();
  const selected = model != null && mainThreadId === model.newThreadId && !elsewhere;

  useDraftNavigationCleanup(newThreadId, mainThreadId);

  const onSelect = useCallback(() => {
    if (model == null) return;
    takeTurn();
    if (mainThreadId !== model.newThreadId) useDraftReturnTarget.getState().setReturnTarget(mainThreadId);
    aui.threads.switchToThread(model.newThreadId);
  }, [model, mainThreadId, aui]);

  const onDiscard = useCallback(() => {
    if (draftId == null) return;
    resetNewThreadDraft(draftId);
    endTemporary(draftId);
    // A New, or leaving the draft, keeps what was typed, its file and what did not go out.
    emptyDraftComposer(aui.threads, draftId);
    useFileReferences.getState().clear(draftId);
    purgeChat(draftId);
    markDraftDiscarded(draftId);
    const { returnThreadId, clear } = useDraftReturnTarget.getState();
    const target = returnThreadId ?? allItems[0]?.id ?? null;
    if (target != null && mainThreadId === draftId) aui.threads.switchToThread(target);
    clear();
  }, [draftId, mainThreadId, allItems, aui]);

  return { model, selected, onSelect, onDiscard };
}
