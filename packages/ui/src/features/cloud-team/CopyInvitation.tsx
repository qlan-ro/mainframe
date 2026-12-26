import { useState } from 'react';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { invitationName, nameInvitation } from './invitation-names';
import { useMounted } from './use-team';

interface Props {
  api: CloudApi | null;
  project: CloudProject;
  created: () => void;
  replace?: string;
}

export function CopyInvitation({ api, project, created, replace }: Props) {
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();
  async function copy() {
    if (!api || busy) return;
    setBusy(true);
    try {
      const next = await api.invite(project.id);
      if (!mounted.current) return;
      if (replace) {
        nameInvitation(project.membershipId, next.id, invitationName(project.membershipId, replace));
        try {
          await api.revoke(project.id, replace);
          nameInvitation(project.membershipId, replace, '');
        } catch {
          mfToast.error('The old link may still work. Withdraw it from Members.');
        }
      }
      if (!mounted.current) return;
      try {
        await navigator.clipboard.writeText(next.link);
        mfToast.success('Invitation link copied');
      } catch {
        mfToast.error('Link created. Clipboard unavailable. Replace the link to try again.');
      }
      created();
    } catch {
      mfToast.error('Couldn’t create the invitation link. Try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <Button
      type="button"
      disabled={!api}
      busy={busy}
      onClick={() => void copy()}
      size={replace ? 'xs' : 'default'}
      variant={replace ? 'ghost' : 'default'}
      data-testid={replace ? 'cloud-team-replace-' + replace : 'cloud-team-invite-open'}
    >
      {replace ? 'Replace link' : 'Create and copy link'}
    </Button>
  );
}
