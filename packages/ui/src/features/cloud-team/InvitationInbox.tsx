import { useEffect, useRef, useState } from 'react';
import type { CloudApi, CloudInvitation, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { formatCloudError, formatShortDate } from './cloud-errors';

export interface InvitationInboxProps {
  api: CloudApi;
  invitations: CloudInvitation[];
  onChanged: () => void;
  onJoined: (project: CloudProject) => void;
}

export function InvitationInbox({ api, invitations, onChanged, onJoined }: InvitationInboxProps) {
  const [busyById, setBusyById] = useState<Record<string, 'accept' | 'decline'>>({});
  const [errorById, setErrorById] = useState<Record<string, string>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function respond(invitation: CloudInvitation, action: 'accept' | 'decline') {
    if (busyById[invitation.id]) return;
    setBusyById((prev) => ({ ...prev, [invitation.id]: action }));
    setErrorById((prev) => {
      const next = { ...prev };
      delete next[invitation.id];
      return next;
    });
    try {
      if (action === 'accept') {
        const joined = await api.accept(invitation.id);
        if (!mountedRef.current) return;
        onJoined(joined);
      } else {
        await api.decline(invitation.id);
        if (!mountedRef.current) return;
      }
      onChanged();
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorById((prev) => ({
        ...prev,
        [invitation.id]: formatCloudError(err, `Couldn’t ${action} this invitation.`),
      }));
    } finally {
      if (mountedRef.current) {
        setBusyById((prev) => {
          const next = { ...prev };
          delete next[invitation.id];
          return next;
        });
      }
    }
  }

  return (
    <section aria-label="Invitations" className="mt-6 border-t border-border pt-4" data-testid="cloud-team-invitations">
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-title font-semibold">Invitations</h2>
        <span className="text-meta text-muted-foreground">Shared projects</span>
      </header>
      {invitations.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="cloud-team-invitations-empty">
          No pending invitations.
        </p>
      ) : (
        <ul aria-label="Pending invitations" className="grid gap-2">
          {invitations.map((invitation) => (
            <InvitationRow
              key={invitation.id}
              invitation={invitation}
              busy={busyById[invitation.id]}
              error={errorById[invitation.id]}
              onAccept={() => void respond(invitation, 'accept')}
              onDecline={() => void respond(invitation, 'decline')}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function InvitationRow({
  invitation,
  busy,
  error,
  onAccept,
  onDecline,
}: {
  invitation: CloudInvitation;
  busy?: 'accept' | 'decline';
  error?: string;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <li
      className="grid gap-2 rounded-lg border border-border bg-card p-3"
      data-testid={`cloud-team-invitation-${invitation.id}`}
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{invitation.projectName}</p>
        <p className="text-meta text-muted-foreground">
          Invited as {invitation.email} · Expires {formatShortDate(invitation.expiresAt)}
        </p>
        <p className="mt-1 text-meta text-muted-foreground">
          Accept to see shared issues and project work. Your private sessions and drafts stay private.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-fail" data-testid={`cloud-team-invitation-${invitation.id}-error`}>
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={Boolean(busy)}
          onClick={onDecline}
          data-testid={`cloud-team-invitation-${invitation.id}-decline`}
        >
          {busy === 'decline' ? 'Declining…' : 'Decline'}
        </Button>
        <Button
          type="button"
          size="xs"
          disabled={Boolean(busy)}
          onClick={onAccept}
          data-testid={`cloud-team-invitation-${invitation.id}-accept`}
        >
          {busy === 'accept' ? 'Joining…' : 'Accept and join'}
        </Button>
      </div>
    </li>
  );
}
