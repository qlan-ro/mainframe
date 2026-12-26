import { useCallback, useState } from 'react';
import { Cloud, MonitorX } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { cloudConfigured, signOutOfCloud, useCloudAccount } from '@/features/cloud/account';
import { CloudSignIn } from '@/features/cloud/CloudAccess';
import { useKnownCloud } from '@/features/cloud/known';
import { SignOutEverywhere } from '@/features/cloud/SignOutEverywhere';
import { requestConfirm } from '@/lib/confirm-bridge';
import { isWorkspace } from '@/lib/daemon/workspace';
import { hasTerminalsOf } from '@/store/worker-terminals';
import { AccountRow, RowMenu } from './AccountRow';

const WHY = 'Sign in to share projects and use project workers. Your own workers don’t need an account.';
const ENDED = 'Your sign-in ended. Sign in again to see the latest shared work.';

async function signOut() {
  const agreed =
    !hasTerminalsOf(isWorkspace) ||
    (await requestConfirm({
      title: 'Sign out?',
      body: 'Terminals open in sessions on project workers are closed, and what runs in them stops.',
      confirmLabel: 'Sign out',
      destructive: true,
      testid: 'cloud-sign-out-confirm',
    }));
  if (agreed) await signOutOfCloud();
}

export function CloudAccount() {
  const account = useCloudAccount((s) => s.account);
  const restoring = useCloudAccount((s) => s.restoring);
  // Stays after a session ends, with the shared projects kept readable on this device.
  const saved = useKnownCloud((s) => s.known?.profile);
  const profile = account?.profile ?? saved;
  const ended = !!saved && !account && !restoring;
  const [open, setOpen] = useState<'sign-in' | 'everywhere'>();
  const close = useCallback(() => setOpen(undefined), []);
  const configured = cloudConfigured();
  if (!configured && !profile) return null;
  return (
    <section aria-label="Mainframe Cloud" className="pb-5">
      <AccountRow
        icon={<Cloud />}
        title="Mainframe Cloud"
        description={ended ? `${saved.name} · ${ENDED}` : (profile?.name ?? WHY)}
      >
        {account && (
          <Badge variant="secondary" className="text-success">
            Signed in
          </Badge>
        )}
        {configured && !account && !restoring && (
          <Button size="sm" data-testid="cloud-sign-in" onClick={() => setOpen('sign-in')}>
            {saved ? 'Sign in again…' : 'Sign in…'}
          </Button>
        )}
        {profile && !restoring && (
          <Button variant="outline" size="sm" data-testid="cloud-sign-out" onClick={() => void signOut()}>
            Sign out
          </Button>
        )}
        {account && (
          <RowMenu testId="cloud-menu" about="Mainframe Cloud">
            <DropdownMenuItem data-testid="cloud-sign-out-everywhere" onSelect={() => setOpen('everywhere')}>
              <MonitorX />
              Sign out everywhere…
            </DropdownMenuItem>
          </RowMenu>
        )}
      </AccountRow>
      {open === 'sign-in' && <CloudSignIn close={close} />}
      {open === 'everywhere' && <SignOutEverywhere close={close} />}
    </section>
  );
}
