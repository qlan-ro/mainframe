use super::outcome::{RunEnd, session_name, tell_end};
use super::*;

impl SessionSinkImpl {
    pub(super) fn record_result_error(&self, data: &SessionResult) {
        let detail = super::failure_text::error_text(data);
        warn!(
            chat_id = self.chat_id,
            subtype = ?data.subtype,
            "session ended unexpectedly"
        );
        let duplicate = {
            let messages = self.messages.lock_recover();
            messages.get(&self.chat_id).is_some_and(|messages| {
                mainframe_types::chat_text::last_assistant_text(messages).trim() == detail
            })
        };
        self.record_turn_error(detail, duplicate);
    }

    /// The phone hears how the automation ended, not how one of its agents did. Ask before the turn's
    /// end is told: that ends the step.
    pub(super) fn in_automation_step(&self) -> bool {
        self.shared.automation_steps.contains_key(&self.chat_id)
    }

    pub(super) fn notify_turn_error(&self, in_automation: bool) {
        self.display.emit(&self.chat_id);
        let shared = self.shared.clone();
        let chat_id = self.chat_id.clone();
        self.shared.when_notification_enabled(
            crate::chat_manager::notifications::NotificationGate::Error,
            move || {
                shared.emit(DaemonEvent::ChatNotification {
                    chat_id: chat_id.clone(),
                    title: "Session Error".to_string(),
                    body: "A session ended unexpectedly".to_string(),
                    level: ChatNotificationLevel::Error,
                    kind: Some(ChatNotificationKind::SessionError),
                });
                if in_automation {
                    return;
                }
                let chat = shared.chat_or_db(&chat_id);
                let reason = chat.as_ref().and_then(|c| c.failure_reason.clone());
                let unread_at = chat.as_ref().and_then(|c| c.unread_at.clone());
                let push = PushOut {
                    title: session_name(chat.as_ref()),
                    body: reason.map_or_else(|| "Failed".into(), |why| format!("Failed: {why}")),
                    chat_id,
                    push_type: "error".to_string(),
                    priority: "high".to_string(),
                };
                shared.push_ended(push, unread_at);
            },
        );
    }
    pub(super) fn record_turn_error(&self, detail: &str, duplicate: bool) {
        let message = self.transient(
            ChatMessageType::Error,
            vec![MessageContent::Node(MessageContentNode::Error {
                message: detail.to_owned(),
                parent_tool_use_id: None,
            })],
            duplicate.then(|| [("duplicateProviderError".to_owned(), true.into())].into()),
        );
        self.messages.lock_recover().append(&self.chat_id, message);
    }

    pub(super) fn remember_completion_text(&self, message: &ChatMessage) {
        let text = mainframe_types::chat_text::last_assistant_text(std::slice::from_ref(message));
        if !text.is_empty() {
            *self.completion_text.lock_recover() = Some(truncate_push_body(&text));
        }
    }

    /// The unread mark, unless an earlier end set it.
    fn mark_of_this_end(&self) -> Option<String> {
        let chat = self.shared.chat_or_db(&self.chat_id)?;
        chat.unread_at.filter(|at| *at == chat.updated_at)
    }

    pub(super) fn notify_result_complete(
        &self,
        text: Option<String>,
        cost: Option<f64>,
        (in_automation, self_started): (bool, bool),
    ) {
        let answered = text.is_some();
        let body = text.unwrap_or_else(|| {
            cost.map_or_else(
                || "Session finished".to_owned(),
                |cost| format!("Session finished (cost: ${cost:.4})"),
            )
        });
        let end = RunEnd {
            in_automation,
            self_started,
            unread_at: self.mark_of_this_end(),
            body: body.clone(),
            answered,
        };
        let shared = self.shared.clone();
        let chat_id = self.chat_id.clone();
        self.shared.when_notification_enabled(
            crate::chat_manager::notifications::NotificationGate::Complete,
            move || {
                shared.emit(DaemonEvent::ChatNotification {
                    chat_id,
                    title: "Session finished".to_string(),
                    body,
                    level: ChatNotificationLevel::Success,
                    kind: Some(ChatNotificationKind::TaskComplete),
                });
            },
        );
        tell_end(&self.shared, &self.chat_id, end);
    }
}
