import { useCallback } from 'react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { shareScope } from '../../branch-view/scope';
import { refreshShares, useProjectShares } from '../../branch-view/shares';
import { hasLocalBinding, refreshCloud, type useSharedWork } from '../../cloud/workspace';
import { neededIn } from '../../needs-you/needs-you';
import { useNeedsYou } from '../../needs-you/use-needs-you';
import { useNews } from '../../needs-you/use-news';
import { useRunProject } from '../../needs-you/use-run-project';
import { useSentInvitations } from '../../needs-you/use-sent-invitations';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';
import { useListedSessions } from '../consults/consult-chats';
import { projectActivity } from './activity';
import { artifactEntries } from './artifact-entries';
import { useOwnDrafts } from './drafts';
import { useSharedLibraries } from './shared-library';
import { useAfterRun } from './use-after-run';
import { useIssueComments } from './use-issue-comments';
import { useProjectTodos } from './use-project-todos';

type Work = ReturnType<typeof useSharedWork>;

/** What waits for the person here, besides the page's own conversation. */
function useProjectNeeds(projectId: string, work: Work, conversation: string) {
  const all = useNeedsYou();
  const runProject = useRunProject(all);
  const sent = useSentInvitations(work?.account, work?.project);
  const here = neededIn(all, projectId, work?.project?.id, runProject);
  const elsewhere = here.filter((i) => i.kind !== 'session' || (i.session.remoteId ?? i.session.id) !== conversation);
  return { needs: [...elsewhere, ...sent], asksBeside: elsewhere.length < here.length };
}

function useProjectSessions(projectId: string, { bots }: BotDirectory) {
  return useListedSessions(useThreadItems()).filter(
    ({ id, remoteId, custom }) =>
      custom.projectId === projectId && !bots.some((bot) => bot.chatId === (remoteId ?? id)),
  );
}

function useProjectLibrary(projectId: string, work: Work) {
  const { libraries, loading, failed, reload } = useSharedLibraries();
  const drafts = useOwnDrafts([projectId]);
  const library = libraries.find((l) => l.project.id === work?.project?.id);
  const reloadDrafts = drafts.reload;
  return {
    library,
    entries: artifactEntries(library ? [library] : [], drafts.drafts),
    loading: drafts.loading || (!!work?.project && !library && loading),
    failed: drafts.failed || (!!work?.project && !library && failed),
    reload: useCallback(() => {
      reload();
      reloadDrafts();
    }, [reload, reloadDrafts]),
  };
}

/** Whether the shared half of a project is on its way or missing. A private project has none. */
function sharedHalf(projectId: string, work: Work) {
  const missing = !!work && !work.snapshot && hasLocalBinding(projectId);
  return { loading: missing && !work.failed, failed: missing && work.failed };
}

/** Everything a project's Overview lists. */
export function useProjectPage(projectId: string, work: Work, directory: BotDirectory, conversation: string) {
  const project = work?.project;
  const issues = work?.snapshot?.issues.filter((i) => i.projectId === project?.id);
  const { needs, asksBeside } = useProjectNeeds(projectId, work, conversation);
  const news = useNews().filter((n) => n.kind !== 'ended' && n.project.id === project?.id);
  const sessions = useProjectSessions(projectId, directory);
  const artifacts = useProjectLibrary(projectId, work);
  const todos = useProjectTodos(projectId);
  const comments = useIssueComments(work?.account, project, issues);
  const { library, reload: reloadArtifacts } = artifacts;
  const { reload: reloadTodos } = todos;
  const reload = useCallback(() => {
    reloadArtifacts();
    reloadTodos();
  }, [reloadArtifacts, reloadTodos]);
  useAfterRun(reload);
  const shared = sharedHalf(projectId, work);
  const withShared = <T extends { loading: boolean; failed: boolean }>(own: T) => ({
    ...own,
    loading: own.loading || shared.loading,
    failed: own.failed || shared.failed,
    reload: () => {
      reload();
      if (shared.failed) void refreshCloud();
    },
  });
  const scope = shareScope(projectId, work);
  const sharing = useProjectShares(scope);
  const shareFailure =
    scope && sharing.status === 'failed'
      ? {
          reason: sharing.error,
          retry: async () => {
            await refreshShares(scope).catch(() => undefined);
          },
        }
      : undefined;
  const activity = projectActivity({ project, issues, comments, library });
  return {
    sessions,
    needs,
    asksBeside,
    news,
    shareFailure,
    todos: withShared(todos),
    issues,
    artifacts: withShared(artifacts),
    activity,
  };
}
