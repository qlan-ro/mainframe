import { useCallback, useEffect, useRef, useState } from 'react';
import { CloudIcon, UserPlusIcon } from 'lucide-react';
import type { CloudApi, CloudInvitation, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatCloudError } from './cloud-errors';
import { InviteDialog } from './InviteDialog';
import { MemberActionDialog, type MemberActionState } from './MemberActions';
import { MemberList, PendingInvitesList } from './TeamRosterLists';

export interface TeamSettingsProps {
  api: CloudApi;
  local: { id: string; name: string };
  project: CloudProject | null;
  onChanged: () => void;
  onPromoted: (project: CloudProject) => void;
}

export function TeamSettings({ api, local, project, onChanged, onPromoted }: TeamSettingsProps) {
  const scopeKey = `${local.id}:${project?.id ?? 'local'}:${project?.membershipId ?? 'none'}:${project?.role ?? 'none'}`;
  const [inviteOpen, setInviteOpen] = useState(false);
  const [promoted, setPromoted] = useState<CloudProject | null>(null);
  if (project && promoted) setPromoted(null);
  const effectiveProject = project ?? (promoted?.id === local.id ? promoted : null);

  return (
    <div className="grid gap-4 pt-2" data-testid="cloud-team-settings">
      {effectiveProject ? (
        <CloudMembershipPanel
          key={scopeKey}
          api={api}
          project={effectiveProject}
          onChanged={onChanged}
          onOpenInvite={() => setInviteOpen(true)}
        />
      ) : (
        <LocalProjectPanel local={local} onOpenInvite={() => setInviteOpen(true)} />
      )}
      <InviteDialog
        key={local.id}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        api={api}
        local={local}
        project={effectiveProject}
        onPromoted={(created) => {
          setPromoted(created);
          onPromoted(created);
        }}
        onInvited={onChanged}
      />
    </div>
  );
}

function LocalProjectPanel({ local, onOpenInvite }: { local: { id: string; name: string }; onOpenInvite: () => void }) {
  return (
    <div className="grid gap-3">
      <Alert>
        <CloudIcon />
        <AlertDescription>
          {local.name} is local to this device. Inviting a teammate moves the project record to Mainframe Cloud in place
          while keeping existing local files, tasks, private drafts, instructions, sessions, and credentials on this
          device.
        </AlertDescription>
      </Alert>
      <div className="flex justify-end">
        <Button type="button" onClick={onOpenInvite} data-testid="cloud-team-invite-open">
          <UserPlusIcon />
          Invite people…
        </Button>
      </div>
    </div>
  );
}

interface RosterState {
  status: 'loading' | 'ready' | 'error';
  members: CloudMember[];
  pending: CloudInvitation[];
  error: string;
}

function useProjectRoster(api: CloudApi, project: CloudProject) {
  const [state, setState] = useState<RosterState>({ status: 'loading', members: [], pending: [], error: '' });
  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => {
    setState((prev) => ({ ...prev, status: 'loading', error: '' }));
    setReloadTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const membersReq = api.members(project.id);
    const pendingReq = project.role === 'owner' ? api.pending(project.id) : Promise.resolve<CloudInvitation[]>([]);
    void Promise.all([membersReq, pendingReq]).then(
      ([members, pending]) => {
        if (!active) return;
        setState({ status: 'ready', members, pending, error: '' });
      },
      (err) => {
        if (!active) return;
        setState({
          status: 'error',
          members: [],
          pending: [],
          error: formatCloudError(err, 'Couldn’t load project members.'),
        });
      },
    );
    return () => {
      active = false;
    };
  }, [api, project, reloadTick]);

  return { state, reload };
}

function executeMemberAction(api: CloudApi, project: CloudProject, action: MemberActionState) {
  if (action.kind === 'remove') return api.remove(project.id, action.member.membershipId);
  if (action.kind === 'transfer') return api.transfer(project.id, action.member.membershipId);
  if (action.kind === 'leave') return api.remove(project.id, project.membershipId);
  return api.deleteProject(project.id);
}

function CloudMembershipPanel({
  api,
  project,
  onChanged,
  onOpenInvite,
}: {
  api: CloudApi;
  project: CloudProject;
  onChanged: () => void;
  onOpenInvite: () => void;
}) {
  const { state, reload } = useProjectRoster(api, project);
  const [action, setAction] = useState<MemberActionState | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [inlineError, setInlineError] = useState('');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isOwner = project.role === 'owner';

  async function handleRevoke(invitationId: string) {
    if (revokingId) return;
    setRevokingId(invitationId);
    setInlineError('');
    try {
      await api.revoke(project.id, invitationId);
      if (!mountedRef.current) return;
      onChanged();
      reload();
    } catch (err) {
      if (mountedRef.current) setInlineError(formatCloudError(err, 'Couldn’t cancel that invitation.'));
    } finally {
      if (mountedRef.current) setRevokingId(null);
    }
  }

  async function handleConfirmAction() {
    if (!action || actionBusy) return;
    setActionBusy(true);
    setActionError('');
    try {
      await executeMemberAction(api, project, action);
      if (!mountedRef.current) return;
      const shouldReload = action.kind === 'remove' || action.kind === 'transfer';
      setAction(null);
      onChanged();
      if (shouldReload) reload();
    } catch (err) {
      if (mountedRef.current) setActionError(formatCloudError(err, 'Couldn’t complete that change.'));
    } finally {
      if (mountedRef.current) setActionBusy(false);
    }
  }

  function openAction(next: MemberActionState) {
    setActionError('');
    setAction(next);
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-meta text-muted-foreground">
          {isOwner
            ? 'You own this shared project. Manage members, invitations, or ownership below.'
            : 'You’re a member of this shared project. Only the owner can invite or remove people.'}
        </p>
        {isOwner && (
          <Button type="button" size="sm" onClick={onOpenInvite} data-testid="cloud-team-invite-open">
            <UserPlusIcon />
            Invite people…
          </Button>
        )}
      </div>

      {state.status === 'loading' && (
        <p role="status" className="text-sm text-muted-foreground" data-testid="cloud-team-loading">
          Loading members…
        </p>
      )}
      {state.status === 'error' && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-fail" data-testid="cloud-team-load-error">
            {state.error}
          </p>
          <Button type="button" size="xs" variant="outline" onClick={reload} data-testid="cloud-team-retry">
            Retry
          </Button>
        </div>
      )}
      {inlineError && (
        <p role="alert" className="text-sm text-fail" data-testid="cloud-team-inline-error">
          {inlineError}
        </p>
      )}

      {state.status === 'ready' && (
        <MemberList
          members={state.members}
          project={project}
          isOwner={isOwner}
          onRemove={(member) => openAction({ kind: 'remove', member })}
          onTransfer={(member) => openAction({ kind: 'transfer', member })}
        />
      )}

      {state.status === 'ready' && isOwner && state.pending.length > 0 && (
        <PendingInvitesList
          invitations={state.pending}
          revokingId={revokingId}
          onRevoke={(id) => void handleRevoke(id)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => openAction({ kind: 'leave' })}
          data-testid="cloud-team-leave"
        >
          Leave project
        </Button>
        {isOwner && (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => openAction({ kind: 'delete' })}
            data-testid="cloud-team-delete-project"
          >
            Delete project…
          </Button>
        )}
      </div>

      <MemberActionDialog
        action={action}
        project={project}
        busy={actionBusy}
        error={actionError}
        onClose={() => {
          setAction(null);
          setActionError('');
        }}
        onConfirm={() => void handleConfirmAction()}
      />
    </div>
  );
}
