/** Git lists the files that stop a switch, merge or pull on indented lines under its error. */
export function blockingFiles(message: string): { files: string[]; untracked: boolean } {
  const files = message
    .split('\n')
    .filter((line) => line.startsWith('\t'))
    .map((line) => line.trim());
  return { files, untracked: message.includes('untracked') };
}

const SHOWN = 3;

export function listedFiles(files: string[]): string {
  const names = files.slice(0, SHOWN);
  const more = files.length - names.length;
  if (more) names.push(`${more} more`);
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const fileName = (path: string) => path.split('/').pop()!;

/** Names what is in the way of a Git command that stopped before it touched anything. */
export function overwriteRefusal(message: string): string | undefined {
  if (!/would be overwritten/i.test(message)) return undefined;
  const { files, untracked } = blockingFiles(message);
  if (!files.length) return 'It would overwrite changes that aren’t committed. Commit them first.';
  const names = listedFiles(files.map(fileName));
  const one = files.length === 1;
  return untracked
    ? `It would overwrite ${names}, which ${one ? 'isn’t' : 'aren’t'} in Git yet. Commit or move ${one ? 'it' : 'them'} first.`
    : `It would overwrite your changes in ${names}. Commit them first.`;
}

/** Git doesn't name the files that stop a rebase, so they come from its status. */
export function uncommittedRefusal(message: string, uncommitted: string[]): string | undefined {
  if (!uncommitted.length || !/unstaged changes|uncommitted changes/i.test(message)) return undefined;
  const one = uncommitted.length === 1;
  return `${listedFiles(uncommitted.map(fileName))} ${one ? 'has' : 'have'} changes that aren’t committed. Commit them first.`;
}
