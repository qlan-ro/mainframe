//! Notifier port: the engine hands a rendered notification to
//! this port; the production impl emits the WS `automation.notification` event
//! and pushes to mobile. Always best-effort — a notification failure never
//! fails a step.

use mainframe_types::BoxFuture;
use serde::Serialize;

pub use mainframe_types::automation::AutomationNotificationLinks as NotificationLinks;

/// The `automation.notification` body.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub run_id: String,
    pub automation_id: String,
    pub title: String,
    pub body: String,
    pub links: NotificationLinks,
}

/// A notification delivery failure. It is only logged, and no caller
/// branches on the cause, so it stays a message.
#[derive(Debug, Clone, thiserror::Error)]
#[error("{0}")]
pub struct NotifyError(pub String);

/// A run that failed, for the person who is not at the computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FailureNotice {
    pub run_id: String,
    pub automation_id: String,
    pub title: String,
    pub body: String,
}

pub trait Notifier: Send + Sync {
    /// Returns at once: the run is over, and nothing waits for the delivery.
    fn run_failed(&self, notice: FailureNotice);
    fn notify(&self, notification: Notification) -> BoxFuture<'_, Result<(), NotifyError>>;
}
