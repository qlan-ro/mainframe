import type { Chat, VendorSessionId } from './chat.js';
import type { AdapterProcess } from './adapter.js';
import type { UIZone } from './plugin.js';
import type { LaunchProcessStatus } from './launch.js';
import type { AutomationRunSummary, AutomationInteractionSummary } from './automation.js';
import type { WorktreeSetup } from './worktree-setup.js';
import type { WorktreeSwitchOffer, WorktreeOfferOutcome } from './worktree-offer.js';
import type { DelegatedTask } from './orchestration.js';

export type ChatNotificationKind = 'task_complete' | 'session_error' | 'attention_request';

export type DaemonEvent =
  | { type: 'connection.ready'; clientId: string }
  | { type: 'chat.created'; chat: Chat; source?: 'import' }
  | { type: 'chat.updated'; chat: Chat; reason?: 'completed' | 'error' | 'interrupted' }
  | { type: 'chat.bookmarks_changed'; chatId: string }
  | { type: 'project.changed'; projectId: string }
  // Read `GET /api/chats/:chatId/computer` again: for this chat, or without a
  // chatId for every chat (the setting, the helper or its permissions changed).
  | { type: 'computer.updated'; chatId?: string }
  // The chat left the session lists: archived, deleted, discarded, or its
  // project removed. Reaches every connection, subscribed to the chat or not.
  | { type: 'chat.ended'; chatId: string }
  // Idle whole-chat offload (#178): the daemon killed the CLI proc, dropped its
  // cached history, and removed the chat from the live registry. The chat row
  // stays visible; reopening cold-reloads the transcript from the JSONL.
  | { type: 'chat.offloaded'; chatId: string }
  // A delegated task's status, work state, or delivery changed. No top-level
  // chatId, so every client sees it without subscribing to the child chat.
  | { type: 'delegated_task.updated'; task: DelegatedTask }
  | { type: 'process.started'; chatId: string; process: AdapterProcess }
  | { type: 'process.ready'; processId: string; claudeSessionId: VendorSessionId }
  | { type: 'process.stopped'; processId: string }
  | { type: 'context.updated'; chatId: string; filePaths?: string[] }
  | { type: 'error'; chatId?: string; error: string }
  | {
      type: 'plugin.panel.registered';
      pluginId: string;
      panelId: string;
      zone: UIZone;
      label: string;
      icon?: string;
    }
  | { type: 'plugin.panel.unregistered'; pluginId: string; panelId?: string }
  | {
      type: 'plugin.action.registered';
      pluginId: string;
      actionId: string;
      label: string;
      shortcut: string;
      icon?: string;
    }
  | { type: 'plugin.action.unregistered'; pluginId: string; actionId: string }
  | { type: 'plugin.notification'; pluginId: string; title: string; body: string; level?: string }
  | {
      type: 'launch.output';
      projectId: string;
      effectivePath: string;
      name: string;
      data: string;
      stream: 'stdout' | 'stderr';
    }
  | { type: 'launch.status'; projectId: string; effectivePath: string; name: string; status: LaunchProcessStatus }
  | { type: 'launch.tunnel'; projectId: string; effectivePath: string; name: string; url: string }
  | { type: 'launch.tunnel.failed'; projectId: string; effectivePath: string; name: string; error: string }
  | { type: 'launch.port.timeout'; projectId: string; effectivePath: string; name: string; port: number }
  /** The run printed the address of its page. */
  | { type: 'launch.page'; projectId: string; effectivePath: string; name: string; port: number }
  | { type: 'launch.scopeReleased'; projectId: string; effectivePath: string }
  | { type: 'sessions.external.count'; projectId: string; count: number }
  | {
      type: 'chat.notification';
      chatId: string;
      title: string;
      body: string;
      level: 'success' | 'error';
      kind?: ChatNotificationKind;
    }
  | {
      type: 'adapter.models.updated';
      adapterId: string;
      models: import('./adapter.js').AdapterModel[];
      modelsRevision: number;
      /** The probe's install verdict. Optional only for daemons older than the field. */
      installed?: boolean;
      /**
       * The adapter's current capabilities (todo #368), attached whenever this
       * event fires — including a fire triggered only by a capability or
       * `forkUnavailableReason` change, with no catalog change at all. Apply
       * outside the `modelsRevision` guard, like `installed`. Absent only for
       * daemons older than this field.
       */
      capabilities?: import('./adapter.js').AdapterInfo['capabilities'];
      /** Mirrors `AdapterInfo.forkUnavailableReason`, attached under the same rule as `capabilities`. */
      forkUnavailableReason?: string;
      /** Mirrors `AdapterInfo.executableSource`, attached under the same rule as `installed`. */
      executableSource?: import('./adapter.js').AdapterInfo['executableSource'];
    }
  | {
      type: 'provider.quota.updated';
      adapterId: string;
      quota: import('./adapter.js').ProviderQuota;
    }
  /** An artifact was published from some session; open previews of it are stale. */
  | { type: 'artifact.published'; url: string }
  | { type: 'provider.cli.updated'; status: import('./cli-update.js').ProviderCliStatus }
  | { type: 'provider.setup.updated'; status: import('./provider-setup.js').LocalProviderStatus }
  | { type: 'chat.prDetected'; chatId: string; pr: import('./adapter.js').DetectedPr }
  /** `null` once nothing waits for it. */
  | { type: 'worktree.setup'; chatId: string; setup: WorktreeSetup | null }
  | { type: 'worktree.offer.raised'; chatId: string; offer: WorktreeSwitchOffer }
  | { type: 'worktree.offer.resolved'; chatId: string; worktreePath: string; outcome: WorktreeOfferOutcome }
  | { type: 'worktree.offer.snapshot'; chatId: string; offers: WorktreeSwitchOffer[] }
  | { type: 'chat.trustRequired'; chatId: string; projectPath: string }
  | {
      type: 'tunnel:status';
      state: 'starting' | 'ready' | 'dns_verified' | 'error' | 'stopped';
      label: string;
      url?: string;
      dnsVerified?: boolean;
      error?: string;
      /** A quick tunnel's origin scheme, on the events of its start. */
      scheme?: 'http' | 'https';
    }
  | { type: 'file:changed'; path: string }
  | { type: 'subscribe:file:ack'; requestedPath: string; resolvedPath: string }
  | { type: 'subscribe:ack'; chatId: string }
  | { type: 'background_task.started'; chatId: string; task: import('./background-task.js').BackgroundTask }
  | { type: 'background_task.updated'; chatId: string; task: import('./background-task.js').BackgroundTask }
  | { type: 'background_task.ended'; chatId: string; task: import('./background-task.js').BackgroundTask }
  // Distinct from 'automation.run.updated' below — this carries a Claude CLI /workflows run, not an Automations run.
  | { type: 'claude_workflow.run.updated'; chatId: string; run: import('./claude-workflow.js').ClaudeWorkflowRun }
  | { type: 'automation.run.updated'; run: AutomationRunSummary }
  | { type: 'automation.interaction.created'; interaction: AutomationInteractionSummary }
  | { type: 'automation.interaction.resolved'; interactionId: string; runId: string }
  | {
      type: 'automation.completed';
      automationId: string;
      automationName: string;
      runId: string;
      status: 'succeeded' | 'failed';
      result: string;
    }
  | {
      type: 'automation.notification';
      runId: string;
      automationId: string;
      title: string;
      body: string;
      links: { runId: string; chatIds: string[] };
    }
  // A standalone, run-less notification (POST /api/notifications) — e.g. a
  // todo-lane stage update from lane_apply.py, which runs outside any
  // automation run and so has neither a runId nor an automationId.
  | {
      type: 'notification.created';
      title: string;
      body: string;
      links?: { chatIds: string[] };
    };

export type ClientEvent =
  | { type: 'subscribe'; chatId: string; offerSnapshotOnly?: boolean }
  | { type: 'unsubscribe'; chatId: string }
  | { type: 'subscribe:file'; path: string; projectId?: string; chatId?: string }
  | { type: 'unsubscribe:file'; path: string; projectId?: string; chatId?: string };
