const escape = String.fromCharCode(27);
const bell = String.fromCharCode(7);
const controls = new RegExp(
  String.raw`${escape}(?:\[[0-?]*[ -/]*[@-~]|\][^${bell}${escape}]*(?:${bell}|${escape}\\)|[@-_])`,
  'g',
);

/** A code whose end has not arrived yet. */
const cutOff = new RegExp(String.raw`${escape}(?:\[[0-?]*[ -/]*|\][^${bell}${escape}]*${escape}?)?$`);

/** The phone and the collapsed preview show plain text, including the last update of a progress line. */
export function terminalText(text: string): string {
  return text
    .replace(cutOff, '')
    .replace(controls, '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.slice(line.lastIndexOf('\r') + 1))
    .join('\n');
}
