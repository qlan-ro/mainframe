import { useCallback, useState } from 'react';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { usePreload } from '@/lib/load-on-open';
import { JoinProjectOnOpen } from '../cloud-team/JoinProjectOnOpen';
import { SectionLink } from '../projects/page/OverviewSection';
import { useCloudAccount, type Account } from './account';
import { CloudSignIn } from './CloudAccess';

interface JoinProjectProps {
  disabled: boolean;
  onJoined: (account: Account, project: CloudProject) => void;
}

/** Someone with a link may not have signed in yet, so sign-in comes first when it's needed. */
export function JoinProject({ disabled, onJoined }: JoinProjectProps) {
  const [open, setOpen] = useState(false);
  usePreload(JoinProjectOnOpen);
  const account = useCloudAccount((s) => s.account);
  const close = useCallback(() => setOpen(false), []);
  // CloudSignIn also closes itself on success, when the join dialog should take over.
  const closeSignIn = useCallback(() => setOpen(!!useCloudAccount.getState().account), []);
  return (
    <>
      <SectionLink disabled={disabled} testId="cloud-join-open" onClick={() => setOpen(true)}>
        Join with a link…
      </SectionLink>
      {open &&
        (account ? (
          <JoinProjectOnOpen
            key={account.profile.id}
            api={account.api}
            close={close}
            onJoined={(project) => onJoined(account, project)}
          />
        ) : (
          <CloudSignIn close={closeSignIn} />
        ))}
    </>
  );
}
