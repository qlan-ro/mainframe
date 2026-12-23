import { useState } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { Button } from '@/components/ui/button';
import { createRequestId } from '../cloud-team/cloud-errors';
import { WorkerSetup } from './WorkerSetup';
import { WorkerUpdate } from './WorkerUpdate';
import { WorkerChangeDialog } from './WorkerChangeDialog';
import type { WorkerChange, WorkerRoster, WorkerView } from './worker-state';

interface WorkerListProps {
  api: CloudWorkersApi;
  view: WorkerRoster;
  owner: boolean;
  membershipId: string;
  onUpdate: (view: WorkerView) => void;
  focusRefresh: () => void;
}

export function WorkerList({ api, view, owner, membershipId, onUpdate, focusRefresh }: WorkerListProps) {
  const [expanded, setExpanded] = useState<string>();
  const [confirmation, setConfirmation] = useState<{ change: WorkerChange; trigger: HTMLButtonElement }>();
  if (!view.workers.length) {
    return <p className="text-sm text-muted-foreground">No project workers available.</p>;
  }
  return (
    <>
      <ul className="divide-y divide-border border-y border-border">
        {view.workers.map((worker) => (
          <WorkerRow
            key={JSON.stringify([worker.id, worker.workspaceId, worker.revision])}
            api={api}
            worker={worker}
            members={view.members}
            membershipId={membershipId}
            canManage={owner && worker.grantedMembershipIds !== undefined}
            expanded={expanded === worker.id}
            onToggle={() => setExpanded(expanded === worker.id ? undefined : worker.id)}
            onChange={(trigger, member) => setConfirmation({ trigger, change: makeChange(worker, member) })}
          />
        ))}
      </ul>
      {confirmation && (
        <WorkerChangeDialog
          api={api}
          change={confirmation.change}
          onClose={() => setConfirmation(undefined)}
          onRestoreFocus={() => (confirmation.trigger.isConnected ? confirmation.trigger.focus() : focusRefresh())}
          onInvalidated={onUpdate}
          onSaved={(saved) => {
            onUpdate({
              ...view,
              workers: view.workers
                .map((worker) => (worker.id === saved.id ? saved : worker))
                .filter((worker) => !worker.retiredAt),
            });
            setConfirmation(undefined);
          }}
        />
      )}
    </>
  );
}

function makeChange(worker: CloudWorker, member?: CloudMember): WorkerChange {
  const change = { worker, requestId: createRequestId() };
  if (!member) return { ...change, kind: 'retire' };
  const kind = worker.grantedMembershipIds?.includes(member.membershipId) ? 'revoke' : 'grant';
  return { ...change, kind, member };
}

interface WorkerRowProps {
  api: CloudWorkersApi;
  worker: CloudWorker;
  members: CloudMember[];
  membershipId: string;
  canManage: boolean;
  expanded: boolean;
  onToggle: () => void;
  onChange: (trigger: HTMLButtonElement, member?: CloudMember) => void;
}

function WorkerRow({ api, worker, members, membershipId, canManage, expanded, onToggle, onChange }: WorkerRowProps) {
  return (
    <li className="grid gap-2 py-2" data-testid={`project-workers-row-${worker.id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 wrap-anywhere text-sm font-medium">{worker.name}</span>
        {canManage && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={expanded}
            aria-label={`Manage access to ${worker.name}`}
            onClick={onToggle}
            data-testid={`project-workers-manage-${worker.id}`}
          >
            Manage access
          </Button>
        )}
        <WorkerUpdate worker={worker} />
        {worker.workspaceId && <WorkerSetup worker={worker} api={api} />}
      </div>
      {canManage && expanded && (
        <div className="grid gap-2 pb-1">
          <p className="text-meta text-muted-foreground">
            {worker.projectWide
              ? 'New members get a private workspace when they join.'
              : 'New members need a grant from the owner.'}
          </p>
          <ul aria-label={`Members of ${worker.name}`} className="grid gap-1">
            {members.map((member) => (
              <MemberRow
                key={member.membershipId}
                worker={worker}
                member={member}
                current={member.membershipId === membershipId}
                onChange={(trigger) => onChange(trigger, member)}
              />
            ))}
          </ul>
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={(event) => onChange(event.currentTarget)}
              data-testid={`project-workers-retire-${worker.id}`}
            >
              Retire worker…
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function MemberRow({
  worker,
  member,
  current,
  onChange,
}: {
  worker: CloudWorker;
  member: CloudMember;
  current: boolean;
  onChange: (trigger: HTMLButtonElement) => void;
}) {
  const granted = worker.grantedMembershipIds?.includes(member.membershipId);
  const label = granted ? 'Revoke access' : 'Grant access';
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-1">
      <div className="min-w-0 wrap-anywhere text-sm">
        <div>
          {member.name}
          {current && ' (you)'}
        </div>
        <div className="text-xs text-muted-foreground">{granted ? 'Has access' : 'No access'}</div>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={`${label} for ${member.name}`}
        onClick={(event) => onChange(event.currentTarget)}
        data-testid={`project-workers-grant-${worker.id}-${member.membershipId}`}
      >
        {label}…
      </Button>
    </li>
  );
}
