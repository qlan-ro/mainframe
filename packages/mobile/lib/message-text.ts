import type { DisplayContent, ToolCallResult } from '@qlan-ro/mainframe-types';

/**
 * Flattens a message into the prose a reader expects on the clipboard. Tool cards
 * carry their own copy action, so their bodies stay out of the message copy.
 */
export function contentToPlainText(content: DisplayContent[]): string {
  return content
    .map((block) => {
      if (block.type === 'text') return block.text;
      if (block.type === 'error') return block.message;
      return '';
    })
    .filter((s) => s.trim().length > 0)
    .join('\n\n');
}

/**
 * Renders a pending quote and the user's reply as one message, matching the format
 * the desktop composer sends: a markdown blockquote, a blank line, then the reply.
 */
export function formatQuotedMessage(quote: string | null, body: string): string {
  const quoted = quote?.trim() ?? '';
  if (!quoted) return body.trim();
  const block = quoted
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return `${block}\n\n${body.trim()}`.trimEnd();
}

/** Reads a tool result's text whether the adapter sent a bare string or a result object. */
export function toolResultText(result: unknown): string {
  if (typeof result === 'string') return result;
  const content = (result as ToolCallResult | undefined)?.content;
  return typeof content === 'string' ? content : '';
}
