use super::ChatShared;
use mainframe_services::push::StillWaiting;
use mainframe_types::adapter::ControlRequest;
use mainframe_types::events::{ChatNotificationKind, ChatNotificationLevel, DaemonEvent};
use mainframe_types::sync::LockExt as _;
use std::sync::Arc;

pub(crate) enum NotificationGate {
    Permission(String),
    Complete,
    Error,
    Attention,
}

impl super::ChatManager {
    /// Tells the person something in the chat, as one line of Mainframe's own.
    pub fn notice(&self, chat_id: &str, text: &str) {
        self.permission_handler.notice(chat_id, text);
    }
}

impl ChatShared {
    pub(crate) fn when_notification_enabled(
        self: &Arc<Self>,
        gate: NotificationGate,
        notify: impl FnOnce() + Send + 'static,
    ) {
        let enabled = match gate {
            NotificationGate::Permission(tool) => self.deps.should_notify_permission(Some(&tool)),
            NotificationGate::Complete => self.deps.notify_task_complete(),
            NotificationGate::Error => self.deps.notify_session_error(),
            NotificationGate::Attention => self.deps.notify_attention_request(),
        };
        if enabled {
            notify();
        }
    }

    pub(crate) fn permission_push(self: &Arc<Self>, chat_id: &str, request: &ControlRequest) {
        let shared = self.clone();
        let push = crate::event_handler::PushOut {
            chat_id: chat_id.into(),
            title: "Permission Required".into(),
            body: format!("Agent wants to run: {}", request.tool_name),
            push_type: "permission".into(),
            priority: "high".into(),
        };
        let request_id = request.request_id.clone();
        let still_waiting = self.still_waiting(chat_id, move |shared, chat_id| {
            let permissions = shared.permissions.lock_recover();
            permissions.is_raised(chat_id, &request_id)
        });
        let gate = NotificationGate::Permission(request.tool_name.clone());
        self.when_notification_enabled(gate, move || {
            shared.deps.send_push_while_waiting(push, still_waiting);
        });
    }

    /// `check` on this chat for a push that may be held. Weak, because the
    /// push service that holds it belongs to `deps`.
    fn still_waiting(
        self: &Arc<Self>,
        chat_id: &str,
        check: impl Fn(&Self, &str) -> bool + Send + Sync + 'static,
    ) -> StillWaiting {
        let shared = Arc::downgrade(self);
        let chat_id = chat_id.to_string();
        Box::new(move || {
            shared
                .upgrade()
                .is_some_and(|shared| check(&shared, &chat_id))
        })
    }
}

impl super::ChatManager {
    /// Tells the user that something the agent proposed with `tool` waits in the
    /// chat, on the chat list and as a permission request's push.
    pub fn announce_decision(&self, chat_id: &str, tool: &str, title: &str, body: String) {
        self.emit_chat_updated(chat_id);
        let push = crate::event_handler::PushOut {
            chat_id: chat_id.into(),
            title: title.into(),
            body,
            push_type: "permission".into(),
            priority: "high".into(),
        };
        let shared = self.shared.clone();
        let gate = NotificationGate::Permission(tool.into());
        self.shared
            .when_notification_enabled(gate, move || shared.deps.send_push(push));
    }

    /// Tells the user that the chat's agent waits for a stored credential, also
    /// with a banner on the computer: only Mainframe on a Mac can approve it.
    pub fn announce_credential_request(&self, chat_id: &str) {
        const TOOL: &str = "credential_request";
        const TITLE: &str = "Approval needed on your Mac";
        const BODY: &str =
            "An agent wants to use a stored credential. Approve it in Mainframe on your Mac.";
        self.emit_chat_updated(chat_id);
        let (shared, chat_id) = (self.shared.clone(), chat_id.to_string());
        let gate = NotificationGate::Permission(TOOL.into());
        let still_waiting = self.shared.still_waiting(&chat_id, |shared, chat_id| {
            shared.credential_chats().contains(chat_id)
        });
        self.shared.when_notification_enabled(gate, move || {
            shared.emit(DaemonEvent::ChatNotification {
                chat_id: chat_id.clone(),
                title: TITLE.into(),
                body: BODY.into(),
                level: ChatNotificationLevel::Success,
                kind: Some(ChatNotificationKind::AttentionRequest),
            });
            let push = crate::event_handler::PushOut {
                chat_id,
                title: TITLE.into(),
                body: BODY.into(),
                push_type: TOOL.into(),
                priority: "high".into(),
            };
            shared.deps.send_push_while_waiting(push, still_waiting);
        });
    }

    pub fn set_notification_config(&self, config: mainframe_types::settings::NotificationConfig) {
        self.shared.deps.set_notification_config(config);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notification_callbacks_do_not_read_settings() {
        let deps = crate::test_support::FakeDeps::arc();
        let shared = ChatShared::new(deps.clone());
        for gate in [
            NotificationGate::Permission("Bash".into()),
            NotificationGate::Complete,
            NotificationGate::Error,
            NotificationGate::Attention,
        ] {
            shared.when_notification_enabled(gate, || {});
        }
        assert_eq!(
            deps.settings_calls
                .load(std::sync::atomic::Ordering::SeqCst),
            0
        );
        assert!(deps.store.updates.lock().unwrap().is_empty());
    }
}
