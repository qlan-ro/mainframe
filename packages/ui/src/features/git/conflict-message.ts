import type { ConflictFile } from '@qlan-ro/mainframe-types';

/** What a person is offered to send so that an agent resolves the conflicts. */
export function conflictMessage(files: readonly ConflictFile[], operation?: 'merge' | 'rebase'): string {
  const kind = operation ? `${operation} conflicts` : 'conflicts';
  const finish = operation === 'rebase' ? 'continue the rebase' : operation ? 'complete the merge' : 'stage the files';
  return [
    `Resolve the ${kind} in ${files.length === 1 ? 'this file' : 'these files'}:`,
    files.map(({ path }) => `- \`${path}\``).join('\n'),
    `Keep what both sides intended, then ${finish}. Tell me about any choice you were not sure of.`,
  ].join('\n\n');
}
