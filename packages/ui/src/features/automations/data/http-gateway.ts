/** The daemon's `AutomationsGateway`. One route answers both `getRun` and `getRunTimeline`. */
import { daemonWs } from '@/lib/daemon/ws-client';
import * as api from '@/lib/api/automations';
import type { DaemonEvent } from '../contract';
import type { AutomationsGateway } from './gateway';

function isAutomationEvent(event: DaemonEvent): boolean {
  return event.type.startsWith('automation.');
}

export function createHttpGateway(): AutomationsGateway {
  return {
    previewSchedule: api.previewSchedule,
    listAutomations: api.listAutomations,
    createAutomation: api.createAutomation,
    getAutomation: api.getAutomation,
    updateAutomation: api.updateAutomation,
    deleteAutomation: api.deleteAutomation,
    setEnabled: api.setAutomationEnabled,
    registerWebhook: api.registerAutomationWebhook,

    startRun: api.startAutomationRun,
    listRuns: api.listAutomationRuns,
    getRun: async (runId) => (await api.getAutomationRun(runId)).run,
    getRunTimeline: async (runId) => (await api.getAutomationRun(runId)).timeline,
    getStepOutput: async (runId, stepRef) => (await api.getAutomationStepOutput(runId, stepRef)).output,
    cancelRun: api.cancelAutomationRun,

    getNews: api.getAutomationNews,
    markNewsSeen: api.markAutomationNewsSeen,

    listInteractions: api.listAutomationInteractions,
    respondInteraction: api.respondAutomationInteraction,

    listActions: api.listAutomationActions,

    listCredentialLabels: async () => (await api.listAutomationCredentialLabels()).labels,
    putCredential: api.putAutomationCredential,
    deleteCredential: api.deleteAutomationCredential,

    startGithubDeviceFlow: api.startGithubDeviceFlow,
    pollGithubDeviceFlow: api.pollGithubDeviceFlow,
    githubDeviceFlowStatus: api.getGithubDeviceFlowStatus,

    onEvent(listener) {
      return daemonWs.onEvent((event: DaemonEvent) => {
        if (isAutomationEvent(event)) listener(event);
      });
    },
  };
}
