import { AlertTriangleIcon } from 'lucide-react';
import type { CloudIssue, CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ISSUE_STATUS_LABELS, nameOrYou } from './cloud-errors';
import type { IssueFields } from './use-issue-edit';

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
        : latest[field];
  return (
    <Alert
      data-testid="cloud-issues-conflict"
      className="border-warning-border bg-warning-surface [&>svg]:text-warning"
    >
      <AlertTriangleIcon />
      <AlertTitle className="line-clamp-none">
        A teammate changed the {field === 'assigneeId' ? 'assignee' : field} too
      </AlertTitle>
      <AlertDescription className="grid gap-2 text-foreground">
        <p className="whitespace-pre-wrap wrap-anywhere">
          {value ? `Theirs: “${value}”` : 'Theirs has no description.'}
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
