import { FieldMessage } from '@/components/ui/field-feedback';
import type { IssueFields } from './use-issue-edit';
import { useState } from 'react';
import { DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { AlertTriangleIcon, Pencil } from 'lucide-react';
import type { CloudIssue, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ISSUE_STATUS_LABELS, memberLabel, nameOrYou, UNASSIGNED, type IssueStatus } from './cloud-errors';

export function IssueFieldsForm({
  byline,
  notes,
  title,
  description,
  status,
  assigneeId,
  members,
  self,
  saving,
  saveError,
  onTitleChange,
  onDescriptionChange,
  onStatusChange,
  onAssigneeChange,
  changed,
  onCancel,
  onSave,
}: {
  byline: string;
  notes: (keyof IssueFields)[];
  title: string;
  description: string;
  status: IssueStatus;
  assigneeId: string;
  members: readonly CloudMember[];
  /** The reader's own membership. */
  self: string;
  saving: boolean;
  saveError: string;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onStatusChange: (value: IssueStatus) => void;
  onAssigneeChange: (value: string) => void;
  changed: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  const note = (field: keyof IssueFields) =>
    notes.includes(field) && (
      <p role="status" className="text-xs text-muted-foreground">
        A teammate changed this.
      </p>
    );
  const [editing, setEditing] = useState<'title' | 'description'>();
  const hasCurrentAssignee = assigneeId === UNASSIGNED || members.some((m) => m.membershipId === assigneeId);
  return (
    <div className="grid gap-3">
      {(['title', 'description'] as const).map((key) => {
        const value = key === 'title' ? title : description;
        const Field = key === 'title' ? Input : Textarea;
        const change = key === 'title' ? onTitleChange : onDescriptionChange;
        const field =
          editing === key ? (
            <Field
              key={key}
              autoFocus
              aria-label={key}
              value={value}
              disabled={saving}
              data-testid={'cloud-issues-edit-' + key}
              onChange={(e) => change(e.target.value)}
            />
          ) : (
            <button
              key={key}
              data-testid={'cloud-issues-read-' + key}
              disabled={saving}
              className="group w-full text-left whitespace-pre-wrap wrap-anywhere rounded hover:bg-muted focus-visible:focus-line"
              onClick={() => setEditing(key)}
            >
              {value || (key === 'title' ? 'Add title' : 'Add description')}{' '}
              <Pencil
                aria-hidden
                className="inline size-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              />
            </button>
          );
        return key === 'title' ? (
          <DialogHeader className="pr-8" key={key}>
            <DialogTitle>{field}</DialogTitle>
            <DialogDescription className="wrap-anywhere">{byline}</DialogDescription>
            {note(key)}
          </DialogHeader>
        ) : (
          <div key={key} className="text-sm">
            {field}
            {note(key)}
          </div>
        );
      })}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="cloud-issues-edit-status">Status</Label>
          <Select value={status} disabled={saving || changed} onValueChange={(v) => onStatusChange(v as IssueStatus)}>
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
          {note('status')}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="cloud-issues-edit-assignee">Assignee</Label>
          <Select value={assigneeId} disabled={saving || changed} onValueChange={onAssigneeChange}>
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
                  {memberLabel(member, self)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {note('assigneeId')}
        </div>
      </div>
      {saveError && (
        <div data-testid="cloud-issues-edit-error">
          <FieldMessage error={saveError} />
        </div>
      )}
      {(changed || editing) && (
        <div className="flex justify-end gap-2">
          <Button
            data-testid="cloud-issues-edit-cancel"
            variant="outline"
            disabled={saving}
            onClick={() => {
              onCancel();
              setEditing(undefined);
            }}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            busy={saving}
            disabledReason={!changed ? 'Nothing changed' : title.trim() ? undefined : 'The task needs a title'}
            onClick={() => {
              onSave();
              setEditing(undefined);
            }}
            data-testid="cloud-issues-edit-save"
          >
            {saveError ? 'Try again' : 'Save changes'}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ConflictBanner({
  latest,
  field,
  members,
  self,
  busy,
  onReload,
  onOverwrite,
}: {
  latest: CloudIssue;
  field: keyof IssueFields;
  members: readonly CloudMember[];
  self: string;
  busy: boolean;
  onReload: () => void;
  onOverwrite: () => void;
}) {
  const value =
    field === 'assigneeId'
      ? nameOrYou(members, latest.assigneeId, self)
      : field === 'status'
        ? ISSUE_STATUS_LABELS[latest.status]
        : latest[field] || 'No description';
  return (
    <Alert data-testid="cloud-issues-conflict">
      <AlertTriangleIcon />
      <AlertTitle className="line-clamp-none">
        A teammate changed the {field === 'assigneeId' ? 'assignee' : field} too
      </AlertTitle>
      <AlertDescription className="grid gap-2">
        <p className="whitespace-pre-wrap wrap-anywhere">
          <strong>Theirs</strong> {value}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            autoFocus
            onClick={onReload}
            data-testid="cloud-issues-conflict-reload"
          >
            Use theirs
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={busy}
            onClick={onOverwrite}
            data-testid="cloud-issues-conflict-overwrite"
          >
            Keep mine
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
