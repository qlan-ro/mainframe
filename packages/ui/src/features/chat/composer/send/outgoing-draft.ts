/** A message box read as the message it becomes, and emptied once that message is safe in the outbox. */
import { letGoOfKey } from '@/features/credentials/pasted-key/held-keys';
import type { AppendMessage, useAui } from '@assistant-ui/react';
import { readDraft } from '../../runtime/take-drafts';
import { clearPlaced } from '../../outbox/outbox';
import { useFileReferences, withFileReference } from '../../file-reference/file-reference-store';
import { refuseReference } from '../../file-reference/submit-guard';
import { isAttachmentUnready, toCompleteAttachment } from '../attachment-adapter';
import { composeDraft, referenceId, taskId } from '../draft-content/compose-message';
import { useDraftContent, type DraftItem } from '../draft-content/draft-content-store';
import { itemsOf } from '../draft-content/draft-rest';
import { readLiveComposerState } from '../read-live-composer-state';
import { useSessionReferences } from '../sessions/session-reference-store';

export type Composer = ReturnType<typeof useAui>['composer'];

/** Undefined when there is nothing to send, or not yet. `before` goes above what the box holds. */
export function readOutgoing(threadId: string, composer: Composer, before: readonly DraftItem[] = []) {
  const state = readLiveComposerState(composer);
  if (state.attachments.some(isAttachmentUnready)) return;
  const draft = readDraft(threadId, []);
  const task = draft.setup?.task;
  const own = itemsOf(draft.rest);
  if (!task && !state.text.trim() && state.attachments.length === 0 && own.length === 0) return;
  const chosen = draft.rest?.file;
  if (refuseReference(threadId, chosen)) return;
  const items = [...before, ...own];
  const references = draft.rest?.bound.references ?? {};
  const content = composeDraft(state.text, references, items, {
    files: state.attachments.map(({ id, name, type }) => ({ id, name, image: type === 'image' })),
    targets: [...(task ? [taskId(task)] : []), ...(chosen ? [referenceId(chosen)] : [])],
    prompt: task?.prompt,
  });
  return {
    draft,
    task,
    chosen,
    body: content.body,
    attachments: [...content.attachments, ...state.attachments.map(toCompleteAttachment)],
    runConfig: chosen ? withFileReference(state.runConfig, chosen.reference) : state.runConfig,
    submitted: { text: state.text, items, attachments: [...state.attachments], references },
  };
}

export type Outgoing = NonNullable<ReturnType<typeof readOutgoing>>;

export const userMessage = ({ body, attachments, runConfig }: Outgoing, metadata: AppendMessage['metadata']) => ({
  role: 'user' as const,
  content: [{ type: 'text' as const, text: body }],
  attachments,
  runConfig,
  metadata,
});

export function emptyComposer(
  threadId: string,
  composer: { reset: () => void },
  { chosen }: Pick<Outgoing, 'chosen'>,
  chat = threadId,
): void {
  clearPlaced(chat);
  composer.reset();
  useDraftContent.getState().clear(threadId);
  useSessionReferences.getState().clear(threadId);
  useFileReferences.getState().clear(threadId, chosen);
  letGoOfKey(threadId);
}
