import { UserRound } from 'lucide-react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { FieldMessage } from '@/components/ui/field-feedback';
import { TaskStatusIcon } from '../projects/page/TaskStatusIcon';
import { FieldMenu } from '../tasks/FieldMenu';
import { ISSUE_STATUS_LABELS, memberLabel, UNASSIGNED, type IssueStatus } from './cloud-errors';
import type { IssueFields } from './use-issue-edit';

const STATUSES = Object.keys(ISSUE_STATUS_LABELS) as IssueStatus[];

export const TeammateChanged = () => (
  <p role="status" className="text-xs font-normal text-muted-foreground">
    A teammate changed this.
  </p>
);

export interface IssueMenusProps {
  status: IssueStatus;
  assigneeId: string;
  members: readonly CloudMember[];
  /** The reader's own membership. */
  self: string;
  /** What a teammate changed while this person edited. */
  notes: (keyof IssueFields)[];
  /** Why the last pick is not in the menu. */
  pickError: string;
  disabled: boolean;
  onPick: (change: Partial<IssueFields>, name: string) => void;
}

function assignees(members: readonly CloudMember[], self: string, current: string): Record<string, string> {
  return {
    [current]: 'Former member',
    [UNASSIGNED]: 'Unassigned',
    ...Object.fromEntries(members.map((member) => [member.membershipId, memberLabel(member, self)])),
  };
}

/** Status and assignee, each saved as soon as it is picked. */
export function IssueMenus({ status, assigneeId, members, self, notes, pickError, disabled, onPick }: IssueMenusProps) {
  const people = assignees(members, self, assigneeId);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FieldMenu
        label="Status"
        testId="cloud-issues-edit-status"
        options={STATUSES}
        names={ISSUE_STATUS_LABELS}
        value={status}
        disabled={disabled}
        onChange={(next) => onPick({ status: next }, ISSUE_STATUS_LABELS[next])}
        icon={
          <span aria-hidden>
            <TaskStatusIcon status={status} />
          </span>
        }
      />
      {notes.includes('status') && <TeammateChanged />}
      <FieldMenu
        label="Assignee"
        testId="cloud-issues-edit-assignee"
        options={Object.keys(people)}
        names={people}
        value={assigneeId}
        disabled={disabled}
        onChange={(next) => onPick({ assigneeId: next }, people[next] ?? '')}
        icon={<UserRound aria-hidden className="size-4 text-muted-foreground" />}
      />
      {notes.includes('assigneeId') && <TeammateChanged />}
      {pickError && (
        <div data-testid="cloud-issues-pick-error">
          <FieldMessage error={pickError} />
        </div>
      )}
    </div>
  );
}
