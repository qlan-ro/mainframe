import { useEffect, useRef, useState } from 'react';
import type { CloudApi, CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import {
  formatCloudError,
  isRevisionConflict,
  memberNameByMembership,
  UNASSIGNED,
  type IssueStatus,
} from './cloud-errors';
import { IssueComments } from './IssueComments';
import { ConflictBanner, IssueFieldsForm } from './IssueFieldsForm';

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-testid="cloud-issues-detail-dialog">
        <DialogHeader>
          <DialogTitle>{issue ? issue.title : 'Issue'}</DialogTitle>
          <DialogDescription>
            {issue
              ? `Revision ${issue.revision} · Created by ${memberNameByMembership(members, issue.authorId)}`
              : 'Shared project issue'}
          </DialogDescription>
        </DialogHeader>
        {loadingIssue && (
          <p role="status" className="text-sm text-muted-foreground" data-testid="cloud-issues-detail-loading">
            Loading issue…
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
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function IssueDetailBody({
  api,
  project,
  issue,
  members,
  onUpdated,
  onChanged,
}: {
  api: CloudApi;
  project: CloudProject;
  issue: CloudIssue;
  members: readonly CloudMember[];
  onUpdated: (issue: CloudIssue) => void;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState(issue.title);
  const [description, setDescription] = useState(issue.description);
  const [status, setStatus] = useState<IssueStatus>(issue.status);
  const [assigneeId, setAssigneeId] = useState<string>(issue.assigneeId ?? UNASSIGNED);
  const [revision, setRevision] = useState(issue.revision);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState<CloudIssue | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  function applyServerIssue(next: CloudIssue) {
    setTitle(next.title);
    setDescription(next.description);
    setStatus(next.status);
    setAssigneeId(next.assigneeId ?? UNASSIGNED);
    setRevision(next.revision);
    setConflict(null);
    setSaveError('');
    onUpdated(next);
  }

  async function handleConflict(err: unknown) {
    try {
      const latest = await api.issue(project.id, issue.id);
      if (!mountedRef.current) return;
      setConflict(latest);
      onUpdated(latest);
      onChanged();
    } catch {
      if (mountedRef.current) {
        setSaveError(formatCloudError(err, 'This issue changed. Reload it and try again.'));
      }
    }
  }

  async function saveWithRevision(targetRevision: number) {
    const trimmed = title.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const updated = await api.updateIssue(project.id, issue.id, {
        title: trimmed,
        description,
        status,
        assigneeId: assigneeId === UNASSIGNED ? null : assigneeId,
        revision: targetRevision,
      });
      if (!mountedRef.current) return;
      applyServerIssue(updated);
      onChanged();
    } catch (err) {
      if (!mountedRef.current) return;
      if (isRevisionConflict(err)) {
        await handleConflict(err);
      } else {
        setSaveError(formatCloudError(err, 'Couldn’t save changes. Try again.'));
      }
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      {conflict && (
        <ConflictBanner
          latest={conflict}
          members={members}
          busy={saving}
          onReload={() => applyServerIssue(conflict)}
          onOverwrite={() => void saveWithRevision(conflict.revision)}
        />
      )}
      <IssueFieldsForm
        title={title}
        description={description}
        status={status}
        assigneeId={assigneeId}
        members={members}
        saving={saving}
        saveError={saveError}
        onTitleChange={setTitle}
        onDescriptionChange={setDescription}
        onStatusChange={setStatus}
        onAssigneeChange={setAssigneeId}
        onSave={() => void saveWithRevision(revision)}
      />
      <Separator />
      <IssueComments
        api={api}
        projectId={project.id}
        issueId={issue.id}
        revision={revision}
        members={members}
        onChanged={onChanged}
      />
    </div>
  );
}
