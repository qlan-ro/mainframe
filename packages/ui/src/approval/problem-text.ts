/** Why a request cannot be approved, or not yet, by the `code` the app or the worker gave. */

export interface Problem {
  title: string;
  text: string;
}

const NOTHING = 'Nothing was changed.';

const FINAL: Record<string, Problem> = {
  request_expired: { title: 'This request expired', text: `${NOTHING} Ask again if you still need it.` },
  request_used: { title: 'This request was already answered', text: 'Settings, Credentials shows the result.' },
  request_not_found: {
    title: 'This request is gone',
    text: `The worker restarted or forgot it. ${NOTHING} Ask again if you still need it.`,
  },
  request_stale: {
    title: 'Something changed since this was asked',
    text: `The credential or who may use it is different now. ${NOTHING} Ask again.`,
  },
  request_changed: {
    title: 'The worker changed this request',
    text: 'It no longer matches what this window showed, so nothing was signed.',
  },
  other_key: {
    title: 'Another key controls this worker',
    text: 'Nothing was signed. Settings, Credentials explains how to reset it.',
  },
  other_worker: { title: 'The answer came from another worker', text: 'Nothing was signed.' },
  name_taken: { title: 'That name is taken', text: `${NOTHING} Ask again with another name.` },
  not_open: { title: 'Nothing to approve', text: 'You can close this window.' },
};

export function finalProblem(code: string): Problem {
  return (
    FINAL[code] ?? {
      title: 'This could not be approved',
      text: `The worker answered “${code}”. Settings, Credentials shows what is saved.`,
    }
  );
}

/** A problem the person can fix while the request stays open. */
export function openProblem(code: string, worker: string): string {
  switch (code) {
    case 'keychain_locked':
      return `The keychain on ${worker} is locked. Unlock it, then approve again.`;
    case 'keychain_unavailable':
      return `The keychain on ${worker} can’t be used. Turn it on, then approve again.`;
    case 'app_keychain_unavailable':
      return 'Your keychain didn’t give Mainframe its signing key. Unlock it, then approve again.';
    case 'invalid_value':
      return 'The worker doesn’t accept this value. Check that you pasted all of it.';
    case 'value_missing':
      return 'Enter the value first.';
    case 'too_soon':
      return 'Read the request first, then approve.';
    case 'unreachable':
      return `The worker on ${worker} didn’t answer. Check that it’s running, then try again.`;
    default:
      return 'That didn’t work. Try again.';
  }
}
