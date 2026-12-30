/** Puts a submitted draft back into a composer: as it was when the composer is empty, before what is there otherwise. */
import type { Attachment, CreateAttachment } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import { nextFreeLabel } from '../session-references/reference-label';
import { findSessionMentions } from '../session-references/session-mention';
import { fileOf } from '../composer/attachment-adapter';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { readLiveComposerState, type LiveReadableComposer } from '../composer/read-live-composer-state';
import { joinText } from '../composer/draft-content/draft-rest';
import { useSessionReferences } from '../composer/sessions/session-reference-store';
import type { SubmittedDraft } from './record';

export type DraftComposer = LiveReadableComposer<{ text: string; attachments: readonly Attachment[] }> & {
  setText: (text: string) => void;
  addAttachment: (attachment: CreateAttachment | File) => Promise<void>;
};

type Rename = (text: string) => string;

/** A mention keeps the session it names: where the composer now uses its label for another, it takes a new one. */
function mergeReferences(threadId: string, restored: SubmittedDraft['references']): Rename {
  const current = useSessionReferences.getState().byThread[threadId] ?? {};
  const renamed = new Map<string, string>();
  const merged = { ...current };
  for (const [label, path] of Object.entries(restored)) {
    const taken = merged[label] !== undefined && merged[label] !== path;
    const free = taken ? nextFreeLabel(label, new Set([...Object.keys(merged), ...Object.keys(restored)])) : label;
    if (free !== label) renamed.set(label, free);
    merged[free] = path;
  }
  useSessionReferences.setState((s) => ({ byThread: { ...s.byThread, [threadId]: merged } }));
  return (text) => {
    let out = '';
    let last = 0;
    for (const { start, end, label } of findSessionMentions(text, Object.keys(restored))) {
      out += `${text.slice(last, start)}@${renamed.get(label) ?? label}`;
      last = end;
    }
    return out + text.slice(last);
  };
}

const withContent = (attachment: Attachment) => ({ ...attachment, content: attachment.content ?? [] });

export function addAttachments(composer: DraftComposer, attachments: readonly (Attachment | File)[]): void {
  for (const attachment of attachments) {
    const file = attachment instanceof File ? attachment : fileOf(attachment);
    composer.addAttachment(file ?? withContent(attachment as Attachment)).catch((error: unknown) => {
      console.warn('[composer] could not restore an attachment', error);
      mfToast.error(`Couldn’t restore ${attachment.name}`);
    });
  }
}

export type RestorableDraft = Omit<SubmittedDraft, 'attachments'> & {
  readonly attachments: readonly (Attachment | File)[];
};

/** Its files as new ones, read already, so that adding them neither waits nor fails. */
export const readFiles = (attachments: RestorableDraft['attachments']) =>
  Promise.all(
    attachments.map(async (attachment) => {
      const file = attachment instanceof File ? attachment : fileOf(attachment);
      await file?.arrayBuffer();
      return file ?? attachment;
    }),
  );

/** `below`: after what the composer holds, for a message written later than its draft would be. */
export function restoreDraft(
  threadId: string,
  composer: DraftComposer,
  draft: RestorableDraft,
  place: 'above' | 'below' = 'above',
): void {
  const rename = mergeReferences(threadId, draft.references);
  const text = rename(draft.text);
  const typed = readLiveComposerState(composer).text;
  composer.setText(place === 'above' ? joinText(text, typed) : joinText(typed, text));

  const items = draft.items.map((item) => (item.kind === 'quote' ? { ...item, note: rename(item.note) } : item));
  useDraftContent.getState().restore(threadId, items, place);
  addAttachments(composer, draft.attachments);
}
