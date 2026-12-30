/** Fits a person's private context into one prompt. Each part is sure of what it may hold when saved. */
import { TURN_CONTEXT_LIMITS, TURN_CONTEXT_MAX_BYTES, type TurnContext } from '@qlan-ro/mainframe-types';

const encoder = new TextEncoder();
export const utf8Bytes = (text = ''): number => encoder.encode(text).length;

export type ContextPart = keyof typeof TURN_CONTEXT_LIMITS;
/** The most important first, as the prompt itself ranks them. */
const PARTS: readonly ContextPart[] = ['projectInstructions', 'projectKnowledge', 'projectMemory', 'globalMemory'];

const partBytes = (part: TurnContext[ContextPart]) =>
  Array.isArray(part) ? part.reduce((sum, text) => sum + utf8Bytes(text), 0) : utf8Bytes(part);

export const turnContextBytes = (context: TurnContext): number =>
  PARTS.reduce((sum, part) => sum + partBytes(context[part]), 0);

/** The start of the text up to `room` bytes, ending between words where there are any. */
function startOf(text: string, room: number): string {
  if (utf8Bytes(text) <= room) return text;
  // A character cut in half decodes to U+FFFD, which the stream option holds back.
  const cut = new TextDecoder().decode(encoder.encode(text).subarray(0, room), { stream: true });
  const end = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('\n'));
  return (end > cut.length / 2 ? cut.slice(0, end) : cut).trimEnd();
}

/** The newest entries that fit, in their order. */
function newestOf(entries: readonly string[], room: number): string[] {
  let left = room;
  return entries
    .slice()
    .reverse()
    .filter((text) => {
      const fits = utf8Bytes(text) <= left;
      if (fits) left -= utf8Bytes(text);
      return fits;
    })
    .reverse();
}

/** What each part may use: its own limit first, then what others left over, the most important first. */
function allowances(context: TurnContext): Record<ContextPart, number> {
  const allowed = { ...TURN_CONTEXT_LIMITS } as Record<ContextPart, number>;
  for (const part of PARTS) allowed[part] = Math.min(allowed[part], partBytes(context[part]));
  let spare = TURN_CONTEXT_MAX_BYTES - PARTS.reduce((sum, part) => sum + allowed[part], 0);
  for (const part of PARTS) {
    const more = Math.min(spare, partBytes(context[part]) - allowed[part]);
    allowed[part] += more;
    spare -= more;
  }
  return allowed;
}

/** The context within the prompt's limit, and the parts that had to be shortened for it. */
export function fitTurnContext(context: TurnContext): { context: TurnContext; shortened: ContextPart[] } {
  if (turnContextBytes(context) <= TURN_CONTEXT_MAX_BYTES) return { context, shortened: [] };
  const allowed = allowances(context);
  const shortened = PARTS.filter((part) => partBytes(context[part]) > allowed[part]);
  const fitted = { ...context };
  for (const part of shortened) {
    if (part === 'projectKnowledge') fitted[part] = newestOf(context[part] ?? [], allowed[part]);
    else fitted[part] = startOf(context[part] ?? '', allowed[part]);
  }
  return { context: fitted, shortened };
}
