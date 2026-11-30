use super::*;

use mainframe_types::settings::ExecutionMode;

impl SessionSinkImpl {
    pub(super) fn handle_auto_permission_fallback(&self) {
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return;
        };
        let chat = {
            let mut guard = cell.lock_recover();
            if guard.chat.permission_mode != Some(ExecutionMode::Auto)
                || self.built_for_session_id.as_deref().is_some_and(|built| {
                    guard
                        .session
                        .as_ref()
                        .is_none_or(|session| session.id() != built)
                })
            {
                return;
            }
            guard.chat.permission_mode = Some(ExecutionMode::Default);
            guard.chat.clone()
        };
        self.shared
            .prepare_live_update(
                &self.chat_id,
                &ChatPatch {
                    permission_mode: Some(ExecutionMode::Default),
                    ..Default::default()
                },
            )
            .emit(chat, None);
        self.handle_cli_message(
            "Claude Auto mode is unavailable for this session. Switched to Interactive.",
        );
    }

    pub(super) fn handle_cli_message(&self, text: &str) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let message = self.transient(
            ChatMessageType::System,
            vec![MessageContent::Leaf(LeafContent::Text {
                text: text.to_string(),
                parent_tool_use_id: None,
            })],
            None,
        );
        self.append_and_display(message);
    }

    pub(super) fn handle_skill_loaded(&self, entry: mainframe_adapter_api::LoadedSkill) {
        let message = self.transient(
            ChatMessageType::System,
            vec![MessageContent::Leaf(LeafContent::SkillLoaded {
                skill_name: entry.skill_name,
                path: entry.path,
                content: entry.content,
                parent_tool_use_id: None,
            })],
            None,
        );
        self.append_and_display(message);
    }

    pub(super) fn handle_subagent_child(
        &self,
        parent_tool_use_id: &str,
        blocks: Vec<MessageContent>,
    ) {
        self.append_timed_children(parent_tool_use_id, blocks, None);
    }

    pub(super) fn handle_trust_required(&self, project_path: &str) {
        self.shared.emit(DaemonEvent::ChatTrustRequired {
            chat_id: self.chat_id.clone(),
            project_path: project_path.to_string(),
        });
    }

    pub(super) fn handle_provider_quota(&self, adapter_id: &str, quota: ProviderQuota) {
        self.shared.deps.on_provider_quota(adapter_id, quota);
    }

    pub(super) fn handle_api_retry(&self, attempt: i64, reason: Option<String>) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        // The marker must be recorded before the clearing revision it
        // precedes: the hub attaches a pending marker to the
        // first eligible upsert on the NEXT revision, and the display
        // revision below is that revision's trigger — recording the marker
        // after emitting it would let the clearing frame go out unmarked.
        self.notify_surface(ChatSurfaceEvent::Retry {
            chat_id: self.chat_id.clone(),
            attempt,
            reason,
        });
        // The retried API call re-streams from scratch under a fresh message
        // id — the aborted call's partial content must disappear now, not
        // linger until the retry's first block lands.
        if self.take_partial_overlay() {
            self.emit_display();
        }
    }

    pub(super) fn handle_message_partial(
        &self,
        api_message_id: &str,
        content: Vec<MessageContent>,
    ) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let stripped = self.clean_content(content);
        self.partial_overlays
            .insert(&self.chat_id, self.session_key(), api_message_id, stripped);
        self.emit_display();
    }

    pub(super) fn handle_attention_request(&self, message: &str) {
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let Some(attention) = normalize_attention_body(message) else {
            return;
        };
        let shared = self.shared.clone();
        let chat_id = self.chat_id.clone();
        let dedupe = self.attention_dedupe.clone();
        self.shared.when_notification_enabled(
            crate::chat_manager::notifications::NotificationGate::Attention,
            move || {
                let admitted =
                    dedupe
                        .lock_recover()
                        .admit(&chat_id, &attention.dedupe_key, Instant::now());
                if !admitted {
                    return;
                }
                shared.emit(DaemonEvent::ChatNotification {
                    chat_id: chat_id.clone(),
                    title: "Claude needs your attention".to_string(),
                    body: attention.body.clone(),
                    level: ChatNotificationLevel::Success,
                    kind: Some(ChatNotificationKind::AttentionRequest),
                });
                shared.deps.send_push(PushOut {
                    chat_id: chat_id.clone(),
                    title: "Claude needs your attention".to_string(),
                    body: attention.body,
                    push_type: "attention_request".to_string(),
                    priority: "high".to_string(),
                });
            },
        );
    }
}
