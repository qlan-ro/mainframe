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
        self.emit_display();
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
                shared.deps.send_push(PushOut {
                    chat_id: chat_id.clone(),
                    title: "Session Error".to_string(),
                    body: "A session ended unexpectedly".to_string(),
                    push_type: "error".to_string(),
                    priority: "high".to_string(),
                });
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

    pub(super) fn notify_result_complete(
        &self,
        text: Option<String>,
        cost: Option<f64>,
        in_automation: bool,
    ) {
        let body = text.unwrap_or_else(|| {
            cost.map_or_else(
                || "Session finished".to_owned(),
                |cost| format!("Session finished (cost: ${cost:.4})"),
            )
        });
        let shared = self.shared.clone();
        let chat_id = self.chat_id.clone();
        self.shared.when_notification_enabled(
            crate::chat_manager::notifications::NotificationGate::Complete,
            move || {
                shared.emit(DaemonEvent::ChatNotification {
                    chat_id: chat_id.clone(),
                    title: "Task Complete".to_string(),
                    body: body.clone(),
                    level: ChatNotificationLevel::Success,
                    kind: Some(ChatNotificationKind::TaskComplete),
                });
                if in_automation {
                    return;
                }
                shared.deps.send_push(PushOut {
                    chat_id: chat_id.clone(),
                    title: "Task Complete".to_string(),
                    body,
                    push_type: "task_complete".to_string(),
                    priority: "default".to_string(),
                });
            },
        );
    }
}
