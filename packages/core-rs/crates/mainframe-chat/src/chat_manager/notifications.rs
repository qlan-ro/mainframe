use super::ChatShared;
use mainframe_services::push::{RequestNotice, StillWaiting};
use mainframe_types::adapter::{ControlBehavior, ControlRequest};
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
    pub async fn answer_notice(
        &self,
        chat_id: &str,
        id: &str,
        behavior: ControlBehavior,
        command: Option<&str>,
    ) -> bool {
        self.permission_handler
            .answer_notice(chat_id, id, behavior, command)
            .await
    }

    /// Whether an automation step waits for this chat. Its turns send the phone no notice then.
    pub fn set_automation_step(&self, chat_id: &str, waits: bool) {
        let steps = &self.shared.automation_steps;
        if waits {
            steps.insert(chat_id.to_owned(), ());
        } else {
            steps.remove(chat_id);
        }
    }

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
            title: "An agent needs you".into(),
            body: RequestNotice::summary(request).into(),
            push_type: "permission".into(),
            priority: "high".into(),
        };
        let request_id = request.request_id.clone();
        let Some(id) = self
            .permissions
            .lock_recover()
            .notice_id(chat_id, &request_id)
            .map(str::to_owned)
        else {
            return;
        };
        let title = self
            .active(chat_id)
            .and_then(|cell| cell.lock_recover().chat.title.clone())
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_else(|| "Untitled session".into());
        let folder = self.session_folder(chat_id);
        let notice = RequestNotice::new(request, folder.as_deref(), id.clone(), title);
        let still_waiting = self.still_waiting(chat_id, move |shared, chat_id| {
            let permissions = shared.permissions.lock_recover();
            permissions.notice_id(chat_id, &request_id) == Some(id.as_str())
        });
        let gate = NotificationGate::Permission(request.tool_name.clone());
        self.when_notification_enabled(gate, move || {
            shared.deps.send_request(push, still_waiting, notice);
        });
    }

    /// The folder the chat's session runs in.
    pub(crate) fn session_folder(&self, chat_id: &str) -> Option<String> {
        let session = self.active(chat_id)?.lock_recover().session.clone()?;
        Some(session.project_path().to_owned())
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

    /// Tells the user that the chat's agent waits for a stored credential.
    pub fn announce_credential_request(&self, chat_id: &str) {
        self.announce_key(
            chat_id,
            "credential_request",
            "Approval needed on your Mac",
            "An agent wants to use a stored credential. Approve it in Mainframe on your Mac."
                .to_string(),
        );
    }

    /// Tells the user that the chat's agent needs `name` in `.env.local`.
    pub fn announce_env_key(&self, chat_id: &str, name: &str) {
        let body = format!("An agent needs {name}. Open the session to fill it in.");
        self.announce_key(chat_id, "env_key_request", "Key needed", body);
    }

    /// The clients tell of a wait in a session they list. An automation's chat is
    /// in no list, so it gets an event of its own.
    fn announce_key(&self, chat_id: &str, tool: &'static str, title: &'static str, body: String) {
        self.emit_chat_updated(chat_id);
        let unlisted =
            (self.get_chat(chat_id)).is_some_and(|chat| chat.automation_run_id.is_some());
        let (shared, chat_id) = (self.shared.clone(), chat_id.to_string());
        let gate = NotificationGate::Permission(tool.into());
        let still_waiting = self.shared.still_waiting(&chat_id, |shared, chat_id| {
            shared.credential_chats().contains(chat_id)
        });
        self.shared.when_notification_enabled(gate, move || {
            if unlisted {
                shared.emit(DaemonEvent::ChatNotification {
                    chat_id: chat_id.clone(),
                    title: title.into(),
                    body: body.clone(),
                    level: ChatNotificationLevel::Success,
                    kind: Some(ChatNotificationKind::AttentionRequest),
                });
            }
            let push = crate::event_handler::PushOut {
                chat_id,
                title: title.into(),
                body,
                push_type: tool.into(),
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
    use super::super::idle_compaction_tests::fixture;
    use super::super::idle_test_session::IdleTestSession;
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

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_wait_is_announced_apart_only_in_a_chat_no_list_shows() {
        for (run, announced) in [(None, 0), (Some("run"), 1)] {
            let (manager, deps, _) = fixture(IdleTestSession::new()).await;
            let cell = manager.shared.active("c").unwrap();
            cell.lock_recover().chat.automation_run_id = run.map(str::to_owned);
            *deps.push.permission.lock_recover() = true;
            manager.announce_credential_request("c");
            let told = |event: &DaemonEvent| matches!(event, DaemonEvent::ChatNotification { .. });
            assert_eq!(deps.events().iter().filter(|e| told(e)).count(), announced);
            assert_eq!(deps.push.pushes().len(), 1);
        }
    }
}
