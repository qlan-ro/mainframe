const SHOWN = 3;

function listed(files: string[]): string {
  const names = files.slice(0, SHOWN);
  const more = files.length - names.length;
  if (more) names.push(`${more} more`);
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Any other refusal is about the branch to start from. */
export const isAboutName = (message: string) => /branch named|valid branch name|cannot lock ref/.test(message);

/** Git lists the files that block a switch on indented lines under its error. */
export function newBranchRefusal(message: string, startPoint: string): string {
  const lines = message.split('\n');
  const files = lines.filter((line) => line.startsWith('\t')).map((line) => line.trim());
  if (!files.length) {
    const line = lines.find((text) => text.startsWith('fatal:') || text.startsWith('error:'));
    return line?.replace(/^(fatal|error): /, '') ?? message;
  }
  const [one, them] = files.length === 1 ? [true, 'it'] : [false, 'them'];
  return message.includes('untracked')
    ? `Not created. ${listed(files)} ${one ? "isn't" : "aren't"} in Git yet, and ${startPoint} would overwrite ${them}. Commit or move ${them} first.`
    : `Not created. ${listed(files)} ${one ? 'has' : 'have'} changes that aren't committed, and ${startPoint} would overwrite them. Commit them first.`;
}
