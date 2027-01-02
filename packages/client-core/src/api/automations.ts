/**
 * Automations v2 REST client (contract §4). Unlike older `lib/api` modules,
 * these calls take no `port` — the automations feature was built daemon-
 * target-agnostic from Phase 0 (`AutomationsGateway` has no port param,
 * `AutomationsHost` mounts with no port prop); `apiBase()` already resolves
 * the active daemon target on its own (`lib/api/http.ts`).
 *
 * `POST /api/automation-webhooks/:hookId` (webhook ingress) is intentionally
 * absent — contract §4 marks it daemon-only, never a UI caller.
 */
import type {
  ActionCatalogEntry,
  AutomationCreateInput,
  AutomationUpdateInput,
  AutomationInteractionSummary,
  AutomationNewsAnswer,
  AutomationRunSummary,
  AutomationSummary,
  AutomationTimelineEntry,
  SchedulePattern,
  WebhookRegistration,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export interface AutomationRunDetail {
  run: AutomationRunSummary;
  timeline: AutomationTimelineEntry[];
}
export interface GithubDeviceStart {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  interval: number;
  expiresIn: number;
}
export type GithubDevicePollStatus = 'pending' | 'slow_down' | 'expired' | 'denied' | 'connected' | 'error';
export interface GithubDevicePollResult {
  status: GithubDevicePollStatus;
  interval?: number;
  message?: string;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createAutomationsApi(http: Http) {
  const b = () => `${http.apiBase()}/api`;

  return { ...automationSettings(http, b), ...automationRuns(http, b), ...automationCredentials(http, b) };
}

function automationSettings(http: Http, b: () => string) {
  const listAutomations = (projectId?: string | null): Promise<AutomationSummary[]> =>
    http.request(
      'GET',
      projectId ? `${b()}/automations?projectId=${encodeURIComponent(projectId)}` : `${b()}/automations`,
    );

  const createAutomation = (input: AutomationCreateInput): Promise<AutomationSummary> =>
    http.request('POST', `${b()}/automations`, input);

  const getAutomation = (id: string): Promise<AutomationSummary> =>
    http.request('GET', `${b()}/automations/${encodeURIComponent(id)}`);

  const updateAutomation = (id: string, input: AutomationUpdateInput): Promise<AutomationSummary> =>
    http.request('PUT', `${b()}/automations/${encodeURIComponent(id)}`, input);

  const deleteAutomation = (id: string): Promise<void> =>
    http.requestEmpty('DELETE', `${b()}/automations/${encodeURIComponent(id)}`);

  const setAutomationEnabled = (id: string, enabled: boolean): Promise<AutomationSummary> =>
    http.request('PATCH', `${b()}/automations/${encodeURIComponent(id)}/enabled`, { enabled });

  /** Arms a webhook trigger's hook server-side (idempotent) and returns the ingest URL the daemon will accept. */
  const registerAutomationWebhook = (id: string, triggerId: string): Promise<WebhookRegistration> =>
    http.request(
      'POST',
      `${b()}/automations/${encodeURIComponent(id)}/webhooks/${encodeURIComponent(triggerId)}/register`,
    );

  return {
    previewSchedule: (pattern: SchedulePattern) =>
      http.request<{ nextRuns: number[] }>('POST', `${b()}/automation-schedule/preview`, pattern),
    listAutomations,
    createAutomation,
    getAutomation,
    updateAutomation,
    deleteAutomation,
    setAutomationEnabled,
    registerAutomationWebhook,
  };
}

function automationRuns(http: Http, b: () => string) {
  const startAutomationRun = (id: string): Promise<AutomationRunSummary> =>
    http.request('POST', `${b()}/automations/${encodeURIComponent(id)}/runs`);

  const listAutomationRuns = (id: string): Promise<AutomationRunSummary[]> =>
    http.request('GET', `${b()}/automations/${encodeURIComponent(id)}/runs`);

  /** GET /api/automation-runs/:id returns `{run, timeline}` together — the gateway's split getRun/getRunTimeline both call this and pick a field. */
  const getAutomationRun = (runId: string): Promise<AutomationRunDetail> =>
    http.request('GET', `${b()}/automation-runs/${encodeURIComponent(runId)}`);

  /** One step's whole result as JSON, for one the timeline left out for its length. The daemon refuses the largest with a 413. */
  const getAutomationStepOutput = (runId: string, stepRef: string): Promise<{ output: string }> =>
    http.request(
      'GET',
      `${b()}/automation-runs/${encodeURIComponent(runId)}/output?step=${encodeURIComponent(stepRef)}`,
    );

  const cancelAutomationRun = (runId: string): Promise<void> =>
    http.requestEmpty('POST', `${b()}/automation-runs/${encodeURIComponent(runId)}/cancel`);

  const getAutomationNews = (): Promise<AutomationNewsAnswer> => http.request('GET', `${b()}/automation-news`);

  const markAutomationNewsSeen = (id: string): Promise<void> =>
    http.requestEmpty('POST', `${b()}/automations/${encodeURIComponent(id)}/news-seen`);

  const listAutomationInteractions = (): Promise<AutomationInteractionSummary[]> =>
    http.request('GET', `${b()}/automation-interactions`);

  const respondAutomationInteraction = (id: string, response: Record<string, unknown>): Promise<void> =>
    http.requestEmpty('POST', `${b()}/automation-interactions/${encodeURIComponent(id)}/respond`, { response });

  const listAutomationActions = (): Promise<ActionCatalogEntry[]> => http.request('GET', `${b()}/automation-actions`);

  return {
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
  };
}

function automationCredentials(http: Http, b: () => string) {
  const listAutomationCredentialLabels = (): Promise<{ labels: string[] }> =>
    http.request('GET', `${b()}/automation-credentials`);

  const getAutomationCredential = (label: string): Promise<{ label: string; kind: string }> =>
    http.request('GET', `${b()}/automation-credentials/${encodeURIComponent(label)}`);

  const putAutomationCredential = (label: string, token: string): Promise<void> =>
    http.requestEmpty('PUT', `${b()}/automation-credentials/${encodeURIComponent(label)}`, { token });

  const deleteAutomationCredential = (label: string): Promise<void> =>
    http.requestEmpty('DELETE', `${b()}/automation-credentials/${encodeURIComponent(label)}`);

  /** Throws (status 501) when no GitHub App client ID is configured yet — see `mainframe-github/src/device.rs`. */
  const startGithubDeviceFlow = (): Promise<GithubDeviceStart> =>
    http.request('POST', `${b()}/automation-credentials/github/device/start`);

  /**
   * A refusal with a `CredentialStorageErrorCode` keeps the token on the worker: once the user
   * accepted the plaintext file or unlocked the keychain, poll again with the same `deviceCode`.
   */
  const pollGithubDeviceFlow = (deviceCode: string): Promise<GithubDevicePollResult> =>
    http.request('POST', `${b()}/automation-credentials/github/device/poll`, { deviceCode });

  /** Whether a GitHub App client ID is registered — gates the sign-in-with-GitHub button. */
  const getGithubDeviceFlowStatus = (): Promise<{ configured: boolean }> =>
    http.request('GET', `${b()}/automation-credentials/github/device/status`);

  return {
    listAutomationCredentialLabels,
    getAutomationCredential,
    putAutomationCredential,
    deleteAutomationCredential,
    startGithubDeviceFlow,
    pollGithubDeviceFlow,
    getGithubDeviceFlowStatus,
  };
}
