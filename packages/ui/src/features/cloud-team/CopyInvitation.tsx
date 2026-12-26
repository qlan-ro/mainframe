import { useState } from 'react';
import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { mfToast } from '@/lib/toast';
import { invitationName, nameInvitation } from './invitation-names';
import { retainInvitation } from './invitation-links';
import { useMounted } from './use-team';

interface Props {
  api: CloudApi | null;
  project: CloudProject;
  created: () => void;
  replace?: string;
  link?: string;
}

export function CopyInvitation({ api, project, created, replace, link }: Props) {
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();
  async function copy() {
    if (!api || busy) return;
    setBusy(true);
    try {
      if (link) {
        await copyLink(link, true);
        return;
      }
      const next = await api.invite(project.id);
      const saved = await retainInvitation(project, next);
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
      await copyLink(next.link, !!saved);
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
      disabledReason={api ? undefined : 'Reconnect to Mainframe Cloud first'}
      busy={busy}
      onClick={() => void copy()}
      size={replace ? 'xs' : 'default'}
      variant={replace ? 'ghost' : 'default'}
      className={replace ? 'opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100' : undefined}
      data-testid={
        link ? 'cloud-team-copy-' + replace : replace ? 'cloud-team-replace-' + replace : 'cloud-team-invite-open'
      }
    >
      {link ? 'Copy link' : replace ? 'Replace link' : 'Create and copy link'}
    </Button>
  );
}

async function copyLink(link: string, saved: boolean) {
  try {
    await navigator.clipboard.writeText(link);
    mfToast.success('Invitation link copied');
  } catch {
    mfToast.error(
      saved
        ? 'Couldn’t copy the link. Try Copy link again.'
        : 'Couldn’t copy or save the link. Replace it to try again.',
    );
  }
}
