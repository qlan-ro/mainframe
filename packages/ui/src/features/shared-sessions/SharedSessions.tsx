import { EyeIcon, UsersIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { OverviewRow } from '../projects/page/OverviewRow';
import {
  OverviewError,
  OverviewList,
  OverviewLoading,
  OverviewNote,
  OverviewSection,
} from '../projects/page/OverviewSection';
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

export function SharedSessions(props: SharedSessionsProps) {
  const { status, shares, members, membershipId, titleOf, onRetry, onFollow, onManage } = props;
  return (
    <OverviewSection title="Shared sessions" testId="shared-sessions">
      {status === 'loading' && <OverviewLoading label="Loading shared sessions" />}
      {status === 'failed' && (
        <OverviewError testId="shared-sessions-retry" retry={onRetry}>
          Couldn’t load shared sessions.
        </OverviewError>
      )}
      {status === 'ready' && shares.length === 0 && <OverviewNote>No shared sessions yet.</OverviewNote>}
      <OverviewList label="Shared sessions" testId="shared-sessions" items={shares}>
        {(share) => {
          const own = share.ownerId === membershipId;
          const Icon = own ? UsersIcon : EyeIcon;
          const title = own
            ? (titleOf(share) ?? 'Your session')
            : `${memberName(members, share.ownerId) ?? 'A teammate'}’s session`;
          const detail = own ? `With ${audienceLabel(share, members)}` : 'Read-only';
          return (
            <OverviewRow
              key={share.id}
              testId={`shared-session-row-${share.id}`}
              icon={<Icon aria-hidden />}
              title={title}
              lanes={[{ id: 'detail', text: detail, className: 'max-w-60' }]}
              onOpen={() => (own ? onManage(share) : onFollow(share))}
            />
          );
        }}
      </OverviewList>
    </OverviewSection>
  );
}
