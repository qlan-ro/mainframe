import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
import type { CloudApi, CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { CloudAway } from '../cloud/CloudAway';
import { useDiscardGuard } from '../shared/use-discard-guard';
import { IssueSession } from '../tasks/shared/IssueSession';
import { formatShortDate, nameOrYou } from './cloud-errors';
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
        {!issue && (
          <DialogHeader className="pr-8">
            <DialogTitle>Shared task</DialogTitle>
            <DialogDescription>In {project.name}</DialogDescription>
          </DialogHeader>
        )}
        <CloudAway />
        {loadingIssue && (
          <div data-testid="cloud-issues-detail-loading">
            <StateRow state="loading" message="Loading task…" />
          </div>
        )}
        {loadError && (
          <div data-testid="cloud-issues-detail-error">
            <FieldMessage error={loadError} />
          </div>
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
            close={leave}
            commentPending={comment.changed || comment.saving}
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
  close,
  commentPending,
  reportFields,
  reportComment,
  ...props
}: Pick<IssueDetailDialogProps, 'api' | 'project' | 'members' | 'onUpdated' | 'onChanged'> & {
  issue: CloudIssue;
  close: () => void;
  commentPending: boolean;
  reportFields: (unsent: Unsent) => void;
  reportComment: (unsent: Unsent) => void;
}) {
  const { api, project, issue, onChanged } = props;
  const edit = useIssueEdit(props);
  const { fields, change, conflict, saving, revision } = edit;
  useReportUnsent(edit, reportFields);
  return (
    <div className="grid gap-4">
      <IssueFieldsForm
        {...fields}
        byline={`${project.name} · ${formatShortDate(issue.createdAt)} · ${nameOrYou(members, issue.authorId, project.membershipId)}`}
        changed={edit.changed && !conflict}
        onCancel={() => edit.apply(edit.base)}
        members={members}
        self={project.membershipId}
        saving={saving || !!conflict}
        notes={edit.notes}
        saveError={edit.error}
        onTitleChange={(title) => change({ title })}
        onDescriptionChange={(description) => change({ description })}
        onStatusChange={(status) => void edit.save({ ...fields, status })}
        onAssigneeChange={(assigneeId) => void edit.save({ ...fields, assigneeId })}
        onSave={() => void edit.save()}
      />
      {conflict && (
        <ConflictBanner
          key={conflict.keys[0]}
          latest={conflict.latest}
          field={conflict.keys[0]!}
          members={members}
          self={project.membershipId}
          busy={saving}
          onReload={() => edit.resolve(false)}
          onOverwrite={() => edit.resolve(true)}
        />
      )}
      {!commentPending && !edit.changed && !saving && (
        <div className="flex flex-wrap justify-end gap-2">
          <IssueSession project={project} issue={edit.base} close={close} />
        </div>
      )}
      <Separator />
      <IssueComments
        api={api}
        projectId={project.id}
        issueId={issue.id}
        revision={revision}
        members={members}
        self={project.membershipId}
        onChanged={onChanged}
        reportUnsent={reportComment}
      />
    </div>
  );
}
