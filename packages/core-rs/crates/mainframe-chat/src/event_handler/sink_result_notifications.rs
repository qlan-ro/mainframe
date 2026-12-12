use super::*;

impl SessionSinkImpl {
    pub(super) fn record_result_error(&self, data: &SessionResult) {
        let detail = data
            .result
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        warn!(
            chat_id = self.chat_id,
            subtype = ?data.subtype,
            "session ended unexpectedly"
        );
        let duplicate = detail.is_some_and(|detail| {
            let messages = self.messages.lock_recover();
            messages.get(&self.chat_id).is_some_and(|messages| {
                mainframe_types::chat_text::last_assistant_text(messages).trim() == detail
            })
        });
        self.record_turn_error(detail.unwrap_or("Session ended unexpectedly"), duplicate);
    }

    pub(super) fn notify_result_error(&self) {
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

    pub(super) fn notify_result_complete(&self, cost: Option<f64>) {
        let last_text = {
            let msgs = self.messages.lock_recover();
            mainframe_types::chat_text::truncate_with_ellipsis(
                &mainframe_types::chat_text::last_assistant_text(
                    msgs.get(&self.chat_id).map(Vec::as_slice).unwrap_or(&[]),
                ),
                PUSH_BODY_MAX_LENGTH,
            )
        };
        let body = if last_text.is_empty() {
            cost.map_or_else(
                || "Session finished".to_owned(),
                |cost| format!("Session finished (cost: ${cost:.4})"),
            )
        } else {
            last_text
        };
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
