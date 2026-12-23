import { EyeIcon, UsersIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { Button } from '@/components/ui/button';
import { OverviewCard } from '../projects/OverviewCard';
import { memberName, audienceLabel } from './types';

export interface SharedSessionsProps {
  status: 'loading' | 'ready' | 'failed';
  shares: readonly CloudShare[];
  members: readonly CloudMember[];
  membershipId: string;
  /** The title of the person's own chat behind a share, when this device knows it. */
  titleOf: (share: CloudShare) => string | undefined;
  onRetry: () => void;
  onFollow: (share: CloudShare) => void;
  onManage: (share: CloudShare) => void;
}

type RowProps = Pick<SharedSessionsProps, 'members' | 'membershipId' | 'titleOf' | 'onFollow' | 'onManage'> & {
  share: CloudShare;
};

function Row({ share, members, membershipId, titleOf, onFollow, onManage }: RowProps) {
  const own = share.ownerId === membershipId;
  const Icon = own ? UsersIcon : EyeIcon;
  const name = own ? (titleOf(share) ?? 'Your session') : (memberName(members, share.ownerId) ?? 'A teammate');
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full min-w-0 justify-start gap-2 px-1 font-normal focus-visible:focus-line-inset"
      data-testid={`shared-session-row-${share.id}`}
      onClick={() => (own ? onManage(share) : onFollow(share))}
    >
      <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate text-left">{own ? name : `${name}’s session`}</span>
      <span className="max-w-1/2 truncate text-meta text-muted-foreground">
        {own ? `With ${audienceLabel(share, members)}` : 'Read-only'}
      </span>
    </Button>
  );
}

export function SharedSessions({ status, shares, onRetry, ...row }: SharedSessionsProps) {
  return (
    <div data-testid="shared-sessions-card">
      <OverviewCard title="Shared sessions">
        {status === 'loading' && (
          <p role="status" className="p-1 text-sm text-muted-foreground">
            Loading shared sessions…
          </p>
        )}
        {status === 'failed' && (
          <Button
            variant="link"
            size="sm"
            className="justify-start px-1"
            data-testid="shared-sessions-retry"
            onClick={onRetry}
          >
            Couldn’t load shared sessions. Try again
          </Button>
        )}
        {status === 'ready' && shares.length === 0 && (
          <p className="p-1 text-sm text-muted-foreground" data-testid="shared-sessions-empty">
            No shared sessions yet.
          </p>
        )}
        {shares.map((share) => (
          <Row key={share.id} share={share} {...row} />
        ))}
      </OverviewCard>
    </div>
  );
}
