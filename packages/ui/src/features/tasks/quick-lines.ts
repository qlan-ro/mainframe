/** The lines of a pasted list, without its bullets or numbers and without the empty ones. */
export const plainLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, ''))
    .filter(Boolean);

/** What was typed or pasted as a title: a list keeps one plain line for each task. */
export const plainText = (text: string) => (text.includes('\n') ? plainLines(text).join('\n') : text);
