use super::*;
use dashmap::DashMap;
use mainframe_db::chats::TurnResult;
use mainframe_types::chat::Chat;
use mainframe_types::stopped::{CutOff, StoppedBy};

const NOTICE_WAIT: std::time::Duration = std::time::Duration::from_secs(20);

#[derive(Default)]
pub(crate) struct Limits {
    /// When each provider's used-up plan resets, by its last usage report.
    pub(super) resets: DashMap<String, i64>,
    notices: DashMap<String, LimitNotice>,
}

/// Chats the same limit stopped, told about in one message.
#[derive(Default)]
struct LimitNotice {
    resets_at: Option<i64>,
    chats: HashSet<String>,
    sent: bool,
}

/// `Claude’s limit is reached. It resets at 15:00.`
fn limit_words(provider: &str, resets_at: Option<i64>, now: i64) -> String {
    let resets = reset_words(resets_at, now);
    format!("{provider}’s limit is reached.{resets}")
}

fn reset_words(resets_at: Option<i64>, now: i64) -> String {
    let local =
        |ms| chrono::DateTime::from_timestamp_millis(ms).map(|at| at.with_timezone(&chrono::Local));
    let (Some(at), Some(now)) = (resets_at.and_then(local), local(now)) else {
        return String::new();
    };
    let shape = if at.date_naive() == now.date_naive() {
        "%H:%M"
    } else {
        "%H:%M on %B %-d"
    };
    format!(" It resets at {}.", at.format(shape))
}

/// What people call the provider: `Claude`, not `Claude CLI` or `Claude Code`.
fn short_name(name: String) -> String {
    let name = name.trim_end_matches(" CLI").trim_end_matches(" Code");
    name.to_owned()
}

pub(super) fn stopped_by(turn: TurnResult, (stop, words): (StoppedBy, String)) -> TurnResult {
    TurnResult {
        failure_reason: Some(words),
        stopped_by: Some(stop),
        ..turn
    }
}

impl SessionSinkImpl {
    fn provider_name(&self, adapter_id: &str) -> String {
        short_name(self.shared.deps.adapter_fork_info(adapter_id).name)
    }

    /// Shows why the turn failed, if it did, and returns what the
    /// person can send the chat on from.
    pub(super) fn record_failure(
        &self,
        cell: &Mutex<ActiveChat>,
        data: &SessionResult,
        reason: ChatUpdatedReason,
        (remaining, in_step): (usize, bool),
    ) -> Option<(StoppedBy, String)> {
        let stopped = self.record_cut_off(cell, data, reason, (remaining, in_step));
        if stopped.is_none() && reason == ChatUpdatedReason::Error {
            self.record_result_error(data);
        }
        stopped
    }

    /// Shows what cut this turn off as its error, and returns what it
    /// leaves on the chat with the words for it.
    fn record_cut_off(
        &self,
        cell: &Mutex<ActiveChat>,
        data: &SessionResult,
        reason: ChatUpdatedReason,
        (remaining, in_step): (usize, bool),
    ) -> Option<(StoppedBy, String)> {
        let cut_off = data.cut_off.as_ref()?;
        if reason != ChatUpdatedReason::Error || remaining > 0 {
            return None;
        }
        let chat = cell.lock_recover().chat.clone();
        let provider = self.provider_name(&chat.adapter_id);
        let (stop, words) = match cut_off {
            CutOff::Limit { resets_at } => self.limit_stop(&chat, &provider, *resets_at, in_step),
            CutOff::SignedOut => (StoppedBy::SignedOut, format!("{provider} is signed out.")),
        };
        self.drop_provider_answer(super::failure_text::error_text(data));
        self.record_turn_error(&words, false);
        Some((stop, words))
    }

    fn limit_stop(
        &self,
        chat: &Chat,
        provider: &str,
        named: Option<i64>,
        in_step: bool,
    ) -> (StoppedBy, String) {
        let now = now_ms();
        let resets = &self.shared.limits.resets;
        let known = resets.get(&chat.adapter_id).map(|at| *at);
        let resets_at = named.or(known).filter(|at| *at > now);
        let stop = StoppedBy::Limit {
            resets_at,
            // The parent or the run has its result already, so the work may be running elsewhere.
            waits_for_you: chat.is_delegated() || in_step,
        };
        (stop, limit_words(provider, resets_at, now))
    }

    /// The provider says what cut the turn off as an answer; the error row says it instead.
    fn drop_provider_answer(&self, detail: &str) {
        let mut messages = self.messages.lock_recover();
        let said = messages.get(&self.chat_id).and_then(|messages| {
            let last = messages.last()?;
            let text = mainframe_types::chat_text::last_assistant_text(std::slice::from_ref(last));
            (!text.trim().is_empty() && text.trim() == detail.trim()).then(|| last.id.clone())
        });
        if let Some(id) = said {
            messages.remove_by_id(&self.chat_id, &id);
        }
    }

    /// One message for every chat this limit stops. A failed step is told by its run.
    pub(super) fn notify_limit(&self, cell: &Mutex<ActiveChat>, in_step: bool) {
        self.display.emit(&self.chat_id);
        let chat = cell.lock_recover().chat.clone();
        let resets_at = chat.stopped_by.as_ref().and_then(StoppedBy::resets_at);
        if in_step || chat.is_delegated() {
            return;
        }
        let first = {
            let mut notice = self
                .shared
                .limits
                .notices
                .entry(chat.adapter_id.clone())
                .or_default();
            if notice.sent && (resets_at.is_none() || notice.resets_at != resets_at) {
                *notice = LimitNotice::default();
            }
            let first = notice.chats.is_empty();
            notice.resets_at = resets_at;
            notice.chats.insert(self.chat_id.clone());
            first
        };
        if !first {
            return;
        }
        let shared = Arc::clone(&self.shared);
        let provider = self.provider_name(&chat.adapter_id);
        let (adapter_id, chat_id) = (chat.adapter_id.clone(), self.chat_id.clone());
        tokio::spawn(async move {
            tokio::time::sleep(NOTICE_WAIT).await;
            shared.send_limit_notice(&adapter_id, &provider, chat_id);
        });
    }
}

impl ChatShared {
    fn send_limit_notice(self: &Arc<Self>, adapter_id: &str, provider: &str, chat_id: String) {
        let Some((count, resets_at)) = self.limits.notices.get_mut(adapter_id).map(|mut notice| {
            notice.sent = true;
            (notice.chats.len(), notice.resets_at)
        }) else {
            return;
        };
        let title = format!("{provider}’s limit is reached");
        let sessions = if count == 1 { "session" } else { "sessions" };
        let resets = reset_words(resets_at, now_ms());
        let body = format!("{count} {sessions} stopped.{resets}");
        let (shared, reader) = (Arc::clone(self), Arc::clone(self));
        let gate = crate::chat_manager::notifications::NotificationGate::Error;
        self.when_notification_enabled(gate, move || {
            shared.emit(DaemonEvent::ChatNotification {
                chat_id: chat_id.clone(),
                title: title.clone(),
                body: body.clone(),
                level: ChatNotificationLevel::Error,
                kind: Some(ChatNotificationKind::SessionError),
            });
            let push = PushOut {
                chat_id: chat_id.clone(),
                title,
                body,
                push_type: "error".to_string(),
                priority: "high".to_string(),
            };
            let waits = move || {
                let chat = reader.chat_or_db(&chat_id);
                chat.is_some_and(|chat| chat.unread_at.is_some() && chat.stopped_by.is_some())
            };
            shared.deps.send_push_while_waiting(push, Box::new(waits));
        });
    }
}

#[cfg(test)]
#[path = "sink_limit_tests.rs"]
mod tests;
