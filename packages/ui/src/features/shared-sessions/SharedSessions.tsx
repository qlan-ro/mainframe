import { StateRow } from '@/features/shared/StateRow';
import { EyeIcon, UsersIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { OverviewRow } from '../projects/page/OverviewRow';
import { OverviewList, OverviewNote, OverviewSection } from '../projects/page/OverviewSection';
import { memberName, audienceLabel } from './types';

export interface SharedSessionsProps {
  status: 'loading' | 'ready' | 'failed';
  error?: string;
  shares: readonly CloudShare[];
  members: readonly CloudMember[];
  membershipId: string;
  /** The title of the person's own chat behind a share, when this device knows it. */
  titleOf: (share: CloudShare) => string | undefined;
  onRetry: () => void;
  onFollow: (share: CloudShare) => void;
  onManage: (share: CloudShare) => void;
}

const theirs = ({ title }: CloudShare, owner: string) =>
  title ? { title, detail: `${owner} · Read-only` } : { title: `${owner}’s session`, detail: 'Read-only' };

function ManageTitle({ title }: { title: string }) {
  return (
    <>
      <span className="sr-only">Manage</span> {title}
    </>
  );
}

export function SharedSessions(props: SharedSessionsProps) {
  const { status, shares, members, membershipId, titleOf, onRetry, onFollow, onManage } = props;
  return (
    <OverviewSection title="Shared sessions" testId="shared-sessions">
      {status === 'loading' && (
        <StateRow
          state="loading"
          message="Loading shared sessions…"
          onRetry={onRetry}
          testId="shared-sessions-loading-retry"
        />
      )}
      {status === 'failed' && (
        <StateRow
          state="failed"
          message="Couldn’t load shared sessions"
          reason={props.error || 'Mainframe Cloud didn’t answer'}
          onRetry={onRetry}
          testId="shared-sessions-retry"
        />
      )}
      {status === 'ready' && shares.length === 0 && <OverviewNote>No shared sessions yet.</OverviewNote>}
      <OverviewList label="Shared sessions" testId="shared-sessions" items={shares}>
        {(share) => {
          const own = share.ownerId === membershipId;
          const Icon = own ? UsersIcon : EyeIcon;
          const { title, detail } = own
            ? {
                title: titleOf(share) ?? share.title ?? 'Your session',
                detail: `With ${audienceLabel(share, members)}`,
              }
            : theirs(share, memberName(members, share.ownerId) ?? 'A teammate');
          return (
            <OverviewRow
              key={share.id}
              testId={`shared-session-row-${share.id}`}
              icon={<Icon aria-hidden />}
              title={own ? <ManageTitle title={title} /> : title}
              lanes={[
                { id: 'detail', text: detail, className: 'max-w-60' },
                ...(own ? [{ id: 'manage', text: 'Manage', className: 'text-accent-ink' }] : []),
              ]}
              onOpen={() => (own ? onManage(share) : onFollow(share))}
            />
          );
        }}
      </OverviewList>
    </OverviewSection>
  );
}
