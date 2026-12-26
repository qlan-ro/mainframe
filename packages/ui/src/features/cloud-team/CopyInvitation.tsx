import type { CloudApi, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { LinkIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useInvitationCopy } from './use-invitation-copy';

interface Props {
  api: CloudApi | null;
  project: CloudProject;
  created: () => void;
}

export function CopyInvitation({ api, project, created }: Props) {
  const { busy, create } = useInvitationCopy(api, project, created);
  return (
    <Button
      type="button"
      disabledReason={api ? undefined : 'Reconnect to Mainframe Cloud first'}
      busy={busy}
      onClick={() => void create()}
      data-testid="cloud-team-invite-open"
    >
      <LinkIcon />
      Create invitation link
    </Button>
  );
}
