import { useAui } from '@assistant-ui/react';
import { useAutomationsNav } from '../automations/data/use-automations-nav';
import { selectRunById, useAutomationsStore } from '../automations/data/use-automations-store';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useVisitSharedProject } from '../cloud/use-visit-shared-project';
import { useOpenArtifact } from '../projects/page/open-artifact';
import { useProjectSettings } from '../projects/project-settings-store';
import { sessionRef } from '../sessions/runtime/worker-sessions';
import { useOpenWorkerSession } from '../sessions/sidebar/use-open-worker-session';
import type { NeedsYouItem } from './needs-you';
import { useOpenNotice } from './use-open-notice';
import { useOpenProposal } from './use-open-proposal';

function openRun(runId: string) {
  const run = selectRunById(runId)(useAutomationsStore.getState());
  const { openDetails, openHost } = useAutomationsNav.getState();
  if (run) openDetails(run.automationId, runId);
  openHost();
}

/** Takes the person to the place where a waiting item is dealt with. */
export function useOpenNeed() {
  const aui = useAui();
  const account = useSharedWork()?.account;
  const visit = useVisitSharedProject();
  const openArtifact = useOpenArtifact();
  const openElsewhere = useOpenWorkerSession();
  const openSettings = useProjectSettings((s) => s.open);
  const openNotice = useOpenNotice();
  const openProposal = useOpenProposal();
  return (item: NeedsYouItem) => {
    switch (item.kind) {
      case 'session':
        if (item.elsewhere) return openElsewhere(sessionRef(item.elsewhere.workerId, item.session));
        return void aui.threads.switchToThread(item.session.id);
      case 'automation':
        return openRun(item.interaction.runId);
      case 'proposal':
        return openProposal(item.home);
      case 'shared':
      case 'published':
        return void openNotice(item);
      case 'ended':
        return;
      case 'review': {
        const { artifactId, version } = item.review;
        return void openArtifact({ shared: item.library.project, initialVersion: { artifactId, version } });
      }
      case 'conflict':
        return void openArtifact({
          projectId: item.own.projectId,
          draftId: item.own.draft.id,
          worker: item.own.source.workerId,
        });
      case 'assigned':
        return account && void visit(account, item.project, item.issue.id);
      case 'invitation': {
        const localId = account && boundProject(account, item.project);
        return localId ? openSettings(localId, 'members') : undefined;
      }
    }
  };
}
