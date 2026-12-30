import { requestGitConfirm } from './git-confirm';

/** Asks before the files under the named working sessions change. */
export function confirmSwitch(branch: string, [first, ...rest]: string[]) {
  const [who, whose, they] = rest.length
    ? [`“${first}” and ${rest.length} more are`, 'Their', 'they work']
    : [`“${first}” is`, 'Its', 'it works'];
  return requestGitConfirm({
    title: `Switch to ${branch}?`,
    body: `${who} working in this folder. ${whose} files will change while ${they}.`,
    confirmLabel: 'Switch',
  });
}
