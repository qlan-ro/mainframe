import { createAutomationsApi } from '@qlan-ro/mainframe-client-core/api/automations';
import * as http from './http';
export type {
  AutomationRunDetail,
  GithubDeviceStart,
  GithubDevicePollStatus,
  GithubDevicePollResult,
} from '@qlan-ro/mainframe-client-core/api/automations';

export const {
  previewSchedule,
  listAutomations,
  createAutomation,
  getAutomation,
  updateAutomation,
  deleteAutomation,
  setAutomationEnabled,
  registerAutomationWebhook,
  startAutomationRun,
  listAutomationRuns,
  getAutomationRun,
  getAutomationStepOutput,
  cancelAutomationRun,
  getAutomationNews,
  markAutomationNewsSeen,
  listAutomationInteractions,
  respondAutomationInteraction,
  listAutomationActions,
  listAutomationCredentialLabels,
  getAutomationCredential,
  putAutomationCredential,
  deleteAutomationCredential,
  startGithubDeviceFlow,
  pollGithubDeviceFlow,
  getGithubDeviceFlowStatus,
} = createAutomationsApi(http);
