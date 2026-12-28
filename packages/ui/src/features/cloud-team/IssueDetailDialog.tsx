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
import { ConflictBanner } from './ConflictBanner';
import { IssueFieldsForm } from './IssueFieldsForm';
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
  onRetryLoad: () => void;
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
  onRetryLoad,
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
            <StateRow
              state="loading"
              message="Loading task…"
              onRetry={onRetryLoad}
              testId="cloud-issues-detail-retry"
            />
          </div>
        )}
        {loadError && (
          <div data-testid="cloud-issues-detail-error">
            <StateRow
              state="failed"
              message="Couldn’t load the task"
              reason={loadError}
              onRetry={onRetryLoad}
              testId="cloud-issues-detail-retry"
            />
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
  reportFields,
  reportComment,
  ...props
}: Pick<IssueDetailDialogProps, 'api' | 'project' | 'members' | 'onUpdated' | 'onChanged'> & {
  issue: CloudIssue;
  close: () => void;
  reportFields: (unsent: Unsent) => void;
  reportComment: (unsent: Unsent) => void;
}) {
  const { api, project, issue, onChanged } = props;
  const edit = useIssueEdit(props);
  const { fields, change, conflict, saving, revision } = edit;
  const author = nameOrYou(members, issue.authorId, project.membershipId);
  useReportUnsent(edit, reportFields);
  return (
    <div className="grid gap-4">
      <IssueFieldsForm
        {...fields}
        byline={`Shared task in ${project.name} · Created by ${author === 'You' ? 'you' : author}, ${formatShortDate(issue.createdAt)}`}
        changed={edit.changed && !conflict}
        onCancel={() => edit.apply(edit.base)}
        members={members}
        self={project.membershipId}
        saving={saving || !!conflict}
        notes={edit.notes}
        saveError={edit.error}
        pickError={edit.pickError}
        onTextChange={(field, value) => change({ [field]: value })}
        onPick={edit.pick}
        onSave={() => edit.save()}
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
      {(!edit.changed || saving) && <IssueSession project={project} issue={edit.base} close={close} />}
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
