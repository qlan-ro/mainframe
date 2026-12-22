import { useCallback, useState } from 'react';
import { LinkIcon } from 'lucide-react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { createInvitationLinks, JoinProjectDialog } from '../cloud-team';
import { useCloudAccount, type Account } from './account';
import { CloudSignIn } from './CloudAccess';

interface JoinProjectProps {
  disabled: boolean;
  onJoined: (account: Account, project: CloudProject) => void;
}

/** Someone with a link may not have signed in yet, so sign-in comes first when it's needed. */
export function JoinProject({ disabled, onJoined }: JoinProjectProps) {
  const [open, setOpen] = useState(false);
  const account = useCloudAccount((s) => s.account);
  const close = useCallback(() => setOpen(false), []);
  // CloudSignIn also closes itself on success, when the join dialog should take over.
  const closeSignIn = useCallback(() => setOpen(!!useCloudAccount.getState().account), []);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="justify-start"
        disabled={disabled}
        data-testid="cloud-join-open"
        onClick={() => setOpen(true)}
      >
        <LinkIcon />
        Join with a link…
      </Button>
      {open &&
        (account ? (
          <JoinProjectDialog
            key={account.profile.id}
            links={createInvitationLinks(account.transport)}
            close={close}
            onJoined={(project) => onJoined(account, project)}
          />
        ) : (
          <CloudSignIn close={closeSignIn} />
        ))}
    </>
  );
}
