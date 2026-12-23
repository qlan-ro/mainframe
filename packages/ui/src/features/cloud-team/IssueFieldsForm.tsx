import { AlertTriangleIcon } from 'lucide-react';
import type { CloudIssue, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ISSUE_STATUS_LABELS, memberNameByMembership, UNASSIGNED, type IssueStatus } from './cloud-errors';

export function IssueFieldsForm({
  title,
  description,
  status,
  assigneeId,
  members,
  saving,
  saveError,
  onTitleChange,
  onDescriptionChange,
  onStatusChange,
  onAssigneeChange,
  onSave,
}: {
  title: string;
  description: string;
  status: IssueStatus;
  assigneeId: string;
  members: readonly CloudMember[];
  saving: boolean;
  saveError: string;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onStatusChange: (value: IssueStatus) => void;
  onAssigneeChange: (value: string) => void;
  onSave: () => void;
}) {
  const hasCurrentAssignee = assigneeId === UNASSIGNED || members.some((m) => m.membershipId === assigneeId);
  return (
    <div className="grid gap-3">
      <Label className="grid gap-1.5">
        Title
        <Input
          value={title}
          disabled={saving}
          data-testid="cloud-issues-edit-title"
          onChange={(event) => onTitleChange(event.target.value)}
        />
      </Label>
      <Label className="grid gap-1.5">
        Description
        <Textarea
          value={description}
          disabled={saving}
          data-testid="cloud-issues-edit-description"
          onChange={(event) => onDescriptionChange(event.target.value)}
        />
      </Label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="cloud-issues-edit-status">Status</Label>
          <Select value={status} disabled={saving} onValueChange={(v) => onStatusChange(v as IssueStatus)}>
            <SelectTrigger
              id="cloud-issues-edit-status"
              className="w-full"
              aria-label="Status"
              data-testid="cloud-issues-edit-status"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ISSUE_STATUS_LABELS).map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cloud-issues-edit-assignee">Assignee</Label>
          <Select value={assigneeId} disabled={saving} onValueChange={onAssigneeChange}>
            <SelectTrigger
              id="cloud-issues-edit-assignee"
              className="w-full"
              aria-label="Assignee"
              data-testid="cloud-issues-edit-assignee"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={UNASSIGNED}>Unassigned</SelectItem>
              {!hasCurrentAssignee && <SelectItem value={assigneeId}>Former member</SelectItem>}
              {members.map((member) => (
                <SelectItem key={member.membershipId} value={member.membershipId}>
                  {member.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {saveError && (
        <p role="alert" className="text-sm text-fail" data-testid="cloud-issues-edit-error">
          {saveError}
        </p>
      )}
      <div className="flex justify-end">
        <Button
          type="button"
          size="sm"
          disabled={!title.trim() || saving}
          onClick={onSave}
          data-testid="cloud-issues-edit-save"
        >
          {saving ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </div>
  );
}

export function ConflictBanner({
  latest,
  members,
  busy,
  onReload,
  onOverwrite,
}: {
  latest: CloudIssue;
  members: readonly CloudMember[];
  busy: boolean;
  onReload: () => void;
  onOverwrite: () => void;
}) {
  return (
    <Alert variant="fail" data-testid="cloud-issues-conflict">
      <AlertTriangleIcon />
      <AlertTitle>This issue changed while you were editing</AlertTitle>
      <AlertDescription className="grid gap-2">
        <p>
          Latest revision ({latest.revision}): “{latest.title}” · {ISSUE_STATUS_LABELS[latest.status]} ·{' '}
          {memberNameByMembership(members, latest.assigneeId)}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={onReload}
            data-testid="cloud-issues-conflict-reload"
          >
            Reload latest
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={busy}
            onClick={onOverwrite}
            data-testid="cloud-issues-conflict-overwrite"
          >
            Overwrite with my changes
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
