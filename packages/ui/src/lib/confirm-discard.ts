import { requestConfirm } from './confirm-bridge';

/** `Discard changes?`, for a form that closes with something unsaved. Resolves true to drop it. */
export const requestDiscard = ({ body, testid }: { body: string; testid: string }): Promise<boolean> =>
  requestConfirm({
    title: 'Discard changes?',
    body,
    confirmLabel: 'Discard',
    cancelLabel: 'Keep editing',
    destructive: true,
    testid,
  });
