import { useCallback, useState } from 'react';
import { CloudOffIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '../cloud-team/cloud-errors';
import { cloudConfigured } from './account';
import { CloudSignIn } from './CloudAccess';

interface SavedNoticeProps {
  reason: 'offline' | 'expired';
  savedAt: string;
}

/** Marks what is on screen as a saved copy, and says what brings editing back. */
export function SavedNotice({ reason, savedAt }: SavedNoticeProps) {
  const [login, setLogin] = useState(false);
  const close = useCallback(() => setLogin(false), []);
  const configured = cloudConfigured();
  const offline = reason === 'offline';
  return (
    <Alert role="status" data-testid="cloud-saved-notice">
      <CloudOffIcon />
      <AlertTitle>{configured && !offline ? 'Your sign-in ended' : 'Offline'}</AlertTitle>
      <AlertDescription>
        <p>
          Last updated {formatDateTime(savedAt)}.{' '}
          {!configured
            ? 'Mainframe Cloud is unavailable in this build.'
            : offline
              ? 'You can make changes when Mainframe Cloud is reachable again.'
              : 'Sign in again to see the latest and make changes.'}
        </p>
        {configured && !offline && (
          <Button size="sm" variant="outline" data-testid="cloud-saved-sign-in" onClick={() => setLogin(true)}>
            Sign in…
          </Button>
        )}
      </AlertDescription>
      {login && <CloudSignIn close={close} />}
    </Alert>
  );
}
