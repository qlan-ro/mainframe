export interface LineCommentInput {
  startLine: number;
  endLine: number;
  lineContent: string;
  comment: string;
}

function fenceFor(content: string): string {
  const longestRun = (content.match(/`+/g) ?? []).reduce((m, r) => Math.max(m, r.length), 0);
  return '`'.repeat(Math.max(3, longestRun + 1));
}

export function formatLineComment(item: LineCommentInput): string {
  const lineRef =
    item.startLine === item.endLine ? `line ${item.startLine}` : `lines ${item.startLine}-${item.endLine}`;
  const trimmed = item.lineContent.trim();
  const fence = fenceFor(trimmed);
  const quote = trimmed ? `\n${fence}\n${trimmed}\n${fence}` : '';
  return `At ${lineRef}:${quote}\n${item.comment}`;
}

export interface FileReview {
  filePath: string;
  items: LineCommentInput[];
}

const NOTES_HEADING = '**Code annotations**';

export function formatReview(filePath: string, items: LineCommentInput[]): string {
  return `File: \`${filePath}\`\n\n${items.map(formatLineComment).join('\n\n---\n\n')}`;
}

/** One message for the notes on any number of files, below the user's own text if there is some. */
export function formatReviews(reviews: readonly FileReview[], text = ''): string {
  if (reviews.length === 0) return text;
  const parts = reviews.map(({ filePath, items }) =>
    formatReview(
      filePath,
      [...items].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine),
    ).trim(),
  );
  // The card parser reads the whole message as one file's review, so anything
  // else (the user's text, a second file) must not start with its header.
  if (text === '' && parts.length === 1) return parts[0]!;
  return [text, NOTES_HEADING, ...parts].filter(Boolean).join('\n\n');
}
