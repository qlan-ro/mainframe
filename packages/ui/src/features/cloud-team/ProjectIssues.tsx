import { useEffect, useState } from 'react';
import { CheckCircle2Icon, CircleDashedIcon, CircleDotIcon, PlusIcon } from 'lucide-react';
import type { CloudApi, CloudIssue, CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Button } from '@/components/ui/button';
import { rememberMembers } from '../cloud/known';
import { OverviewCard } from '../projects/OverviewCard';
import { formatCloudError, ISSUE_STATUS_LABELS, memberNameByMembership } from './cloud-errors';
import { IssueCreateDialog } from './IssueCreateDialog';
import { IssueDetailDialog } from './IssueDetailDialog';

export interface ProjectIssuesProps {
  api: CloudApi;
  project: CloudProject;
  issues: CloudIssue[];
  onChanged: () => void;
  openIssueId?: string;
  onIssueClose?: () => void;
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

function ProjectIssuesScoped({ api, project, issues, onChanged, openIssueId, onIssueClose }: ProjectIssuesProps) {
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
      () => {
        if (active) setMembers([]);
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

  useEffect(() => {
    if (!selectedId || listedIssue) return;
    let active = true;
    void api.issue(project.id, selectedId).then(
      (found) => {
        if (active) setFetched({ id: selectedId, issue: found, error: '' });
      },
      (err) => {
        if (active)
          setFetched({ id: selectedId, issue: null, error: formatCloudError(err, 'This issue is unavailable.') });
      },
    );
    return () => {
      active = false;
    };
  }, [api, project.id, selectedId, listedIssue]);

  const addButton = (
    <Button
      type="button"
      aria-label="New issue"
      data-testid="cloud-issues-new"
      variant="ghost"
      size="icon-xs"
      onClick={() => setCreateOpen(true)}
    >
      <PlusIcon />
    </Button>
  );

  return (
    <div data-testid="cloud-issues-card">
      <OverviewCard title="Issues" action={addButton}>
        {issues.length === 0 ? (
          <p className="p-1 text-sm text-muted-foreground" data-testid="cloud-issues-empty">
            No shared issues yet.
          </p>
        ) : (
          issues.map((issue) => (
            <Button
              key={issue.id}
              type="button"
              variant="ghost"
              size="sm"
              className="justify-start gap-2 px-1 font-normal"
              data-testid={`cloud-issues-row-${issue.id}`}
              onClick={() => {
                setSelection({ openProp: openIssueId, id: issue.id });
                setFetched(null);
              }}
            >
              <IssueStatusIcon status={issue.status} />
              <span className="min-w-0 flex-1 truncate text-left">{issue.title}</span>
              <span className="shrink-0 text-meta text-muted-foreground">
                {issue.assigneeId
                  ? memberNameByMembership(members, issue.assigneeId)
                  : ISSUE_STATUS_LABELS[issue.status]}
              </span>
            </Button>
          ))
        )}
      </OverviewCard>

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
            setSelection({ openProp: openIssueId, id: null });
            setFetched(null);
          }
        }}
        api={api}
        project={project}
        issue={activeIssue}
        loadingIssue={loadingIssue}
        loadError={loadError}
        members={members}
        onUpdated={(updated) => setFetched({ id: updated.id, issue: updated, error: '' })}
        onChanged={onChanged}
      />
    </div>
  );
}

function IssueStatusIcon({ status }: { status: CloudIssue['status'] }) {
  if (status === 'done') {
    return <CheckCircle2Icon className="size-3.5 shrink-0 text-success" aria-hidden="true" />;
  }
  if (status === 'in_progress') {
    return <CircleDotIcon className="size-3.5 shrink-0 text-live" aria-hidden="true" />;
  }
  return <CircleDashedIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
}
