import { useCallback, useEffect, useState } from 'react';
import { EyeIcon, XIcon } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare, CloudShareDetail, CloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { OverviewCard } from '../projects/OverviewCard';
import { FollowDialog } from './FollowDialog';
import { audienceSummary, formatShareDate, formatShareError, memberLabel, type SharedSessionPort } from './types';

export interface SharedSessionsProps {
  api: CloudSharesApi;
  membershipId: string;
  port: Pick<SharedSessionPort, 'subscribe' | 'fork'>;
  openShareId?: string | null;
  onShareClose?: () => void;
  onRevoked?: (shareId: string) => void;
  onForked?: (share: CloudShareDetail) => void;
}

interface ShareRowProps {
  share: CloudShare;
  members: readonly CloudMember[];
  membershipId: string;
  revoking: boolean;
  onOpen: (id: string) => void;
  onRevoke: (id: string) => void;
}

function SharedSessionRow({ share, members, membershipId, revoking, onOpen, onRevoke }: ShareRowProps) {
  const isOwner = share.ownerId === membershipId;
  const ownerText = isOwner ? 'Your shared session' : `Shared by ${memberLabel(members, share.ownerId, membershipId)}`;
  const audience = audienceSummary(share, members);
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Button
        variant="ghost"
        size="sm"
        className="min-w-0 flex-1 justify-start gap-2 px-1 font-normal"
        data-testid={`shared-session-row-${share.id}`}
        onClick={() => onOpen(share.id)}
      >
        <EyeIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-left">{ownerText}</span>
        <span className="shrink-0 text-meta text-muted-foreground">
          {audience} · {formatShareDate(share.createdAt)}
        </span>
      </Button>
      {isOwner && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Stop sharing"
          title="Stop sharing"
          disabled={revoking}
          data-testid={`shared-session-revoke-${share.id}`}
          onClick={() => onRevoke(share.id)}
        >
          <XIcon />
        </Button>
      )}
    </div>
  );
}

function useSharedSessionsList(api: CloudSharesApi, reloadTick: number) {
  const [state, setState] = useState<{
    tick: number;
    shares: CloudShare[];
    members: CloudMember[];
    error: string;
  }>({ tick: -1, shares: [], members: [], error: '' });

  useEffect(() => {
    let active = true;
    let pending = false;
    function refresh() {
      if (pending) return;
      pending = true;
      void Promise.all([api.list(), api.members()])
        .then(
          ([shares, members]) => {
            if (active) setState({ tick: reloadTick, shares, members, error: '' });
          },
          (err) => {
            if (active) {
              setState({
                tick: reloadTick,
                shares: [],
                members: [],
                error: formatShareError(err, 'Couldn’t load shared sessions.'),
              });
            }
          },
        )
        .finally(() => {
          pending = false;
        });
    }
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 10000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      active = false;
    };
  }, [api, reloadTick]);

  const loading = state.tick !== reloadTick;
  return {
    shares: loading ? [] : state.shares,
    members: loading ? [] : state.members,
    loading,
    error: loading ? '' : state.error,
  };
}

interface ListBodyProps {
  loading: boolean;
  error: string;
  shares: readonly CloudShare[];
  members: readonly CloudMember[];
  membershipId: string;
  revokingId: string | null;
  revokeError: string;
  onReload: () => void;
  onOpen: (id: string) => void;
  onRevoke: (id: string) => void;
}

function SharedSessionsBody({
  loading,
  error,
  shares,
  members,
  membershipId,
  revokingId,
  revokeError,
  onReload,
  onOpen,
  onRevoke,
}: ListBodyProps) {
  if (loading) {
    return (
      <p role="status" className="p-1 text-sm text-muted-foreground" data-testid="shared-sessions-loading">
        Loading shared sessions…
      </p>
    );
  }
  if (error) {
    return (
      <Button variant="link" size="sm" data-testid="shared-sessions-retry" onClick={onReload}>
        Couldn’t load shared sessions. Retry
      </Button>
    );
  }
  return (
    <>
      {shares.length === 0 ? (
        <p className="p-1 text-sm text-muted-foreground" data-testid="shared-sessions-empty">
          No shared sessions yet.
        </p>
      ) : (
        shares.map((share) => (
          <SharedSessionRow
            key={share.id}
            share={share}
            members={members}
            membershipId={membershipId}
            revoking={revokingId === share.id}
            onOpen={onOpen}
            onRevoke={onRevoke}
          />
        ))
      )}
      {revokeError && (
        <Alert variant="fail" data-testid="shared-sessions-revoke-error">
          <AlertDescription>{revokeError}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

export function SharedSessions({
  api,
  membershipId,
  port,
  openShareId,
  onShareClose,
  onRevoked,
  onForked,
}: SharedSessionsProps) {
  const [reloadTick, setReloadTick] = useState(0);
  const [selection, setSelection] = useState<{ openProp?: string | null; id: string | null }>({
    openProp: openShareId,
    id: openShareId ?? null,
  });
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState('');
  const { shares, members, loading, error } = useSharedSessionsList(api, reloadTick);

  const selectedId = selection.openProp === openShareId ? selection.id : (openShareId ?? null);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const handleRevoke = useCallback(
    async (shareId: string) => {
      setRevokingId(shareId);
      setRevokeError('');
      try {
        await api.revoke(shareId);
        onRevoked?.(shareId);
        reload();
      } catch (err) {
        setRevokeError(formatShareError(err, 'Couldn’t stop sharing this session.'));
      } finally {
        setRevokingId(null);
      }
    },
    [api, onRevoked, reload],
  );

  return (
    <div data-testid="shared-sessions-card">
      <OverviewCard title="Shared sessions">
        <SharedSessionsBody
          loading={loading}
          error={error}
          shares={shares}
          members={members}
          membershipId={membershipId}
          revokingId={revokingId}
          revokeError={revokeError}
          onReload={reload}
          onOpen={(id) => setSelection({ openProp: openShareId, id })}
          onRevoke={(id) => void handleRevoke(id)}
        />
      </OverviewCard>

      {selectedId && (
        <FollowDialog
          api={api}
          membershipId={membershipId}
          port={port}
          shareId={selectedId}
          onRevoked={(id) => {
            onRevoked?.(id);
            reload();
          }}
          onForked={onForked}
          onClose={() => {
            onShareClose?.();
            setSelection({ openProp: openShareId, id: null });
          }}
        />
      )}
    </div>
  );
}
