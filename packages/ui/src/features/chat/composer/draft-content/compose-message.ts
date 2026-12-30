/**
 * Puts what a draft carries into the message: each quote with its note, the text,
 * then the notes on files, which are Markdown that names the file.
 *
 * Captures keep the preview's own encoding (`format-captures.ts`), so a sent
 * one shows as the tile it always has. Code annotations keep the review
 * comment's (`format-line-comment.ts`): alone, and for one file, the message
 * is the review card; beside anything else they follow the text as Markdown.
 */
import type { CompleteAttachment } from '@assistant-ui/react';
import { fromSession } from '@qlan-ro/mainframe-client-core/api/session-link';
import { formatReviews, type LineCommentInput } from '@/lib/editor/format-line-comment';
import { formatCaptures } from '@/features/run/format-captures';
import { SANDBOX_CAPTURE_SENTINEL } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { sourceAt } from '../../thread/quote-source';
import { prependSessionReferences } from '../../session-references/reference-line';
import { expandSessionMentions } from '../../session-references/session-mention';
import type { DraftCapture, DraftCodeNote, DraftItem, DraftNote, DraftQuote } from './draft-content-store';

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

const isQuote = (item: DraftItem): item is DraftQuote => item.kind === 'quote';
const isNote = (item: DraftItem): item is DraftNote => item.kind === 'note' && item.note.trim() !== '';
const joined = (...parts: (string | undefined)[]) => parts.filter((part) => part?.trim()).join('\n\n');

const origin = ({ from, app }: DraftQuote) =>
  from
    ? `\n\n${sourceAt(fromSession(from.title, from.place), from.at === undefined ? undefined : new Date(from.at))}`
    : app
      ? `\n\nFrom ${app}`
      : '';

const quoted = (item: DraftQuote) =>
  joined(
    (item.quote + origin(item))
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n'),
    item.note,
  );

/** A command stays on line 1, the only place the agent looks for one. */
function withQuotes(text: string, items: readonly DraftItem[]): string {
  const quotes = items.filter(isQuote).map(quoted);
  return (text.startsWith('/') ? joined(text, ...quotes) : joined(...quotes, text)).trim();
}

export interface OutgoingFile {
  id: string;
  name: string;
  image: boolean;
}

/** Everything that goes out beside the text. */
export interface Beside {
  files?: readonly OutgoingFile[];
  /** Ids, as `taskId` and `referenceId` make them. */
  targets?: readonly string[];
  prompt?: string;
}

export const taskId = (task: { title: string }) => `task:${task.title}`;
export const referenceId = ({ workerId, reference }: { workerId: string; reference: { name: string } }) =>
  `reference:${workerId}:${reference.name}`;

/** Agents get pictures without their names, so a picture is told apart by its place among them all. */
function whichFile(note: DraftNote, files: readonly OutgoingFile[], captures: number): string {
  const file = files.find(({ id }) => id === note.id);
  if (!file) return ' (not attached)';
  const alike = files.filter((other) => (file.image ? other.image : other.name === file.name));
  const before = file.image ? captures : 0;
  if (alike.length + before < 2) return '';
  return ` (${file.image ? 'picture' : 'file'} ${before + alike.indexOf(file) + 1} of ${before + alike.length}${file.image ? '' : ' with this name'})`;
}

function fileNotes(items: readonly DraftItem[], { files = [], targets = [] }: Beside): string {
  const captures = items.filter(isCapture).length;
  const rows = items.filter(isNote).map((item) => {
    const which =
      item.on === 'file' ? whichFile(item, files, captures) : targets.includes(item.id) ? '' : ' (not attached)';
    const label = `${item.on === 'task' ? 'Task ' : ''}\`${item.name.replace(/[`\n]/g, ' ')}\`${which}`;
    return `- ${label}: ${item.note.trim().replace(/\n/g, '\n  ')}`;
  });
  return rows.length ? ['**Notes**', '', ...rows].join('\n') : '';
}

/** What the person wrote, with what each part is about. */
export const writtenText = (text: string, items: readonly DraftItem[], beside: Beside = {}): string =>
  joined(withQuotes(text, items), fileNotes(items, beside));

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

/** All of a draft as it goes out. */
export function composeDraft(
  text: string,
  references: Readonly<Record<string, string>>,
  items: readonly DraftItem[],
  beside: Beside = {},
): ComposedMessage {
  const wireText = expandSessionMentions(withQuotes(text, items), Object.keys(references));
  // Captures and code annotations go in last: their block must open the
  // message, and a label inside quoted code is not a session mention.
  return composeMessage(
    joined(
      prependSessionReferences(wireText, new Map(Object.entries(references))),
      fileNotes(items, beside),
      beside.prompt,
    ),
    items,
  );
}
