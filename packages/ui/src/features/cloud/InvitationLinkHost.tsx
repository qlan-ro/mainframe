import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { JoinProjectDialog } from '../cloud-team';
import { cloudConfigured, useCloudAccount } from './account';
import { CloudSignIn } from './CloudAccess';
import { useVisitSharedProject } from './use-visit-shared-project';
import { refreshCloud } from './workspace';

/** Outside React: reconnecting to the last worker at launch remounts the app while the link waits. */
const useOpenedLink = create<{ link: string | null }>(() => ({ link: null }));
const dismiss = () => useOpenedLink.setState({ link: null });

function show(link: string) {
  if (cloudConfigured()) return useOpenedLink.setState({ link });
  mfToast.error('Couldn’t open this invitation', { description: 'Mainframe Cloud is unavailable in this build.' });
}

/** Shows an invitation the system opened the app with. Nothing is accepted until the person says so. */
export function InvitationLinkHost() {
  const { links } = useHost();
  const link = useOpenedLink((s) => s.link);
  const { account, restoring } = useCloudAccount();
  const visit = useVisitSharedProject();
  useEffect(() => {
    const take = () =>
      void links.take().then(
        (opened) => opened && show(opened),
        () => console.warn('[cloud] could not read the opened link'),
      );
    const listening = links.onOpened(take);
    take();
    return () => void listening.then((stop) => stop()).catch(() => undefined);
  }, [links]);
  // CloudSignIn also closes itself on success, when the invitation should take over.
  const closeSignIn = useCallback(() => {
    if (!useCloudAccount.getState().account) dismiss();
  }, []);
  if (!link || restoring) return null;
  if (!account) return <CloudSignIn close={closeSignIn} />;
  return (
    <JoinProjectDialog
      key={link + account.profile.id}
      api={account.api}
      link={link}
      close={dismiss}
      onJoined={(project) => {
        void refreshCloud();
        void visit(account, project);
      }}
    />
  );
}
