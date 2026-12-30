/** Takes a part out of the message, and puts it back where it was. */
export interface TextField {
  getState: () => { text: string };
  setText: (text: string) => void;
}

export interface TextRange {
  start: number;
  end: number;
}

/**
 * The text without the words at `range`, and without the space that stood on both sides of them. Undefined when other
 * words are there by now, so nothing the person wrote meanwhile goes.
 */
function without(text: string, { start, end }: TextRange, words: string): string | undefined {
  if (text.slice(start, end) !== words) return undefined;
  const [before, after] = [text.slice(0, start), text.slice(end)];
  if (!after.trim()) return before.trimEnd();
  return before === '' || /\s$/.test(before) ? before + after.replace(/^ +/, '') : before + after;
}

/** Answers with the way back, which keeps what was written since. */
export function takeWords(field: TextField, range: TextRange, words: string): (() => void) | undefined {
  const { text } = field.getState();
  const rest = without(text, range, words);
  if (rest === undefined) return undefined;
  field.setText(rest);
  return () => {
    const now = field.getState().text;
    field.setText(now === rest ? text : [now.trimEnd(), words.trim()].filter(Boolean).join(' '));
  };
}
