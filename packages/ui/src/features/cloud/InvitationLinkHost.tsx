import { useEffect } from 'react';
import { create } from 'zustand';
import { useHost } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { cloudConfigured, useCloudAccount } from './account';
import { JoinProject } from './JoinProject';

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
  const restoring = useCloudAccount((s) => s.restoring);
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
  if (!link || restoring) return null;
  return <JoinProject link={link} close={dismiss} />;
}
