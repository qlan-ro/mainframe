import { useState } from 'react';
import { useAui } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { reloadProjects } from '@/store/projects';
import { useSessionFilters, type SessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import type { ProjectGroup } from '../../projects/project-tree';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { filterNames } from './sidebar-filters';

export function LoadFailure({ projects }: { projects: boolean }) {
  const [busy, setBusy] = useState(false);
  const port = useDaemonPort();
  const { threads } = useAui();
  async function retry() {
    setBusy(true);
    try {
      if (projects) await reloadProjects(port);
      else await threads.reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col items-start gap-2 px-4 py-6 text-body text-fail">
      <span role="alert">{projects ? 'Couldn’t load your projects.' : 'Couldn’t load your sessions.'}</span>
      <Button variant="outline" className="text-foreground" data-testid="sidebar-retry" busy={busy} onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

function noMatches(filters: SessionFilters) {
  const names = filterNames(filters);
  if (names.length > 2) return 'No sessions match these filters.';
  const { statuses, selectedTags, selectedSynthetic } = filters;
  const [tag] = selectedTags;
  const [kind] = selectedSynthetic;
  const running = statuses.has('running');
  const unread = statuses.has('unread');
  const needs = statuses.has('needs-you');
  if (statuses.size === 2) return 'No sessions match ' + names.join(' or ') + '.';
  if (names.length === 1 && statuses.size)
    return running ? 'No session is running.' : unread ? 'No session is unread.' : 'No session needs you.';
  const subject = running
    ? 'No running session'
    : unread
      ? 'No unread session'
      : needs
        ? 'No session that needs you'
        : 'No session';
  if (selectedTags.size === 2) return 'No session is tagged both ' + names.join(' and ') + '.';
  if (selectedSynthetic.size === 2) return 'No session has both a PR and a worktree.';
  if (tag && kind) return 'No session tagged ' + tag + ' has ' + (kind === 'has-pr' ? 'a PR.' : 'a worktree.');
  return subject + (tag ? ' is tagged ' + tag + '.' : kind === 'has-pr' ? ' has a PR.' : ' has a worktree.');
}

export function SidebarEmpty({
  hidden,
  filtered,
  projectCount,
}: {
  hidden: ProjectGroup[];
  filtered: boolean;
  projectCount: number;
}) {
  const filters = useSessionFilters();
  const reveal = useSidebarPrefs((s) => s.setProjectsHidden);
  const matches = hidden.reduce((sum, g) => sum + g.rows.length, 0);
  const one = hidden.length === 1 ? hidden[0] : undefined;
  const allHidden = projectCount > 0 && hidden.length === projectCount;
  if (!filtered && !projectCount && !hidden.length) return null;
  const showHidden = () =>
    reveal(
      hidden.map((g) => g.id),
      false,
    );
  if (!filtered && allHidden) {
    const message = projectCount === 1 ? 'Your project is hidden.' : `All ${projectCount} projects are hidden.`;
    return <EmptyAction message={message} label="Show all" action={showHidden} />;
  }
  if (matches) {
    const message = `${matches} ${matches === 1 ? 'match' : 'matches'}, in ${one ? 'a hidden project' : 'hidden projects'}.`;
    const label = one ? 'Show ' + (one.project?.name ?? 'No project') : 'Show matching projects';
    return <EmptyAction message={message} label={label} action={showHidden} />;
  }
  if (filtered)
    return <EmptyAction message={noMatches(filters)} label="Clear filters" action={filters.clearSessionFilters} />;
  return <EmptyAction message="No sessions yet." label="Show projects" action={() => filters.setGroupBy('project')} />;
}

function EmptyAction({ message, label, action }: { message: string; label: string; action: () => void }) {
  return (
    <div
      data-testid="sidebar-sessions-empty"
      className="flex flex-col items-center gap-1 px-2 py-6 text-center text-meta text-muted-foreground [overflow-wrap:anywhere]"
    >
      <span role="status">{message}</span>
      <Button variant="link" size="xs" className="max-w-full" data-testid="sidebar-empty-action" onClick={action}>
        <FadeLabel>{label}</FadeLabel>
      </Button>
    </div>
  );
}
