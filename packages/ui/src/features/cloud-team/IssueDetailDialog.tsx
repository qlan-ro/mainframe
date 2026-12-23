import { useState } from 'react';
import type { CloudApi, CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { CloudAway } from '../cloud/CloudAway';
import { useDiscardGuard } from '../shared/use-discard-guard';
import { memberNameByMembership } from './cloud-errors';
import { IssueComments } from './IssueComments';
import { ConflictBanner, IssueFieldsForm } from './IssueFieldsForm';
import { NOTHING_UNSENT, useReportUnsent, type Unsent } from './unsent';
import { useIssueEdit } from './use-issue-edit';

interface IssueDetailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: CloudApi;
  project: CloudProject;
  issue: CloudIssue | null;
  loadingIssue: boolean;
  loadError: string;
  members: readonly CloudMember[];
  onUpdated: (issue: CloudIssue) => void;
  onChanged: () => void;
}

export function IssueDetailDialog({
  open,
  onOpenChange,
  api,
  project,
  issue,
  loadingIssue,
  loadError,
  members,
  onUpdated,
  onChanged,
}: IssueDetailDialogProps) {
  const [fields, reportFields] = useState(NOTHING_UNSENT);
  const [comment, reportComment] = useState(NOTHING_UNSENT);
  const { leave, keepOpen } = useDiscardGuard({
    changed: fields.changed || comment.changed,
    saving: fields.saving || comment.saving,
    body: [
      comment.changed && 'Your comment is not posted.',
      fields.changed && 'Your changes to this task are not saved.',
    ]
      .filter(Boolean)
      .join(' '),
    onClose: () => onOpenChange(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : leave())}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
        data-testid="cloud-issues-detail-dialog"
        onInteractOutside={keepOpen}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="wrap-anywhere">{issue ? issue.title : 'Task'}</DialogTitle>
          <DialogDescription>
            {issue ? `Created by ${memberNameByMembership(members, issue.authorId)}` : 'Shared task'}
          </DialogDescription>
        </DialogHeader>
        <CloudAway />
        {loadingIssue && (
          <p role="status" className="text-sm text-muted-foreground" data-testid="cloud-issues-detail-loading">
            Loading task…
          </p>
        )}
        {loadError && (
          <p role="alert" className="text-sm text-fail" data-testid="cloud-issues-detail-error">
            {loadError}
          </p>
        )}
        {issue && (
          <IssueDetailBody
            key={`${project.id}:${project.membershipId}:${issue.id}`}
            api={api}
            project={project}
            issue={issue}
            members={members}
            onUpdated={onUpdated}
            onChanged={onChanged}
            reportFields={reportFields}
            reportComment={reportComment}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function IssueDetailBody({
  members,
  reportFields,
  reportComment,
  ...props
}: Pick<IssueDetailDialogProps, 'api' | 'project' | 'members' | 'onUpdated' | 'onChanged'> & {
  issue: CloudIssue;
  reportFields: (unsent: Unsent) => void;
  reportComment: (unsent: Unsent) => void;
}) {
  const { api, project, issue, onChanged } = props;
  const edit = useIssueEdit(props);
  const { fields, change, conflict, saving, revision } = edit;
  useReportUnsent(edit, reportFields);
  return (
    <div className="grid gap-4">
      {conflict && (
        <ConflictBanner
          latest={conflict}
          members={members}
          busy={saving}
          onReload={() => edit.apply(conflict)}
          onOverwrite={() => void edit.save(conflict.revision)}
        />
      )}
      <IssueFieldsForm
        {...fields}
        members={members}
        saving={saving}
        saveError={edit.error}
        onTitleChange={(title) => change({ title })}
        onDescriptionChange={(description) => change({ description })}
        onStatusChange={(status) => change({ status })}
        onAssigneeChange={(assigneeId) => change({ assigneeId })}
        onSave={() => void edit.save()}
      />
      <Separator />
      <IssueComments
        api={api}
        projectId={project.id}
        issueId={issue.id}
        revision={revision}
        members={members}
        onChanged={onChanged}
        reportUnsent={reportComment}
      />
    </div>
  );
}
