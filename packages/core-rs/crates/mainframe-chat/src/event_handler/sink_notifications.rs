use super::*;

impl SessionSinkImpl {
    pub(super) fn handle_effective_permission_mode(&self, auto_refused: bool) {
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return;
        };
        let chat = {
            let guard = cell.lock_recover();
            if !self.matches_session(&guard) {
                return;
            }
            guard.chat.clone()
        };
        self.shared
            .emit(DaemonEvent::ChatUpdated { chat, reason: None });
        if auto_refused {
            self.handle_cli_message(
                "Claude could not enable Auto. See the composer for the active mode.",
            );
        }
    }

    pub(super) fn handle_stop_hook_status(&self, status: Option<&str>) {
        let Some(session_id) = &self.built_for_session_id else {
            return;
        };
        let id = format!("stop-hook-status:{session_id}");
        let mut cache = self.messages.lock_recover();
        let removed = cache.remove_by_id(&self.chat_id, &id);
        if let Some(text) = status {
            let message = cache.create_transient_message_with_vendor_id(
                &self.chat_id,
                ChatMessageType::System,
                vec![MessageContent::Leaf(LeafContent::Text {
                    text: text.to_owned(),
                    parent_tool_use_id: None,
                })],
                None,
                Some(id),
            );
            cache.append(&self.chat_id, message);
        }
        drop(cache);
        if removed || status.is_some() {
            self.emit_display();
        }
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

    /// Stamp a launched sub-agent's facts on the message holding its call,
    /// under `subagentFacts`, as history does.
    pub(super) fn handle_subagent_facts(&self, tool_use_id: &str, facts: serde_json::Value) {
        let changed = self
            .messages
            .lock_recover()
            .update_in_place(&self.chat_id, |message| {
                let holds_call = message.content.iter().any(|block| {
                    matches!(block, MessageContent::Node(MessageContentNode::ToolUse { id, .. }) if id == tool_use_id)
                });
                if !holds_call {
                    return false;
                }
                let meta = message.metadata.get_or_insert_default();
                let all = meta
                    .entry("subagentFacts".to_string())
                    .or_insert_with(|| serde_json::json!({}));
                let Some(all) = all.as_object_mut() else {
                    return false;
                };
                if all.get(tool_use_id) == Some(&facts) {
                    return false;
                }
                all.insert(tool_use_id.to_string(), facts.clone());
                true
            });
        if changed {
            self.emit_display();
        }
    }

    pub(super) fn handle_trust_required(&self, project_path: &str) {
        self.shared.emit(DaemonEvent::ChatTrustRequired {
            chat_id: self.chat_id.clone(),
            project_path: project_path.to_string(),
        });
    }

    pub(super) fn handle_provider_quota(&self, adapter_id: &str, quota: ProviderQuota) {
        let resets = &self.shared.limits.resets;
        match quota.blocked_until(now_ms()) {
            Some(at) => resets.insert(adapter_id.to_owned(), at),
            None => resets.remove(adapter_id).map(|(_, at)| at),
        };
        self.shared.deps.on_provider_quota(adapter_id, quota);
    }

    pub(super) fn handle_available_commands(
        &self,
        commands: Vec<mainframe_types::command::ProviderCommand>,
    ) {
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return;
        };
        {
            let mut active = cell.lock_recover();
            let Some(session_id) = active.session.as_ref().map(|s| s.id().to_owned()) else {
                return;
            };
            let catalog = Some(crate::types::ProviderCatalog {
                session_id,
                commands,
            });
            if !self.matches_session(&active) || active.provider_commands == catalog {
                return;
            }
            active.provider_commands = catalog;
        }
        self.notify_surface(ChatSurfaceEvent::CommandsChanged {
            chat_id: self.chat_id.clone(),
        });
    }

    /// The exiting session's catalog no longer says what a prompt can run.
    pub(super) fn clear_provider_commands(&self, cell: Option<&Mutex<ActiveChat>>) {
        let cleared =
            cell.is_some_and(|cell| cell.lock_recover().provider_commands.take().is_some());
        if cleared {
            self.notify_surface(ChatSurfaceEvent::CommandsChanged {
                chat_id: self.chat_id.clone(),
            });
        }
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
        self.end_partial_overlay();
    }

    pub(super) fn handle_message_partial(
        &self,
        api_message_id: &str,
        content: Vec<MessageContent>,
        stamps: HashMap<String, serde_json::Value>,
    ) {
        if self.refuse_turn_when_read_only() {
            return;
        }
        self.promote_working();
        if self.shared.maintenance.active(&self.chat_id) {
            return;
        }
        let stripped = self.clean_content(content);
        self.display.overlays.insert(
            &self.chat_id,
            self.session_key(),
            api_message_id,
            stripped,
            None,
            stamps,
        );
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
