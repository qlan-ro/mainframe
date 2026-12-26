import { useEffect, useState, type ReactNode } from 'react';
import type { CloudApi, CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { rememberMembers } from '../cloud/known';
import { transientCloudFailure } from '../cloud/transient';
import { formatCloudError } from './cloud-errors';
import { IssueCreateDialog } from './IssueCreateDialog';
import { IssueDetailDialog } from './IssueDetailDialog';

export interface ProjectIssuesProps {
  api: CloudApi;
  project: CloudProject;
  issues: CloudIssue[];
  onChanged: () => void;
  openIssueId?: string;
  onIssueClose?: () => void;
  /** The list, wherever the page puts it. The dialogs it opens live here. */
  children?: (list: { members: CloudMember[]; open: (issueId: string) => void; create: () => void }) => ReactNode;
}

export function ProjectIssues(props: ProjectIssuesProps) {
  const scopeKey = `${props.project.id}:${props.project.membershipId}`;
  return <ProjectIssuesScoped key={scopeKey} {...props} />;
}

interface FetchedResult {
  id: string;
  issue: CloudIssue | null;
  error: string;
}

function ProjectIssuesScoped({
  api,
  project,
  issues,
  onChanged,
  openIssueId,
  onIssueClose,
  children,
}: ProjectIssuesProps) {
  const [members, setMembers] = useState<CloudMember[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [selection, setSelection] = useState<{ openProp?: string; id: string | null }>({
    openProp: openIssueId,
    id: openIssueId ?? null,
  });
  const [fetched, setFetched] = useState<FetchedResult | null>(null);

  const selectedId = selection.openProp === openIssueId ? selection.id : (openIssueId ?? null);

  useEffect(() => {
    let active = true;
    void api.members(project.id).then(
      (list) => {
        if (!active) return;
        setMembers(list);
        rememberMembers(project.membershipId, list);
      },
      (error) => {
        if (active && !transientCloudFailure(error)) setMembers([]);
      },
    );
    return () => {
      active = false;
    };
  }, [api, project.id, project.membershipId, createOpen, selectedId]);

  const listedIssue = selectedId ? (issues.find((item) => item.id === selectedId) ?? null) : null;
  const fetchedForSelected = selectedId && fetched?.id === selectedId ? fetched : null;
  const activeIssue = listedIssue ?? fetchedForSelected?.issue ?? null;
  const loadingIssue = Boolean(selectedId && !listedIssue && !fetchedForSelected);
  const loadError = !listedIssue ? (fetchedForSelected?.error ?? '') : '';

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!selectedId || listedIssue) return;
    let active = true;
    void api.issue(project.id, selectedId).then(
      (found) => {
        if (active) setFetched({ id: selectedId, issue: found, error: '' });
      },
      (err) => {
        if (active)
          setFetched({ id: selectedId, issue: null, error: formatCloudError(err, 'This task is unavailable.') });
      },
    );
    return () => {
      active = false;
    };
  }, [api, project.id, selectedId, listedIssue, attempt]);

  function open(id: string) {
    setSelection({ openProp: openIssueId, id });
    setFetched(null);
  }

  return (
    <>
      {children?.({ members, open, create: () => setCreateOpen(true) })}
      <IssueCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        api={api}
        project={project}
        members={members}
        onCreated={(created) => {
          setFetched({ id: created.id, issue: created, error: '' });
          onChanged();
        }}
      />

      <IssueDetailDialog
        open={selectedId !== null}
        onOpenChange={(next) => {
          if (!next) {
            onIssueClose?.();
            setSelection({ openProp: onIssueClose ? undefined : openIssueId, id: null });
            setFetched(null);
          }
        }}
        api={api}
        project={project}
        issue={activeIssue}
        loadingIssue={loadingIssue}
        loadError={loadError}
        onRetryLoad={() => {
          setFetched(null);
          setAttempt((n) => n + 1);
        }}
        members={members}
        onUpdated={(updated) => setFetched({ id: updated.id, issue: updated, error: '' })}
        onChanged={onChanged}
      />
    </>
  );
}
