import { useCallback } from 'react';
import { mfToast } from '@/lib/toast';
import { JoinProjectOnOpen } from '../cloud-team/JoinProjectOnOpen';
import { useCloudAccount } from './account';
import { CloudSignIn } from './CloudAccess';
import { useVisitSharedProject } from './use-visit-shared-project';
import { refreshCloud } from './workspace';

interface JoinProjectProps {
  /** A link the system opened the app with. Without one, the person pastes theirs. */
  link?: string;
  close: () => void;
}

/** Someone with a link may not have signed in yet, so sign-in comes first when it's needed. */
export function JoinProject({ link, close }: JoinProjectProps) {
  const account = useCloudAccount((s) => s.account);
  const visit = useVisitSharedProject();
  // CloudSignIn also closes itself on success, when the invitation should take over.
  const closeSignIn = useCallback(() => {
    if (!useCloudAccount.getState().account) close();
  }, [close]);
  if (!account) return <CloudSignIn close={closeSignIn} />;
  return (
    <JoinProjectOnOpen
      key={`${link ?? ''} ${account.profile.id}`}
      api={account.api}
      link={link}
      close={close}
      onJoined={(project) => {
        mfToast.success(`You joined ${project.name}.`);
        void refreshCloud();
        void visit(account, project);
      }}
    />
  );
}
