/** Every request the Automations UI makes. `http-gateway.ts` answers them from the daemon, and tests bring their own. */
import type { GithubDevicePollResult, GithubDeviceStart } from '@/lib/api/automations';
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
  DaemonEvent,
  WebhookRegistration,
} from '../contract';

export interface AutomationsGateway {
  /** Omitted/null returns every automation the caller can see; a projectId scopes the list to that project (contract: automations are project-scoped, todo #234 bullet 1). */
  listAutomations(projectId?: string | null): Promise<AutomationSummary[]>;
  /** The next two runs, none once a one-off has passed. A schedule the daemon cannot read is refused. */
  previewSchedule(pattern: SchedulePattern): Promise<{ nextRuns: number[] }>;
  createAutomation(input: AutomationCreateInput): Promise<AutomationSummary>;
  getAutomation(id: string): Promise<AutomationSummary>;
  updateAutomation(id: string, input: AutomationUpdateInput): Promise<AutomationSummary>;
  deleteAutomation(id: string): Promise<void>;
  setEnabled(id: string, enabled: boolean): Promise<AutomationSummary>;
  /**
   * Arms a webhook trigger's hook server-side and returns its ingest URL.
   * Idempotent — re-registering an armed hook returns the same registration,
   * which is also the only way the editor learns a saved automation's URL
   * (the list route omits `registration`; only `GET /api/automations/:id`
   * embeds it).
   */
  registerWebhook(automationId: string, triggerId: string): Promise<WebhookRegistration>;

  startRun(id: string): Promise<AutomationRunSummary>;
  listRuns(id: string): Promise<AutomationRunSummary[]>;
  getRun(runId: string): Promise<AutomationRunSummary>;
  cancelRun(runId: string): Promise<void>;
  /**
   * The run's step-by-step timeline (contract §2's checkpoint `steps` map,
   * flattened to the array shape `AutomationTimelineEntry[]` already models
   * for exactly this purpose). Not part of `AutomationRunSummary` — the run
   * view fetches it separately, on demand, rather than every list call
   * paying for full step detail.
   */
  getRunTimeline(runId: string): Promise<AutomationTimelineEntry[]>;
  /** One step's whole result, for an `outputPreview` that only says how long it is. */
  getStepOutput(runId: string, stepRef: string): Promise<string>;

  /** What ran, or should have, since yesterday, and the runs whose agent may be asking something. */
  getNews(): Promise<AutomationNewsAnswer>;
  markNewsSeen(automationId: string): Promise<void>;

  listInteractions(): Promise<AutomationInteractionSummary[]>;
  respondInteraction(id: string, response: Record<string, unknown>): Promise<void>;

  listActions(): Promise<ActionCatalogEntry[]>;

  listCredentialLabels(): Promise<string[]>;
  putCredential(label: string, token: string): Promise<void>;
  deleteCredential(label: string): Promise<void>;

  /** GitHub's device flow (the only OAuth provider) — see `steps/GithubDeviceConnect.tsx`. */
  startGithubDeviceFlow(): Promise<GithubDeviceStart>;
  pollGithubDeviceFlow(deviceCode: string): Promise<GithubDevicePollResult>;
  /** Whether a GitHub App client ID is configured — gates offering the device-flow button alongside the always-available token field (`GithubCredentialConnect.tsx`). */
  githubDeviceFlowStatus(): Promise<{ configured: boolean }>;

  /** Hears only the daemon's `automation.*` events. */
  onEvent(listener: (event: DaemonEvent) => void): () => void;
}
