import { blockingFiles, listedFiles } from '@/lib/git-refusal';

/** Any other refusal is about the branch to start from. */
export const isAboutName = (message: string) => /branch named|valid branch name|cannot lock ref/.test(message);

export function newBranchRefusal(message: string, startPoint: string): string {
  const { files, untracked } = blockingFiles(message);
  if (!files.length) {
    const line = message.split('\n').find((text) => text.startsWith('fatal:') || text.startsWith('error:'));
    return line?.replace(/^(fatal|error): /, '') ?? message;
  }
  const [one, them] = files.length === 1 ? [true, 'it'] : [false, 'them'];
  return untracked
    ? `Not created. ${listedFiles(files)} ${one ? "isn't" : "aren't"} in Git yet, and ${startPoint} would overwrite ${them}. Commit or move ${them} first.`
    : `Not created. ${listedFiles(files)} ${one ? 'has' : 'have'} changes that aren't committed, and ${startPoint} would overwrite them. Commit them first.`;
}
