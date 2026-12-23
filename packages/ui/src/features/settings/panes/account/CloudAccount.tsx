import { useCallback, useState } from 'react';
import { Cloud } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { signOutOfCloud, useCloudAccount } from '@/features/cloud/account';
import { CloudSignIn } from '@/features/cloud/CloudAccess';
import { AccountRow } from './AccountRow';

const WHY = 'Sign in to share projects and use project workers. Your own workers don’t need an account.';

export function CloudAccount() {
  const profile = useCloudAccount((s) => s.account?.profile);
  const [signingIn, setSigningIn] = useState(false);
  const close = useCallback(() => setSigningIn(false), []);
  return (
    <section aria-label="Mainframe Cloud" className="pb-5">
      <AccountRow icon={<Cloud />} title="Mainframe Cloud" description={profile?.email ?? WHY}>
        {profile ? (
          <>
            <Badge variant="secondary" className="text-success">
              Signed in
            </Badge>
            <Button variant="outline" size="sm" data-testid="cloud-sign-out" onClick={signOutOfCloud}>
              Sign out
            </Button>
          </>
        ) : (
          <Button size="sm" data-testid="cloud-sign-in" onClick={() => setSigningIn(true)}>
            Sign in…
          </Button>
        )}
      </AccountRow>
      {signingIn && <CloudSignIn close={close} />}
    </section>
  );
}
