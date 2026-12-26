/** Puts a submitted draft back into a composer: as it was when the composer is empty, before what is there otherwise. */
import type { Attachment, CreateAttachment } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import { nextFreeLabel } from '../session-references/reference-label';
import { findSessionMentions } from '../session-references/session-mention';
import { fileOf } from '../composer/attachment-adapter';
import { useDraftContent } from '../composer/draft-content/draft-content-store';
import { readLiveComposerState, type LiveReadableComposer } from '../composer/read-live-composer-state';
import { mintSegmentId, type Composition, type Segment } from '../composer/segments/segment-model';
import { useComposerSegments } from '../composer/segments/segment-store';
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

/** The restored composition as one that can stand before another: its live part committed. */
export function asCommitted({ committed: before, liveQuote }: Composition, text: string): Segment[] {
  if (!liveQuote && text.trim() === '') return before;
  return [
    ...before,
    { id: liveQuote?.id ?? mintSegmentId(), quote: liveQuote?.text ?? null, source: liveQuote?.source, text },
  ];
}

const inOrder = (...texts: string[]): string => texts.filter((part) => part !== '').join('\n\n');

function joinDrafts(
  restored: { composition: Composition; text: string },
  here: { composition: Composition | undefined; text: string; quoted: boolean },
  place: 'above' | 'below',
): { composition: Composition; text?: string } {
  const nothing: Composition = { committed: [], liveQuote: null };
  const { committed, liveQuote } = restored.composition;
  if (place === 'above') {
    if (!here.quoted) return { composition: restored.composition, text: inOrder(restored.text, here.text) };
    const before = asCommitted(restored.composition, restored.text);
    const after = here.composition!;
    return { composition: { committed: [...before, ...after.committed], liveQuote: after.liveQuote } };
  }
  if (committed.length === 0 && liveQuote == null) {
    return { composition: here.composition ?? nothing, text: inOrder(here.text, restored.text) };
  }
  const before = asCommitted(here.composition ?? nothing, here.text);
  return { composition: { committed: [...before, ...committed], liveQuote }, text: restored.text };
}

const withContent = (attachment: Attachment) => ({ ...attachment, content: attachment.content ?? [] });

export function addAttachments(composer: DraftComposer, attachments: readonly (Attachment | File)[]): void {
  for (const attachment of attachments) {
    const file = attachment instanceof File ? attachment : fileOf(attachment);
    composer.addAttachment(file ?? withContent(attachment as Attachment)).catch((error: unknown) => {
      console.warn('[composer] could not restore an attachment', error);
      mfToast.error(`Could not restore ${attachment.name}`);
    });
  }
}

export type RestorableDraft = Omit<SubmittedDraft, 'attachments'> & {
  readonly attachments: readonly (Attachment | File)[];
};

/** Its files as new ones, read already, so that adding them neither waits nor fails. */
const readFiles = (attachments: RestorableDraft['attachments']) =>
  Promise.all(
    attachments.map(async (attachment) => {
      const file = attachment instanceof File ? attachment : fileOf(attachment);
      await file?.arrayBuffer();
      return file ?? attachment;
    }),
  );

/**
 * Adds a draft in one go, if the message box is still the one it was meant for once its files are read. False: nothing
 * of it is in the box.
 */
export async function restoreWhole(
  threadId: string,
  composer: DraftComposer,
  draft: RestorableDraft,
  { place, current }: { place: 'above' | 'below'; current: () => boolean },
): Promise<boolean> {
  const attachments = await readFiles(draft.attachments);
  if (!current()) return false;
  restoreDraft(threadId, composer, { ...draft, attachments }, place);
  return true;
}

/** `below`: after what the composer holds, for a message written later than its draft would be. */
export function restoreDraft(
  threadId: string,
  composer: DraftComposer,
  draft: RestorableDraft,
  place: 'above' | 'below' = 'above',
): void {
  const rename = mergeReferences(threadId, draft.references);
  const { committed: before = [], liveQuote = null } = draft.composition ?? {};
  const restored: Composition = { committed: before.map((s) => ({ ...s, text: rename(s.text) })), liveQuote };
  const text = rename(draft.text);

  const typed = readLiveComposerState(composer).text;
  const here = useComposerSegments.getState().byThread[threadId];
  const quoted = here != null && (here.committed.length > 0 || here.liveQuote != null);
  const joined = joinDrafts({ composition: restored, text }, { composition: here, text: typed, quoted }, place);
  useComposerSegments.setState((s) => ({ byThread: { ...s.byThread, [threadId]: joined.composition } }));
  if (joined.text !== undefined) composer.setText(joined.text);

  useDraftContent.getState().restore(threadId, draft.items);
  addAttachments(composer, draft.attachments);
}
