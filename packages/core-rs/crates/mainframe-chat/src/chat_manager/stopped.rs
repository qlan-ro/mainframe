//! Sending a chat on after a usage limit or a restart cut it off.
use super::*;
use crate::event_handler::failure_reason;
use crate::segments::switch_rules::SwitchError;
use mainframe_adapter_api::AdapterError;
use mainframe_types::stopped::{
    CutOff, StoppedBy, replaced_key_continuation, switched_continuation,
};
use mainframe_types::sync::LockExt as _;
use mainframe_types::time::{now_iso8601, now_ms};
use tracing::warn;

const SWEEP: std::time::Duration = std::time::Duration::from_secs(15);
/// The provider's clock and ours may differ.
const RESET_MARGIN_MS: i64 = 20_000;

impl ChatManager {
    /// On boot: every chat that was working stopped with the old daemon. It
    /// says so and waits to be asked. One whose limit reset while no daemon
    /// ran waits too, still as stopped by the limit.
    pub fn recover_stale_working_state(&self) {
        let now = now_ms();
        let cut = storage_event!(
            self.shared,
            self.shared.deps.chats_reset_working_to_idle(now)
        );
        info!(count = cut, "marked chats the restart cut off");
        for chat in self.stopped_chats() {
            let due = chat.stopped_by.as_ref().and_then(StoppedBy::continues_at);
            if due.is_some_and(|at| at <= now) {
                self.wait_for_person(&chat.id, true);
            }
            self.shared
                .hold_queue_behind_continuation(&chat.id, &chat.stopped_by);
        }
    }

    fn stopped_chats(&self) -> Vec<Chat> {
        let ids = self.shared.deps.chats_stopped().unwrap_or_else(|error| {
            warn!(%error, "stopped chats unreadable");
            Vec::new()
        });
        ids.iter().filter_map(|id| self.get_chat(id)).collect()
    }

    pub(super) fn start_limit_sweep(self: &Arc<Self>) {
        let mut slot = self.limit_sweep.lock_recover();
        if slot.is_some() {
            return;
        }
        let weak = Arc::downgrade(self);
        *slot = Some(tokio::spawn(async move {
            loop {
                tokio::time::sleep(SWEEP).await;
                let Some(manager) = weak.upgrade() else {
                    break;
                };
                manager.continue_due(now_ms()).await;
                manager.go_on_unattended(now_ms()).await;
            }
        }));
    }

    /// Sends on every chat whose limit has reset at `now`.
    pub async fn continue_due(&self, now: i64) {
        for chat in self.stopped_chats() {
            let due = chat.stopped_by.as_ref().and_then(StoppedBy::continues_at);
            if due.is_some_and(|at| at + RESET_MARGIN_MS <= now)
                && let Err(error) = self.continue_stopped(&chat.id, true).await
            {
                warn!(chat_id = chat.id, %error, "a chat did not continue after its limit");
            }
        }
    }

    /// Sends the chat on, then its queued messages. A chat nothing stopped is
    /// left alone. When it can't go on, the chat says why and waits.
    pub async fn continue_stopped(&self, chat_id: &str, by_itself: bool) -> Result<(), SendError> {
        let Some(stopped) = self.stop_of(chat_id) else {
            return Ok(());
        };
        let text = stopped.continuation(now_ms(), by_itself);
        self.send_on(chat_id, &text, stopped).await
    }

    /// Moves a chat a limit stopped to another provider, which goes on with it.
    pub async fn continue_stopped_with(
        &self,
        chat_id: &str,
        request: &mainframe_types::segment::SwitchProviderRequest,
    ) -> Result<(), ContinueWithError> {
        if self.stop_of(chat_id).is_none() {
            return Ok(());
        }
        self.switch_provider(chat_id, request).await?;
        // The switch forgets the old provider's reset.
        let stopped = StoppedBy::Limit {
            resets_at: None,
            waits_for_you: true,
        };
        self.send_on(chat_id, &switched_continuation(now_ms()), stopped)
            .await?;
        Ok(())
    }

    /// Has an idle chat's agent use the credential again whose value the person
    /// replaced. A chat that works meanwhile finds the new value by itself.
    pub async fn retry_replaced_key(&self, chat_id: &str, name: &str) -> Result<(), SendError> {
        if self.get_chat(chat_id).is_none_or(|chat| is_working(&chat)) {
            return Ok(());
        }
        let text = replaced_key_continuation(name, now_ms());
        self.send_agent_message(chat_id, &text).await
    }

    /// Whether a chat a limit stopped waits for the person instead of the reset.
    pub fn wait_for_person(&self, chat_id: &str, wait: bool) {
        let Some(StoppedBy::Limit { resets_at, .. }) = self.stop_of(chat_id) else {
            return;
        };
        let stopped_by = StoppedBy::Limit {
            resets_at,
            waits_for_you: wait,
        };
        self.save_stop(chat_id, Some(stopped_by), None);
    }

    /// Another provider has the chat now, so what stopped the last one is over.
    pub(super) fn forget_stop(&self, chat_id: &str) {
        if self.stop_of(chat_id).is_some() {
            self.save_stop(chat_id, None, None);
        }
    }

    fn stop_of(&self, chat_id: &str) -> Option<StoppedBy> {
        self.get_chat(chat_id)
            .filter(|chat| !is_working(chat))?
            .stopped_by
    }

    /// `stopped` stays on the chat when it can't go on.
    async fn send_on(
        &self,
        chat_id: &str,
        text: &str,
        stopped: StoppedBy,
    ) -> Result<(), SendError> {
        self.shared
            .hold_queue_behind_continuation(chat_id, &Some(stopped.clone()));
        self.lifecycle.take_start_failure(chat_id);
        let shown = self.last_error_id(chat_id).await;
        if let Err(error) = self.send_agent_message(chat_id, text).await {
            let error = match error {
                // This error only names the chat.
                SendError::NotRunning(_) => AdapterError::DeliveryRejected(
                    self.lifecycle
                        .take_start_failure(chat_id)
                        .unwrap_or_else(|| "The agent didn’t start.".to_owned()),
                )
                .into(),
                error => error,
            };
            let reason = format!("Couldn’t continue. {error}");
            let stopped_by = match stopped {
                StoppedBy::Limit { resets_at, .. } => StoppedBy::Limit {
                    resets_at,
                    waits_for_you: true,
                },
                other => other,
            };
            self.save_stop(chat_id, Some(stopped_by), Some(failure_reason(&reason)));
            if self.last_error_id(chat_id).await == shown {
                self.show_error(chat_id, reason).await;
            }
            return Err(error);
        }
        self.resume_maintenance_queue(chat_id).await
    }

    async fn last_error_id(&self, chat_id: &str) -> Option<String> {
        let messages = self.get_messages(chat_id).await;
        let mut errors = messages.iter().rev();
        errors
            .find(|message| message.r#type == ChatMessageType::Error)
            .map(|message| message.id.clone())
    }

    fn save_stop(&self, chat_id: &str, stopped_by: Option<StoppedBy>, failure: Option<String>) {
        let Some(mut chat) = self.get_chat(chat_id) else {
            return;
        };
        chat.stopped_by = stopped_by;
        if failure.is_some() {
            chat.failed_at = Some(now_iso8601());
            chat.failure_reason = failure;
            chat.unread_at = chat.failed_at.clone();
        }
        let patch = ChatPatch {
            stopped_by: Some(chat.stopped_by.clone()),
            failed_at: Some(chat.failed_at.clone()),
            failure_reason: Some(chat.failure_reason.clone()),
            unread_at: Some(chat.unread_at.clone()),
            ..Default::default()
        };
        if let Some(cell) = self.get_active(chat_id) {
            let live = &mut cell.lock_recover().chat;
            live.stopped_by = chat.stopped_by.clone();
            live.failed_at = chat.failed_at.clone();
            live.failure_reason = chat.failure_reason.clone();
            live.unread_at = chat.unread_at.clone();
        }
        self.shared
            .prepare_live_update(chat_id, &patch)
            .emit(chat, None);
    }
}

impl ChatShared {
    /// Queued messages go out after the chat has gone on, not before.
    fn hold_queue_behind_continuation(&self, chat_id: &str, stopped_by: &Option<StoppedBy>) {
        let reason = match stopped_by {
            Some(StoppedBy::Restart { .. }) => "Mainframe restarted",
            Some(StoppedBy::Limit { .. }) => LIMIT_PAUSE,
            Some(StoppedBy::SignedOut) => SIGNED_OUT_PAUSE,
            None => return,
        };
        let queued = self.best_effort(chat_id, self.deps.idle_queue_list(chat_id), Vec::new());
        if !queued.is_empty() {
            self.pause_maintenance_queue(chat_id, reason);
        }
    }
}

const LIMIT_PAUSE: &str = "Limit reached";
const SIGNED_OUT_PAUSE: &str = "Signed out";

/// Why the queue waits behind a turn `cut_off` ended.
pub(crate) fn pause_of(cut_off: &CutOff) -> &'static str {
    match cut_off {
        CutOff::Limit { .. } => LIMIT_PAUSE,
        CutOff::SignedOut => SIGNED_OUT_PAUSE,
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ContinueWithError {
    #[error(transparent)]
    Switch(#[from] SwitchError),
    #[error(transparent)]
    Send(#[from] SendError),
}

#[cfg(test)]
#[path = "stopped_tests.rs"]
mod tests;
