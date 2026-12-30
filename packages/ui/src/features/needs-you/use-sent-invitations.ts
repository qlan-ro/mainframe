import { useMemo } from 'react';
import type { CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useNow } from '@/lib/use-now';
import { useCloudAccount, type Account } from '../cloud/account';
import { createShelf } from '../projects/page/shelf';
import { sentInvitations } from './needs-you';

const shelf = createShelf<CloudInvitation[]>();
useCloudAccount.subscribe((now, before) => {
  if (now.account !== before.account) shelf.clear();
});

/** Invitation links of a project that nobody used yet. Only its owner can read them. */
export function useSentInvitations(account?: Account, project?: CloudProject) {
  const owned = project?.role === 'owner' ? project.id : undefined;
  const now = useNow();
  const sources = useMemo(
    () => (account && owned ? [{ key: owned, load: () => account.api.pending(owned) }] : []),
    [account, owned],
  );
  const { entries } = shelf.useShelf(sources);
  return project ? sentInvitations(project, entries[0]?.value ?? [], now) : [];
}
