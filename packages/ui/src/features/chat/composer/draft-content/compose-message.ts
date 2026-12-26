/**
 * Puts a draft's captures and code annotations into the message (C14).
 *
 * Captures keep the preview's own encoding (`format-captures.ts`), so a sent
 * one shows as the tile it always has. Code annotations keep the review
 * comment's (`format-line-comment.ts`): alone, and for one file, the message
 * is the review card; beside anything else they follow the text as Markdown.
 */
import type { CompleteAttachment } from '@assistant-ui/react';
import { formatReviews, type LineCommentInput } from '@/lib/editor/format-line-comment';
import { formatCaptures } from '@/features/run/format-captures';
import { SANDBOX_CAPTURE_SENTINEL } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { prependSessionReferences } from '../../session-references/reference-line';
import { expandSessionMentions } from '../../session-references/session-mention';
import type { DraftCapture, DraftCodeNote, DraftItem } from './draft-content-store';

const notices = {
  here: '',
  changed: '\n\n(This code has changed since the comment was written. The quote is the old code.)',
  gone: '\n\n(This code is no longer in the file.)',
};
function withCodeNotes(body: string, notes: readonly DraftCodeNote[]): string {
  const byFile = new Map<string, LineCommentInput[]>();
  for (const { filePath, startLine, endLine, lineContent, note, locationState } of notes) {
    byFile.set(filePath, [
      ...(byFile.get(filePath) ?? []),
      { startLine, endLine, lineContent, comment: note + notices[locationState ?? 'here'] },
    ]);
  }
  return formatReviews(
    [...byFile].map(([filePath, items]) => ({ filePath, items })),
    body,
  );
}

function withCaptures(body: string, markdown: string): string {
  if (markdown === '') return body;
  if (body === '') return markdown;
  // A leading `/` is the CLI's only slash-command signal, so the command keeps
  // line 1. The block's marker only counts at the start of a message: below a
  // command the block is left as the readable list it is.
  if (body.startsWith('/')) return `${body}\n\n${markdown.slice(SANDBOX_CAPTURE_SENTINEL.length).trimStart()}`;
  return `${markdown}\n\n${body}`;
}

export const isCapture = (item: DraftItem): item is DraftCapture => item.kind === 'capture';
const isCodeNote = (item: DraftItem): item is DraftCodeNote => item.kind === 'code';

export interface ComposedMessage {
  body: string;
  /** The captures' images, in the order their rows name them. */
  attachments: CompleteAttachment[];
  captures: DraftCapture[];
}

export function composeMessage(text: string, items: readonly DraftItem[]): ComposedMessage {
  const captures = items.filter(isCapture);
  const { markdown, attachments } = formatCaptures(
    captures.map(({ note, ...rest }) => ({ ...rest, annotation: note })),
  );
  return {
    body: withCaptures(withCodeNotes(text, items.filter(isCodeNote)), markdown),
    attachments: attachments.map((file, index) => ({
      id: captures[index]!.id,
      type: 'image',
      name: file.name,
      contentType: file.mediaType,
      content: [{ type: 'image', image: captures[index]!.imageDataUrl }],
      status: { type: 'complete' },
    })),
    captures,
  };
}

/** All of a draft as it goes out: `prose` is its text with its quotes. */
export function composeDraft(
  prose: string,
  references: ReadonlyMap<string, string>,
  items: readonly DraftItem[],
  prompt?: string,
): ComposedMessage {
  const wireText = expandSessionMentions(prose, [...references.keys()]);
  // Captures and code annotations go in last: their block must open the
  // message, and a label inside quoted code is not a session mention.
  return composeMessage([prependSessionReferences(wireText, references), prompt].filter(Boolean).join('\n\n'), items);
}
