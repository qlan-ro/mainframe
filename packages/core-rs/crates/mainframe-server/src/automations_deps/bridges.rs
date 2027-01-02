//! Notifier / EventSink / EventSource bridges between the engine's ports and
//! the daemon bus (broadcast) + PushService.

use std::sync::Arc;

use mainframe_automations::ports::{
    AutomationEvent, CuratedEvent, EventSink, EventSource, FailureNotice, Notification, Notifier,
    NotifyError,
};
use mainframe_services::push::{PushMessage, PushPriority, PushService};
use mainframe_types::BoxFuture;
use mainframe_types::chat::Chat;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use tokio::sync::broadcast;

use crate::db::Db;

/// WS `automation.notification` + mobile push (`data: {runId, chatId?}`, default
/// priority). Best-effort by contract.
pub struct DaemonNotifier {
    broadcast: broadcast::Sender<DaemonEvent>,
    push: Arc<PushService>,
}

impl DaemonNotifier {
    pub fn new(broadcast: broadcast::Sender<DaemonEvent>, push: Arc<PushService>) -> Self {
        Self { broadcast, push }
    }
}

impl Notifier for DaemonNotifier {
    /// Only the phone: the desktop hears of it through `automation.completed`.
    fn run_failed(&self, notice: FailureNotice) {
        let push = self.push.clone();
        tokio::spawn(async move {
            let message = PushMessage {
                title: notice.title,
                body: notice.body,
                data: serde_json::json!({
                    "type": "automation_failed",
                    "runId": notice.run_id,
                    "automationId": notice.automation_id,
                }),
                priority: PushPriority::Default,
            };
            push.send_push(message).await;
        });
    }

    fn notify(&self, notification: Notification) -> BoxFuture<'_, Result<(), NotifyError>> {
        Box::pin(async move {
            let message = PushMessage {
                title: notification.title.clone(),
                body: notification.body.clone(),
                data: opening_first_chat(
                    serde_json::json!({ "runId": notification.run_id }),
                    &notification.links.chat_ids,
                ),
                priority: PushPriority::Default,
            };
            let event = DaemonEvent::AutomationNotification {
                run_id: notification.run_id,
                automation_id: notification.automation_id,
                title: notification.title,
                body: notification.body,
                links: notification.links,
            };
            broadcast_and_push(&self.broadcast, &self.push, event, message).await;
            Ok(())
        })
    }
}

/// A push's `data` with the chat a tap on it opens: the first linked one, as in the desktop toast.
pub(crate) fn opening_first_chat(
    mut data: serde_json::Value,
    chat_ids: &[String],
) -> serde_json::Value {
    if let Some(chat_id) = chat_ids.first() {
        data["chatId"] = chat_id.as_str().into();
    }
    data
}

/// The shared half of every "tell the user" path: broadcast on the WS bus,
/// then mirror to mobile push. Used by both `DaemonNotifier` (automation
/// runs) and `routes::notifications` (standalone, run-less notifications) so
/// the two calls aren't duplicated. Best-effort — `PushService::send_push`
/// has no `Result`, so a push failure never reaches the caller.
pub(crate) async fn broadcast_and_push(
    broadcast: &broadcast::Sender<DaemonEvent>,
    push: &PushService,
    event: DaemonEvent,
    message: PushMessage,
) {
    let _ = broadcast.send(event);
    push.send_push(message).await;
}

/// Engine event → daemon bus. The payload types are shared, so the
/// mapping is a plain move — no re-serialization to drift.
pub struct DaemonEventSink {
    broadcast: broadcast::Sender<DaemonEvent>,
}

impl DaemonEventSink {
    pub fn new(broadcast: broadcast::Sender<DaemonEvent>) -> Self {
        Self { broadcast }
    }
}

impl EventSink for DaemonEventSink {
    fn emit(&self, event: AutomationEvent) {
        let _ = self.broadcast.send(map_automation_event(event));
    }
}

pub(crate) fn map_automation_event(event: AutomationEvent) -> DaemonEvent {
    match event {
        AutomationEvent::RunUpdated { run } => DaemonEvent::AutomationRunUpdated { run },
        AutomationEvent::InteractionCreated { interaction } => {
            DaemonEvent::AutomationInteractionCreated { interaction }
        }
        AutomationEvent::InteractionResolved {
            interaction_id,
            run_id,
        } => DaemonEvent::AutomationInteractionResolved {
            interaction_id,
            run_id,
        },
        AutomationEvent::Completed {
            automation_id,
            automation_name,
            run_id,
            status,
            result,
        } => DaemonEvent::AutomationCompleted {
            automation_id,
            automation_name,
            run_id,
            status,
            result,
        },
    }
}

/// Daemon bus → `CuratedEvent` stream for the trigger router: terminal
/// `chat.updated` frames, helper chats aside, become `session.finished` (app
/// events only; chaining rides the CompletionEmitter, not this bridge).
pub struct DaemonEventSource {
    tx: broadcast::Sender<CuratedEvent>,
    pump: tokio::task::JoinHandle<()>,
}

impl DaemonEventSource {
    pub fn spawn(mut daemon_rx: broadcast::Receiver<DaemonEvent>, db: Db) -> Arc<Self> {
        let (tx, _keep) = broadcast::channel(256);
        let pump_tx = tx.clone();
        let pump = tokio::spawn(async move {
            loop {
                match daemon_rx.recv().await {
                    Ok(DaemonEvent::ChatUpdated {
                        chat,
                        reason: Some(reason),
                    }) => {
                        if is_helper_chat(&db, &chat).await {
                            continue;
                        }
                        let _ = pump_tx.send(CuratedEvent::SessionFinished {
                            project_id: chat.project_id,
                            chat_id: chat.id,
                            reason: reason_str(reason).to_string(),
                        });
                    }
                    Ok(_) => {}
                    Err(broadcast::error::RecvError::Lagged(missed)) => {
                        tracing::warn!(missed, "automation event source lagged");
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        });
        Arc::new(Self { tx, pump })
    }
}

impl Drop for DaemonEventSource {
    fn drop(&mut self) {
        self.pump.abort();
    }
}

impl EventSource for DaemonEventSource {
    fn subscribe(&self) -> broadcast::Receiver<CuratedEvent> {
        self.tx.subscribe()
    }
}

/// Each run opens new ones, so counting them would let an automation restart itself. A side chat
/// and a bot's answer are questions beside a session, not sessions that finish.
async fn is_helper_chat(db: &Db, chat: &Chat) -> bool {
    let is_side_chat = chat.temporary && chat.parent_chat_id.as_ref().is_some_and(Option::is_some);
    if is_side_chat || chat.automation_run_id.is_some() || chat.is_delegated() {
        return true;
    }
    let id = chat.id.clone();
    match db.call(move |db| db.chats.opened_by(&id)).await {
        Ok(opened) => opened.automation || opened.question,
        Err(error) => {
            tracing::warn!(chat_id = chat.id, %error, "could not read who opened the chat; it starts no automation");
            true
        }
    }
}

fn reason_str(reason: ChatUpdatedReason) -> &'static str {
    match reason {
        ChatUpdatedReason::Completed => "completed",
        ChatUpdatedReason::Error => "error",
        ChatUpdatedReason::Interrupted => "interrupted",
    }
}
