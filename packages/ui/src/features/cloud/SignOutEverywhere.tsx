import { ConfirmDialog } from '@/features/shared/ConfirmDialog';
import { isWorkspace } from '@/lib/daemon/workspace';
import { hasTerminalsOf } from '@/store/worker-terminals';
import { signOutEverywhere } from './account';

const BODY =
  'Ends your Mainframe Cloud session on every computer and phone, including this one. Your projects, private sessions and personal workers stay.';
const TERMINALS = ' Terminals open in sessions on project workers are closed, and what runs in them stops.';

const signOut = () =>
  signOutEverywhere().catch(() => {
    throw new Error('Couldn’t reach Mainframe Cloud. You’re still signed in everywhere.');
  });

export function SignOutEverywhere({ anchor, close }: { anchor?: HTMLElement; close: () => void }) {
  return (
    <ConfirmDialog
      open
      destructive
      anchor={anchor}
      title="Sign out everywhere?"
      body={hasTerminalsOf(isWorkspace) ? BODY + TERMINALS : BODY}
      action={signOut}
      confirmLabel="Sign out everywhere"
      pendingLabel="Signing out…"
      testid="cloud-sign-out-everywhere"
      onConfirm={close}
      onCancel={close}
    />
  );
}
