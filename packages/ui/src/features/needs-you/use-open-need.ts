import type { CredentialRequest } from '@qlan-ro/mainframe-types';
import { openSessionById } from '@/lib/session-nav';
import { workerInSentence } from '@/lib/daemon/local-target';
import { useAui } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useAutomationsNav } from '../automations/data/use-automations-nav';
import { selectRunById, useAutomationsStore } from '../automations/data/use-automations-store';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useVisitSharedProject } from '../cloud/use-visit-shared-project';
import { reviewRequest } from '../credentials/review-request';
import { openSettings } from '../settings/open-settings';
import { useOpenArtifact } from '../projects/page/open-artifact';
import { workerLabel } from '../projects/placement/worker-client';
import { useOpenSettingsHere } from '../projects/open-settings-here';
import { openTakenOver, openTakeOver } from '../session-moves/hand-off-request';
import { takeTurn } from '../sessions/navigation-turn';
import { onlineSession, sessionRef } from '../sessions/runtime/worker-sessions';
import { useOpenWorkerSession } from '../sessions/sidebar/use-open-worker-session';
import { openBotChat } from '../shared-bots/listed-chats';
import type { NeedsYouItem } from './needs-you';
import { useOpenProposal } from './use-open-proposal';

function openRun(runId: string) {
  const run = selectRunById(runId)(useAutomationsStore.getState());
  const { openDetails, openHost } = useAutomationsNav.getState();
  if (run) openDetails(run.automationId, runId);
  openHost();
}

function openHere(aui: ReturnType<typeof useAui>, chatId: string) {
  takeTurn();
  aui.threads.switchToThread(chatId);
}

/** Where a request that another computer approves comes from. */
function openAsker(aui: ReturnType<typeof useAui>, { grant }: CredentialRequest) {
  if (grant?.chatId) return openHere(aui, grant.chatId);
  takeTurn();
  openSettings('credentials');
}

/** Opens a chat known by its ID only, on whichever worker has it. */
function useOpenChatOn() {
  const aui = useAui();
  const openElsewhere = useOpenWorkerSession();
  return (workerId: string, chatId: string) => {
    if (workerId === getActiveDaemon().id) return openHere(aui, chatId);
    const session = onlineSession(workerId, chatId);
    if (session) return openElsewhere(session);
    mfToast.error('Couldn’t open session', {
      description: `It isn’t listed on ${workerInSentence(workerLabel(workerId))} right now.`,
    });
  };
}

/** Takes the person to the place where a waiting item is dealt with. */
export function useOpenNeed() {
  const aui = useAui();
  const account = useSharedWork()?.account;
  const visit = useVisitSharedProject();
  const openArtifact = useOpenArtifact();
  const openElsewhere = useOpenWorkerSession();
  const openChatOn = useOpenChatOn();
  const openProjectSettings = useOpenSettingsHere();
  const openProposal = useOpenProposal();
  return (item: NeedsYouItem) => {
    switch (item.kind) {
      case 'session':
        if (item.elsewhere) return openElsewhere(sessionRef(item.elsewhere.workerId, item.session));
        return openHere(aui, item.session.id);
      case 'bot':
        return openBotChat(item.localId, item.entry, true);
      case 'automation':
        return openRun(item.interaction.runId);
      case 'agent':
        return openSessionById(item.chatId);
      case 'proposal':
        return openProposal(item.home);
      case 'credential':
        return item.approveOn ? openAsker(aui, item.request) : void reviewRequest(item.id);
      case 'review': {
        const { artifactId, version } = item.review;
        return void openArtifact({ shared: item.library.project, initialVersion: { artifactId, version } });
      }
      case 'offer':
        return openTakeOver(item.offer);
      case 'taken':
        return openTakenOver(item.held);
      case 'device':
      case 'held':
        return openChatOn(item.workerId, item.chatId);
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
        return localId ? void openProjectSettings(localId, 'members') : undefined;
      }
    }
  };
}
