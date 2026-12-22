/** Writes one line to stdout. */
export function print(line = '') {
  process.stdout.write(`${line}\n`);
}
