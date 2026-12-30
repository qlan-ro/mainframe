//! The side-band WebSocket contract: `DaemonEvent` (server→client) and `ClientEvent` (client→server),
//! tagged on `type` with camelCased fields. Chat traffic rides only the ACP facade (`crate::acp`).

use crate::adapter::{
    AdapterCapabilities, AdapterModel, AdapterProcess, DetectedPr, ProviderQuota,
};
use crate::automation::{
    AutomationCompletedStatus, AutomationInteractionSummary, AutomationNotificationLinks,
    AutomationRunSummary,
};
use crate::launch::{LaunchPort, LaunchProcessStatus};
use crate::worktree_offer::{WorktreeOfferOutcome, WorktreeSwitchOffer};
use crate::{background_task::BackgroundTask, chat::Chat, claude_workflow::ClaudeWorkflowRun};
use crate::{cli_update::ProviderCliStatus, plugin::UiZone};
use crate::{orchestration::DelegatedTask, provider_setup::LocalProviderStatus};
use serde::{Deserialize, Serialize};

mod client;
mod payload;
mod scope;
pub use client::ClientEvent;
pub use payload::*;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all_fields = "camelCase")]
pub enum DaemonEvent {
    #[serde(rename = "connection.ready")]
    ConnectionReady { client_id: String },
    #[serde(rename = "chat.created")]
    ChatCreated {
        chat: Chat,
        #[serde(skip_serializing_if = "Option::is_none")]
        source: Option<ChatCreatedSource>,
    },
    #[serde(rename = "chat.updated")]
    ChatUpdated {
        chat: Chat,
        #[serde(skip_serializing_if = "Option::is_none")]
        reason: Option<ChatUpdatedReason>,
    },
    #[serde(rename = "chat.bookmarks_changed")]
    ChatBookmarksChanged { chat_id: String },
    /// The person pinned or hid it, or put it back.
    #[serde(rename = "project.changed")]
    ProjectChanged { project_id: String },
    /// Archived, deleted, discarded or project removed; connection-global so every client drops it.
    #[serde(rename = "chat.ended")]
    ChatEnded { chat_id: String },
    /// Idle offload of the CLI process, cached history and registry cell; connection-global.
    #[serde(rename = "chat.offloaded")]
    ChatOffloaded { chat_id: String },
    /// No top-level `chatId`: every client updates a parent's row without subscribing to the child.
    #[serde(rename = "delegated_task.updated")]
    DelegatedTaskUpdated { task: DelegatedTask },
    #[serde(rename = "process.started")]
    ProcessStarted {
        chat_id: String,
        process: AdapterProcess,
    },
    #[serde(rename = "process.ready")]
    ProcessReady {
        process_id: String,
        #[serde(rename = "claudeSessionId")]
        vendor_session_id: String,
    },
    #[serde(rename = "process.stopped")]
    ProcessStopped { process_id: String },
    #[serde(rename = "context.updated")]
    ContextUpdated {
        chat_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        file_paths: Option<Vec<String>>,
    },
    #[serde(rename = "error")]
    Error {
        #[serde(skip_serializing_if = "Option::is_none")]
        chat_id: Option<String>,
        error: String,
    },
    #[serde(rename = "plugin.panel.registered")]
    PluginPanelRegistered {
        plugin_id: String,
        panel_id: String,
        zone: UiZone,
        label: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        icon: Option<String>,
    },
    #[serde(rename = "plugin.panel.unregistered")]
    PluginPanelUnregistered {
        plugin_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        panel_id: Option<String>,
    },
    #[serde(rename = "plugin.action.registered")]
    PluginActionRegistered {
        plugin_id: String,
        action_id: String,
        label: String,
        shortcut: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        icon: Option<String>,
    },
    #[serde(rename = "plugin.action.unregistered")]
    PluginActionUnregistered {
        plugin_id: String,
        action_id: String,
    },
    #[serde(rename = "plugin.notification")]
    PluginNotification {
        plugin_id: String,
        title: String,
        body: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        level: Option<String>,
    },
    #[serde(rename = "launch.output")]
    LaunchOutput {
        project_id: String,
        effective_path: String,
        name: String,
        data: String,
        stream: LaunchStream,
    },
    #[serde(rename = "launch.status")]
    LaunchStatus {
        project_id: String,
        effective_path: String,
        name: String,
        status: LaunchProcessStatus,
    },
    #[serde(rename = "launch.tunnel")]
    LaunchTunnel {
        project_id: String,
        effective_path: String,
        name: String,
        url: String,
    },
    #[serde(rename = "launch.tunnel.failed")]
    LaunchTunnelFailed {
        project_id: String,
        effective_path: String,
        name: String,
        error: String,
    },
    #[serde(rename = "launch.port.timeout")]
    LaunchPortTimeout(LaunchPort),
    #[serde(rename = "worktree.setup")]
    WorktreeSetup(crate::worktree_setup::WorktreeSetupUpdate),
    #[serde(rename = "launch.page")]
    LaunchPage(LaunchPort),
    #[serde(rename = "launch.scopeReleased")]
    LaunchScopeReleased {
        project_id: String,
        effective_path: String,
    },
    #[serde(rename = "sessions.external.count")]
    SessionsExternalCount { project_id: String, count: i64 },
    #[serde(rename = "chat.notification")]
    ChatNotification {
        chat_id: String,
        title: String,
        body: String,
        level: ChatNotificationLevel,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        kind: Option<ChatNotificationKind>,
    },
    #[serde(rename = "adapter.models.updated")]
    AdapterModelsUpdated {
        adapter_id: String,
        models: Vec<AdapterModel>,
        models_revision: i64,
        /// The probe's verdict; corrects a boot seed served after the 2s cap. Absent from older daemons.
        #[serde(skip_serializing_if = "Option::is_none")]
        installed: Option<bool>,
        /// Sent on every fire, even one with no catalog change; `None` only from older daemons.
        #[serde(skip_serializing_if = "Option::is_none")]
        capabilities: Option<AdapterCapabilities>,
        /// Mirrors `AdapterInfo.fork_unavailable_reason`, sent like `capabilities`.
        #[serde(skip_serializing_if = "Option::is_none")]
        fork_unavailable_reason: Option<String>,
        /// Mirrors `AdapterInfo.executable_source`, sent like `installed`.
        #[serde(skip_serializing_if = "Option::is_none")]
        executable_source: Option<crate::settings::ResolvedExecutableSource>,
    },
    #[serde(rename = "provider.quota.updated")]
    ProviderQuotaUpdated {
        adapter_id: String,
        quota: ProviderQuota,
    },
    /// An artifact was published from some session; open previews of it are stale.
    #[serde(rename = "artifact.published")]
    ArtifactPublished { url: String },
    #[serde(rename = "provider.cli.updated")]
    ProviderCliUpdated { status: ProviderCliStatus },
    #[serde(rename = "provider.setup.updated")]
    ProviderSetupUpdated { status: LocalProviderStatus },
    #[serde(rename = "chat.prDetected")]
    ChatPrDetected { chat_id: String, pr: DetectedPr },
    #[serde(rename = "worktree.offer.raised")]
    WorktreeOfferRaised {
        chat_id: String,
        offer: WorktreeSwitchOffer,
    },
    #[serde(rename = "worktree.offer.resolved")]
    WorktreeOfferResolved {
        chat_id: String,
        worktree_path: String,
        outcome: WorktreeOfferOutcome,
    },
    #[serde(rename = "worktree.offer.snapshot")]
    WorktreeOfferSnapshot {
        chat_id: String,
        offers: Vec<WorktreeSwitchOffer>,
    },
    #[serde(rename = "chat.trustRequired")]
    ChatTrustRequired {
        chat_id: String,
        project_path: String,
    },
    #[serde(rename = "tunnel:status")]
    TunnelStatus {
        state: TunnelState,
        label: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        url: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        dns_verified: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
        /// A quick tunnel's origin scheme on its start events; absent otherwise and from old daemons.
        #[serde(skip_serializing_if = "Option::is_none")]
        scheme: Option<OriginScheme>,
    },
    #[serde(rename = "file:changed")]
    FileChanged { path: String },
    #[serde(rename = "subscribe:file:ack")]
    SubscribeFileAck(FileAck),
    #[serde(rename = "subscribe:ack")]
    SubscribeAck { chat_id: String },
    #[serde(rename = "background_task.started")]
    BackgroundTaskStarted {
        chat_id: String,
        task: BackgroundTask,
    },
    #[serde(rename = "background_task.updated")]
    BackgroundTaskUpdated {
        chat_id: String,
        task: BackgroundTask,
    },
    #[serde(rename = "background_task.ended")]
    BackgroundTaskEnded {
        chat_id: String,
        task: BackgroundTask,
    },
    #[serde(rename = "claude_workflow.run.updated")]
    ClaudeWorkflowRunUpdated {
        chat_id: String,
        run: ClaudeWorkflowRun,
    },
    /// Automation events carry no `chatId`. A6: emitted on run start, EVERY leaf-step terminal transition, park, and finalize.
    #[serde(rename = "automation.run.updated")]
    AutomationRunUpdated { run: AutomationRunSummary },
    #[serde(rename = "automation.interaction.created")]
    AutomationInteractionCreated {
        interaction: AutomationInteractionSummary,
    },
    #[serde(rename = "automation.interaction.resolved")]
    AutomationInteractionResolved {
        interaction_id: String,
        run_id: String,
    },
    /// The `automation.finished`/`automation.failed` triggers both filter this event by `status`.
    #[serde(rename = "automation.completed")]
    AutomationCompleted {
        automation_id: String,
        automation_name: String,
        run_id: String,
        status: AutomationCompletedStatus,
        result: String,
    },
    #[serde(rename = "automation.notification")]
    AutomationNotification {
        run_id: String,
        automation_id: String,
        title: String,
        body: String,
        links: AutomationNotificationLinks,
    },
    #[serde(rename = "computer.updated")]
    ComputerUpdated(crate::computer::ComputerUpdate),
    /// A run-less notification from `POST /api/notifications`, for callers with no run ids.
    #[serde(rename = "notification.created")]
    NotificationCreated {
        title: String,
        body: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        links: Option<NotificationLinks>,
    },
}
